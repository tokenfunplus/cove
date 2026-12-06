package websources

import (
	"compress/gzip"
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/tokenfunplus/cove/services/local-service/internal/documents"
	"github.com/tokenfunplus/cove/services/local-service/internal/downloadnetwork"
)

func TestAppExcerptReadsTheBeginningOfLongArticles(t *testing.T) {
	for _, item := range []struct {
		name string
		text string
	}{
		{"characters", strings.Repeat("\u8a00", documents.MaxTextCharacters+50)},
		{"lines", strings.Repeat("Article line\r\n", 4100)},
	} {
		t.Run(item.name, func(t *testing.T) {
			reader := fixtureReader(t, func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", "text/plain; charset=utf-8")
				fmt.Fprint(w, item.text)
			})
			const url = "http://fixture.example/article"
			page, err := reader.FetchExcerpt(t.Context(), url)
			if err != nil || len(page.Sections) == 0 || len(page.Sections) > 4000 ||
				page.Characters > documents.MaxTextCharacters || !utf8.ValidString(page.Sections[0].Text) || string(page.Data) != item.text {
				t.Fatalf("unexpected excerpt: characters=%d lines=%d err=%v", page.Characters, len(page.Sections), err)
			}
			if _, err := reader.Fetch(t.Context(), url); err == nil {
				t.Fatal("saved webpage reading silently accepted an oversized article")
			}
		})
	}
}

type articleNetworkStore struct{}

func (articleNetworkStore) LoadDownloadNetwork(context.Context) (downloadnetwork.Settings, error) {
	return downloadnetwork.Settings{Mode: "direct"}, nil
}

func (articleNetworkStore) SaveDownloadNetwork(context.Context, downloadnetwork.Settings) error {
	return nil
}

func TestWikipediaRoutingStaysOnReviewedHTTPSHost(t *testing.T) {
	reader := NewReaderWithNetwork(downloadnetwork.New(articleNetworkStore{}, nil))
	article, err := http.NewRequest(http.MethodGet, "https://en.wikipedia.org/wiki/Donald_Trump", nil)
	if err != nil {
		t.Fatal(err)
	}
	requestWithRoute, closeClient, err := reader.routeWikipediaArticle(article)
	if err != nil || requestWithRoute == article {
		t.Fatalf("Wikipedia route was not applied: %v", err)
	}
	defer closeClient()
	for _, raw := range []string{
		"http://en.wikipedia.org/wiki/Donald_Trump",
		"https://en.wikipedia.org:444/wiki/Donald_Trump",
		"https://en.wikipedia.org.example/wiki/Donald_Trump",
		"https://en.wikipedia.org/w/index.php",
		"https://ja.wikipedia.org/wiki/Donald_Trump",
	} {
		request, err := http.NewRequestWithContext(requestWithRoute.Context(), http.MethodGet, raw, nil)
		if err != nil {
			t.Fatal(err)
		}
		if err := reader.client.CheckRedirect(request, nil); err == nil {
			t.Fatalf("redirect outside the approved article route: %s", raw)
		}
	}
	request, err := http.NewRequestWithContext(requestWithRoute.Context(), http.MethodGet, "https://en.wikipedia.org/wiki/Canonical_article", nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := reader.client.CheckRedirect(request, nil); err != nil {
		t.Fatal(err)
	}
	other := &http.Request{URL: &url.URL{Scheme: "https", Host: "example.org", Path: "/wiki/article"}}
	unrouted, closeOther, err := reader.routeWikipediaArticle(other)
	if err != nil || unrouted != other {
		t.Fatalf("unrelated website acquired the Wikipedia route: %v", err)
	}
	defer closeOther()
}

func TestWikipediaFetchDistinguishesRedirectPolicyAndConnectionErrors(t *testing.T) {
	fixture := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/wiki/Example" {
			t.Errorf("redirect reached the server: %s", r.URL.Path)
		}
		http.Redirect(w, r, "/w/index.php?title=Example", http.StatusFound)
	}))
	defer fixture.Close()
	reader := NewReaderWithNetwork(downloadnetwork.New(articleNetworkStore{}, nil))
	router := reader.client.Transport.(articleRouter)
	config := fixture.Client().Transport.(*http.Transport).TLSClientConfig.Clone()
	router.direct.DialTLSContext = func(ctx context.Context, network, _ string) (net.Conn, error) {
		return (&tls.Dialer{Config: config}).DialContext(ctx, network, fixture.Listener.Addr().String())
	}

	const article = "https://en.wikipedia.org/wiki/Example"
	_, err := reader.FetchExcerpt(t.Context(), article)
	if !errors.Is(err, documents.ErrInvalidDocument) || !strings.Contains(err.Error(), "redirected outside the reviewed Wikipedia site") {
		t.Errorf("redirect rejection lost the policy diagnostic: %v", err)
	}

	router.direct.DialTLSContext = func(context.Context, string, string) (net.Conn, error) {
		return nil, &net.OpError{Op: "dial", Net: "tcp", Err: errors.New("fixture connection failed")}
	}
	_, err = reader.FetchExcerpt(t.Context(), article)
	if !errors.Is(err, documents.ErrInvalidDocument) || !strings.Contains(err.Error(), "Settings > Network") {
		t.Errorf("connection failure lost the proxy diagnostic: %v", err)
	}
}

