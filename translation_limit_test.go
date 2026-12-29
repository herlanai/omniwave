package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/zalando/go-keyring"
)

func TestTranslationLimit(t *testing.T) {
	keyring.MockInit()
	for _, op := range []string{"translate", "translateAI"} {
		t.Run(op, func(t *testing.T) {
			s := testService(t)
			calls := 0
			s.client.Transport = podcastTransport(func(req *http.Request) (*http.Response, error) {
				calls++
				res := pageResponse(req, "Too Many Requests")
				res.StatusCode = http.StatusTooManyRequests
				res.Status = "429 Too Many Requests"
				res.Header = http.Header{"Retry-After": {"120"}}
				return res, nil
			})
			r := httptest.NewRequest("POST", "http://127.0.0.1:1234/api/"+op, strings.NewReader(`{"text":"hello","base":"https://model.invalid/v1","model":"test"}`))
			r.Header.Set("X-OmniWave", "1")
			w := httptest.NewRecorder()
			s.ServeHTTP(w, r)
			if w.Code != http.StatusTooManyRequests || w.Header().Get("Retry-After") != "120" || calls != 1 {
				t.Fatalf("upstream requests=%d, status=%d, headers=%v, body=%s", calls, w.Code, w.Header(), w.Body.String())
			}
			if op != "translate" {
				return
			}
			if time.Until(s.googleNext) <= 0 {
				t.Fatal("missing request spacing")
			}
			ctx, cancel := context.WithCancel(t.Context())
			cancel()
			if _, err := s.translate(ctx, "next"); err != context.Canceled || calls != 1 {
				t.Fatalf("canceled request: %v, calls=%d", err, calls)
			}
		})
	}
}
