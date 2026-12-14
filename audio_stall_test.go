package main

import (
	"bytes"
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestAudioStalledThird(t *testing.T) {
	data := bytes.Repeat([]byte("0123456789abcdefg"), 540000)
	var full, attempts atomic.Int32
	tail := fmt.Sprintf("bytes=%d-%d", 2*len(data)/3, len(data)-1)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Range") == "" {
			full.Add(1)
		}
		w.Header().Set("ETag", `"stable"`)
		if r.Header.Get("Range") == tail && attempts.Add(1) == 1 {
			<-r.Context().Done()
			return
		}
		http.ServeContent(w, r, "audio.mp3", time.Time{}, bytes.NewReader(data))
	}))
	defer srv.Close()
	s := testService(t)
	job := &task{}
	ctx, cancel := context.WithTimeout(context.WithValue(t.Context(), taskKey{}, job), 3*time.Second)
	defer cancel()
	path := filepath.Join(t.TempDir(), "track")
	err := s.downloadAudio(ctx, srv.URL, path, 300*time.Millisecond)
	if err != nil || ctx.Err() != nil || full.Load() != 1 || attempts.Load() != 2 {
		t.Fatalf("full=%d last range=%d stage=%v err=%v", full.Load(), attempts.Load(), job.stage.Load(), err)
	}
	b, err := os.ReadFile(path)
	if err != nil || !bytes.Equal(b, data) || !strings.HasPrefix(job.stage.Load().(string), fmt.Sprintf("audio:%d:", len(data))) {
		t.Fatalf("incomplete file of %d bytes: %v", len(b), err)
	}
}

func TestPartialAudioRangeResume(t *testing.T) {
	data := bytes.Repeat([]byte("0123456789abcdef"), 540000)
	start := 2 * len(data) / 3
	cut := start + 65536
	var resumed atomic.Bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("ETag", `"same"`)
		match := r.Header.Get("Range")
		if match == fmt.Sprintf("bytes=%d-%d", start, len(data)-1) {
			w.Header().Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, len(data)-1, len(data)))
			w.Header().Set("Content-Length", fmt.Sprint(len(data)-start))
			w.WriteHeader(http.StatusPartialContent)
			w.Write(data[start:cut])
			w.(http.Flusher).Flush()
			<-r.Context().Done()
			return
		}
		if match == fmt.Sprintf("bytes=%d-%d", cut, len(data)-1) {
			resumed.Store(true)
		}
		http.ServeContent(w, r, "audio.mp3", time.Time{}, bytes.NewReader(data))
	}))
	defer server.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 4*time.Second)
	defer cancel()
	path := filepath.Join(t.TempDir(), "track")
	if err := testService(t).downloadAudio(ctx, server.URL, path, 350*time.Millisecond); err != nil {
		t.Fatal(err)
	}
	result, err := os.ReadFile(path)
	if err != nil || !resumed.Load() || !bytes.Equal(result, data) {
		t.Fatalf("resume=%v bytes=%d err=%v", resumed.Load(), len(result), err)
	}
}