type articleRoundTripFunc func(*http.Request) (*http.Response, error)

func (fn articleRoundTripFunc) RoundTrip(request *http.Request) (*http.Response, error) {
	return fn(request)
}

func TestWikipediaTransportChecksEachRequestBeforeDispatchAndRetriesEOF(t *testing.T) {
	const approved = "https://en.wikipedia.org/wiki/Example"
	calls := 0
	route := wikipediaRoute{host: "en.wikipedia.org", transport: articleRoundTripFunc(func(request *http.Request) (*http.Response, error) {
		calls++
		if request.URL.String() != approved {
			t.Fatal("network dispatch escaped the approved article")
		}
		if calls == 1 {
			return nil, io.EOF
		}
		return &http.Response{StatusCode: http.StatusOK, Body: http.NoBody}, nil
	})}
	ctx := context.WithValue(t.Context(), articleRouteKey{}, route)
	router := articleRouter{}
	outside, _ := http.NewRequestWithContext(ctx, http.MethodGet, "https://example.org/wiki/Example", nil)
	if _, err := router.RoundTrip(outside); err == nil || calls != 0 {
		t.Fatalf("unapproved target reached the proxy: calls=%d, error=%v", calls, err)
	}
	request, _ := http.NewRequestWithContext(ctx, http.MethodGet, approved, nil)
	response, err := router.RoundTrip(request)
	if err != nil || response.StatusCode != http.StatusOK || calls != 2 {
		t.Fatalf("approved request did not recover after EOF: calls=%d, error=%v", calls, err)
	}
	response.Body.Close()
}

func TestPublicDialerRejectsDNSAliasesBeforeAnyConnection(t *testing.T) {
	for _, blocked := range []string{"127.0.0.1", "169.254.169.254", "10.0.0.1", "::ffff:192.168.1.1", "fc00::1", "64:ff9b::a00:1"} {
		t.Run(blocked, func(t *testing.T) {
			dials := 0
			dialer := publicDialer{
				lookup: func(context.Context, string, string) ([]netip.Addr, error) {
					return []netip.Addr{netip.MustParseAddr("8.8.8.8"), netip.MustParseAddr(blocked)}, nil
				},
				dial: func(context.Context, string, string) (net.Conn, error) { dials++; return nil, nil },
			}
			if _, err := dialer.DialContext(context.Background(), "tcp", "public-looking.example:443"); err == nil || dials != 0 {
				t.Fatalf("mixed DNS answer reached the network: error=%v, dials=%d", err, dials)
			}
		})
	}
}

func TestPublicDialerPinsCheckedAddressesWithoutResolvingAgain(t *testing.T) {
	lookups := 0
	var destinations []string
	client, server := net.Pipe()
	defer client.Close()
	defer server.Close()
	dialer := publicDialer{
		lookup: func(_ context.Context, network, host string) ([]netip.Addr, error) {
			lookups++
			if network != "ip" || host != "fixture.example" {
				t.Fatal("unexpected lookup")
			}
			if lookups > 1 {
				return []netip.Addr{netip.MustParseAddr("127.0.0.1")}, nil
			}
			return []netip.Addr{netip.MustParseAddr("8.8.8.8"), netip.MustParseAddr("2606:4700:4700::1111")}, nil
		},
		dial: func(_ context.Context, network, destination string) (net.Conn, error) {
			if network != "tcp" {
				t.Fatal("unexpected network")
			}
			destinations = append(destinations, destination)
			if len(destinations) == 1 {
				return nil, errors.New("try the next checked address")
			}
			return client, nil
		},
	}
	connection, err := dialer.DialContext(context.Background(), "tcp", "fixture.example:443")
	if err != nil || connection != client || lookups != 1 || strings.Join(destinations, ",") != "8.8.8.8:443,[2606:4700:4700::1111]:443" {
		t.Fatalf("checked DNS addresses were not pinned: %v, lookups=%d, destinations=%v", err, lookups, destinations)
	}
}

