package websources

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
)

var wikipediaHost = regexp.MustCompile(`^[a-z][a-z0-9-]{0,20}(\.m)?\.wikipedia\.org$`)

type articleRouteKey struct{}

type wikipediaRoute struct {
	host      string
	transport http.RoundTripper
}

func (route wikipediaRoute) allows(target *url.URL) bool {
	return wikipediaArticle(target) && strings.EqualFold(target.Hostname(), route.host)
}

type articleRouter struct {
	direct *http.Transport
}

func (router articleRouter) RoundTrip(request *http.Request) (*http.Response, error) {
	route, ok := request.Context().Value(articleRouteKey{}).(wikipediaRoute)
	if !ok {
		return router.direct.RoundTrip(request)
	}
	if !route.allows(request.URL) {
		return nil, invalid("The article redirected outside the reviewed Wikipedia site.")
	}
	response, err := route.transport.RoundTrip(request)
	if response == nil && request.Context().Err() == nil &&
		(errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF)) {
		return route.transport.RoundTrip(request.Clone(request.Context()))
	}
	return response, err
}

func wikipediaArticle(target *url.URL) bool {
	return target.Scheme == "https" && target.User == nil && target.Opaque == "" &&
		(target.Port() == "" || target.Port() == "443") &&
		wikipediaHost.MatchString(strings.ToLower(target.Hostname())) &&
		strings.HasPrefix(target.Path, "/wiki/") && len(target.Path) > len("/wiki/")
}

func (reader *Reader) routeWikipediaArticle(request *http.Request) (*http.Request, func(), error) {
	if reader.network == nil || !wikipediaArticle(request.URL) {
		return request, func() {}, nil
	}
	// Only HTTPS requests to the reviewed Wikipedia host can use configured
	// proxies. The general reader retains its connection-time address checks.
	router := reader.client.Transport.(articleRouter)
	transport := router.direct.Clone()
	transport.DialContext = nil
	// Keep the HTTP protocol stable when the routed client clones the
	// transport for a proxy. Some local proxies close these HTTP/2 tunnels.
	transport.Protocols = new(http.Protocols)
	transport.Protocols.SetHTTP1(true)
	client, closeClient, err := reader.network.ClientWithDirectDial(&http.Client{Transport: transport}, dialPublic)
	if err != nil {
		return nil, nil, err
	}
	route := wikipediaRoute{host: request.URL.Hostname(), transport: client.Transport}
	ctx := context.WithValue(request.Context(), articleRouteKey{}, route)
	return request.WithContext(ctx), closeClient, nil
}
