package main

import (
	"net"
	"net/http"
	"net/url"
	"strings"
)

// Resolve each destination separately, including redirects. Never send local
// service traffic through an external proxy.
func proxyForRequest(r *http.Request) (*url.URL, error) {
	host := r.URL.Hostname()
	if strings.EqualFold(host, "localhost") || net.ParseIP(host).IsLoopback() {
		return nil, nil
	}
	if p, configured := systemProxy(r.URL); configured {
		return p, nil
	}
	return http.ProxyFromEnvironment(r)
}

func desktopClientTransport() *http.Transport {
	tr := http.DefaultTransport.(*http.Transport).Clone()
	tr.Proxy = proxyForRequest
	return tr
}