func TestPublicDialerPreservesConnectionErrorsForPACFallback(t *testing.T) {
	connectionError := &net.OpError{Op: "dial", Net: "tcp", Err: io.EOF}
	dialer := publicDialer{
		lookup: func(context.Context, string, string) ([]netip.Addr, error) {
			return []netip.Addr{netip.MustParseAddr("8.8.8.8")}, nil
		},
		dial: func(context.Context, string, string) (net.Conn, error) {
			return nil, connectionError
		},
	}
	if _, err := dialer.DialContext(context.Background(), "tcp", "fixture.example:443"); !errors.Is(err, connectionError) {
		t.Fatalf("connection error lost its type: %v", err)
	}
}

func TestReaderRechecksRedirectDNSWithoutUsingEnvironmentProxy(t *testing.T) {
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		requests++
		if request.Host != "fixture.example" {
			t.Error("HTTP Host was not preserved")
		}
		if request.URL.Path == "/redirect" {
			http.Redirect(writer, request, "http://internal.example/private", http.StatusFound)
			return
		}
		writer.Header().Set("Content-Type", "text/plain; charset=utf-8")
		_, _ = writer.Write([]byte("Legitimate public webpage evidence"))
	}))
	defer server.Close()
	t.Setenv("HTTP_PROXY", server.URL)
	t.Setenv("HTTPS_PROXY", server.URL)
	reader := NewReader()
	transport := reader.client.Transport.(*http.Transport)
	if transport.Proxy != nil || transport.TLSClientConfig != nil {
		t.Fatal("reader must not use environment proxies or override normal TLS verification")
	}
	lookups := 0
	dialer := publicDialer{
		lookup: func(_ context.Context, _, host string) ([]netip.Addr, error) {
			lookups++
			if host == "internal.example" {
				return []netip.Addr{netip.MustParseAddr("127.0.0.1")}, nil
			}
			return []netip.Addr{netip.MustParseAddr("8.8.8.8")}, nil
		},
		dial: func(ctx context.Context, network, destination string) (net.Conn, error) {
			if destination != "8.8.8.8:80" {
				t.Fatalf("unchecked address was dialed: %s", destination)
			}
			// Map only the checked synthetic public address to our local fixture.
			return (&net.Dialer{}).DialContext(ctx, network, strings.TrimPrefix(server.URL, "http://"))
		},
	}
	transport.DialContext = dialer.DialContext
	if _, err := reader.Fetch(context.Background(), "http://fixture.example/article"); err != nil {
		t.Fatal(err)
	}
	if _, err := reader.Fetch(context.Background(), "http://fixture.example/redirect"); err == nil {
		t.Fatal("redirect to a private DNS alias succeeded")
	}
	if requests != 2 || lookups != 3 {
		t.Fatalf("unexpected requests=%d, lookups=%d", requests, lookups)
	}
}

func TestReaderPreservesPlainTextUTF8AndExplicitCharsets(t *testing.T) {
	for _, fixture := range []struct{ name, contentType, body, want string }{
		{"implicit UTF-8", "text/plain", strings.Repeat("a", 1100) + "\n\u4e2d\u6587 evidence", "\u4e2d\u6587 evidence"},
		{"explicit legacy charset", "text/plain; charset=windows-1252", "Caf\xe9 evidence", "Caf\u00e9 evidence"},
	} {
		t.Run(fixture.name, func(t *testing.T) {
			reader := fixtureReader(t, func(writer http.ResponseWriter, _ *http.Request) {
				writer.Header().Set("Content-Type", fixture.contentType)
				_, _ = writer.Write([]byte(fixture.body))
			})
			source, err := reader.Fetch(context.Background(), "http://fixture.example/text")
			if err != nil {
				t.Fatal(err)
			}
			var text strings.Builder
			for _, section := range source.Sections {
				text.WriteString(section.Text)
			}
			if !strings.Contains(text.String(), fixture.want) {
				t.Fatal("plain-text characters were corrupted")
			}
		})
	}
}

