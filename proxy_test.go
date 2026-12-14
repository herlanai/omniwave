package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"testing"
)

func TestProxyLocalBypass(t *testing.T) {
	tr := desktopClientTransport()
	for _, raw := range []string{"http://localhost:9000", "http://127.0.0.1", "http://[::1]"} {
		req, err := http.NewRequest("GET", raw, nil)
		if err != nil {
			t.Fatal(err)
		}
		if p, err := tr.Proxy(req); p != nil || err != nil {
			t.Errorf("%s should be direct", raw)
		}
	}
}

func TestFeedAndDownloadUseProxy(t *testing.T) {
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !r.URL.IsAbs() || r.Host != "media.invalid" {
			http.Error(w, "expected proxy request", 400)
			return
		}
		switch r.URL.Path {
		case "/feed":
			io.WriteString(w, `<rss version="2.0"><channel><title>Proxy</title><item><title>One</title><enclosure url="http://media.invalid/audio.mp3" type="audio/mpeg"/></item></channel></rss>`)
		case "/audio.mp3":
			w.Header().Set("Content-Type", "audio/mpeg")
			io.WriteString(w, "sample")
		default:
			http.NotFound(w, r)
		}
	}))
	defer proxy.Close()
	s := testService(t)
	tr := s.client.Transport.(*http.Transport)
	if tr.Proxy == nil {
		t.Fatal("missing desktop proxy resolver")
	}
	addr, _ := url.Parse(proxy.URL)
	tr.Proxy = http.ProxyURL(addr)
	f, err := s.feed(t.Context(), "http://media.invalid/feed")
	if err != nil || len(f.Episodes) != 1 {
		t.Fatalf("feed: %v, %d episodes", err, len(f.Episodes))
	}
	path := filepath.Join(t.TempDir(), "sample.mp3")
	if err = s.fetchMedia(t.Context(), f.Episodes[0].URL, path); err != nil {
		t.Fatal(err)
	}
	if b, err := os.ReadFile(path); err != nil || string(b) != "sample" {
		t.Fatalf("download: %q %v", b, err)
	}
}
