package main

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/herlanai/omnison"
)

func TestCompactYouTubeAudio(t *testing.T) {
	var v video
	err := omnison.Unmarshal([]byte(`{"url":"https://media/video","language":"ar","formats":[
      {"protocol":"https","url":"https://media/main","ext":"m4a","vcodec":"none","abr":129,"language":"en","language_preference":10},
      {"protocol":"https","url":"https://media/dub","ext":"m4a","vcodec":"none","abr":64,"language":"ar","language_preference":-1},
      {"protocol":"https","url":"https://media/small","ext":"m4a","vcodec":"none","abr":64,"language":"en","language_preference":10},
      {"protocol":"https","url":"https://media/movie","ext":"mp4","vcodec":"avc","abr":64,"language":"en","language_preference":10}
    ]}`), &v)
	if err != nil {
		t.Fatal(err)
	}
	if e := resolveVideo(v); e.AudioURL != "https://media/small" || e.URL != "https://media/video" {
		t.Fatal(e)
	}
}

func TestAudioRangesAndFallback(t *testing.T) {
	data := bytes.Repeat([]byte("0123456789abcdefg"), 500000)
	s := testService(t)
	for _, ignore := range []bool{false, true} {
		var ranges, videos atomic.Int32
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path == "/expired" {
				http.Error(w, "gone", 403)
				return
			}
			if r.URL.Path == "/video" {
				videos.Add(1)
				io.WriteString(w, "movie")
				return
			}
			w.Header().Set("ETag", `"etag"`)
			if r.Header.Get("Range") != "" {
				ranges.Add(1)
				if ignore {
					r.Header.Del("Range")
				}
			}
			http.ServeContent(w, r, "track.mp3", time.Time{}, bytes.NewReader(data))
		}))
		defer server.Close()
		path := filepath.Join(t.TempDir(), "track")
		q := request{URL: server.URL + "/video", AudioURL: server.URL + "/track"}
		if err := s.fetchTrack(t.Context(), q, path); err != nil {
			t.Fatal(err)
		}
		if got, err := os.ReadFile(path); err != nil || !bytes.Equal(got, data) || videos.Load() != 0 || ranges.Load() < 1 {
			t.Fatal(len(got), ranges.Load(), videos.Load(), err)
		}
		q.AudioURL = server.URL + "/expired"
		if err := s.fetchTrack(t.Context(), q, path); err != nil {
			t.Fatal(err)
		}
		if got, _ := os.ReadFile(path); string(got) != "movie" {
			t.Fatal("missing fallback")
		}
	}
}

func TestIncrementalCaptions(t *testing.T) {
	s := testService(t)
	job := &task{done: make(chan outcome, 1)}
	ctx := context.WithValue(t.Context(), taskKey{}, job)
	s.jobs.Store("token", job)
	progress := recognitionProgress{ctx}
	progress.Write([]byte("crispasr: progress =  20% (1/5 slices)\n"))
	const block = "1\n00:00:00,000 --> 00:00:02,500\nFirst sentence.\n\n"
	out, err := readCaptions(ctx, strings.NewReader(strings.ReplaceAll(block, "\n", "\r\n")))
	if err != nil || out != block {
		t.Fatal(out, err)
	}
	poll := func() *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "http://127.0.0.1:7777/api/job", strings.NewReader(`{"key":"token"}`))
		r.Header.Set("X-OmniWave", "1")
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		return w
	}
	w := poll()
	var part struct{ Key, Partial string }
	if w.Code != 202 || w.Header().Get("X-Stage") != "recognize:20" || omnison.Unmarshal(w.Body.Bytes(), &part) != nil || part.Key != "token" || part.Partial != block {
		t.Fatal(w.Header(), w.Body)
	}
	if strings.TrimSpace(poll().Body.String()) != `"token"` {
		t.Fatal("delta sent twice")
	}
	job.done <- outcome{result: out}
	var final string
	if w = poll(); w.Code != 200 || omnison.Unmarshal(w.Body.Bytes(), &final) != nil || final != block {
		t.Fatal(w.Body)
	}
}