func TestPublicDestinationsAndRedirects(t *testing.T) {
	for _, input := range []string{"127.0.0.1", "10.0.0.1", "169.254.169.254", "100.64.0.1", "192.168.0.1", "0.0.0.0", "198.18.0.1", "::1", "::ffff:127.0.0.1", "fc00::1", "fe80::1", "2001:db8::1", "64:ff9b::7f00:1", "2002:7f00:1::"} {
		if publicAddress(netip.MustParseAddr(input)) {
			t.Errorf("accepted non-public address %s", input)
		}
	}
	for _, input := range []string{"8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"} {
		if !publicAddress(netip.MustParseAddr(input)) {
			t.Errorf("rejected public address %s", input)
		}
	}
	reader := NewReader()
	for _, input := range []string{"file:///etc/passwd", "http://127.0.0.1/", "http://[::1]/", "https://user:secret@example.com/", "https://example.com%25zone/"} {
		if _, err := reader.Fetch(context.Background(), input); err == nil {
			t.Errorf("accepted invalid target %s", input)
		}
	}
	if _, err := dialPublic(context.Background(), "tcp", "127.0.0.1:80"); err == nil {
		t.Fatal("dialer allowed a private destination")
	}
	target, _ := url.Parse("http://127.0.0.1/private")
	if err := reader.client.CheckRedirect(&http.Request{URL: target}, nil); err == nil {
		t.Fatal("redirect validation allowed a private destination")
	}
}

func fixtureReader(t *testing.T, handler http.HandlerFunc) *Reader {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	reader := NewReader()
	// Only this synthetic test transport maps a public fixture hostname to loopback.
	reader.client.Transport.(*http.Transport).DialContext = func(ctx context.Context, network, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, network, strings.TrimPrefix(server.URL, "http://"))
	}
	return reader
}

func TestReaderExtractsSnapshotsAndBoundsDecodedBodies(t *testing.T) {
	articleText := strings.Repeat("Synthetic research evidence for a local webpage fixture. ", 30)
	reader := fixtureReader(t, func(writer http.ResponseWriter, request *http.Request) {
		if request.Header.Get("Authorization") != "" || request.Header.Get("Cookie") != "" || request.Header.Get("X-Cove-Session-Token") != "" {
			t.Error("local credentials reached the webpage")
		}
		switch request.URL.Path {
		case "/redirect":
			http.Redirect(writer, request, "http://127.0.0.1/private", http.StatusFound)
		case "/oversized":
			writer.Header().Set("Content-Encoding", "gzip")
			writer.Header().Set("Content-Type", "text/plain")
			compressed := gzip.NewWriter(writer)
			_, _ = compressed.Write([]byte(strings.Repeat("x", (4<<20)+1)))
			_ = compressed.Close()
		case "/binary":
			writer.Header().Set("Content-Type", "application/octet-stream")
			_, _ = writer.Write([]byte{0, 1, 2})
		case "/login":
			writer.WriteHeader(http.StatusForbidden)
		default:
			writer.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = fmt.Fprintf(writer, "<html><head><title>Fixture article</title></head><body><nav>Navigation</nav><article><h1>Fixture article</h1><p>%s</p><p>Unicode \u4e2d\u6587.</p></article><script>ignoredScript()</script></body></html>", articleText)
		}
	})
	source, err := reader.Fetch(context.Background(), "http://fixture.example/article#section")
	if err != nil {
		t.Fatal(err)
	}
	if source.Web == nil || source.Web.OriginalURL != "http://fixture.example/article" || len(source.ID) != 64 || len(source.Web.ContentSHA256) != 64 || source.Web.FetchedAt == "" || source.ExtractionVersion != "cove-web-readability-v1" {
		t.Fatalf("missing webpage identity: %#v", source.Snapshot)
	}
	var text strings.Builder
	for _, section := range source.Sections {
		text.WriteString(section.Text)
	}
	if !strings.Contains(text.String(), "Synthetic research") || !strings.Contains(text.String(), "\u4e2d\u6587") || strings.Contains(text.String(), "ignoredScript") || !strings.Contains(string(source.Data), "<html>") {
		t.Fatal("source text or original bytes were lost")
	}
	for _, path := range []string{"redirect", "oversized", "binary", "login"} {
		if _, err := reader.Fetch(context.Background(), "http://fixture.example/"+path); err == nil {
			t.Errorf("accepted invalid response %s", path)
		}
	}
}

func TestReaderCancelsAnActiveDownload(t *testing.T) {
	started := make(chan struct{})
	reader := fixtureReader(t, func(writer http.ResponseWriter, request *http.Request) {
		close(started)
		<-request.Context().Done()
	})
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { _, err := reader.Fetch(ctx, "http://fixture.example/slow"); done <- err }()
	<-started
	cancel()
	if err := <-done; err == nil {
		t.Fatal("cancelled download succeeded")
	}
}
