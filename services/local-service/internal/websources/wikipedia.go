package websources

import (
	"net/http"
	"net/url"
	"regexp"
	"strings"
)

var wikipediaHost = regexp.MustCompile(`^[a-z][a-z0-9-]{0,20}(\.m)?\.wikipedia\.org$`)

func wikipediaArticle(target *url.URL) bool {
	return target.Scheme == "https" && target.User == nil && (target.Port() == "" || target.Port() == "443") &&
		wikipediaHost.MatchString(strings.ToLower(target.Hostname())) &&
		strings.HasPrefix(target.Path, "/wiki/") && len(target.Path) > len("/wiki/")
}

func (reader *Reader) clientForArticle(target *url.URL) (*http.Client, func(), error) {
	if reader.network == nil || !wikipediaArticle(target) {
		return reader.client, func() {}, nil
	}
	// Only HTTPS requests to the reviewed Wikipedia host can use configured
	// proxies. The general reader retains its connection-time address checks.
	template := *reader.client
	transport := reader.client.Transport.(*http.Transport).Clone()
	transport.DialContext = nil
	// Keep the HTTP protocol stable when the routed client clones the
	// transport for a proxy. Some local proxies close these HTTP/2 tunnels.
	transport.Protocols = new(http.Protocols)
	transport.Protocols.SetHTTP1(true)
	template.Transport = transport
	template.CheckRedirect = func(request *http.Request, via []*http.Request) error {
		if !wikipediaArticle(request.URL) || !strings.EqualFold(request.URL.Hostname(), target.Hostname()) {
			return invalid("The article redirected outside the reviewed Wikipedia site.")
		}
		return reader.client.CheckRedirect(request, via)
	}
	return reader.network.ClientWithDirectDial(&template, dialPublic)
}
