package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/herlanai/omnilog"
	"github.com/zalando/go-keyring"
)

func testService(t *testing.T) *service {
	return &service{dir: t.TempDir(), log: omnilog.New(io.Discard), client: http.DefaultClient}
}
func TestPodcast(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/audio" {
			io.WriteString(w, "abcdef")
			return
		}
		fmt.Fprintf(w, `<rss version="2.0" xmlns:podcast="https://podcastindex.org/namespace/1.0"><channel><title>Test</title><item><title>First</title><enclosure url="http://%s/audio" type="audio/mpeg"/><podcast:transcript url="https://example.org/en.vtt" type="text/vtt"/></item></channel></rss>`, r.Host)
	}))
	defer server.Close()
	ctx := context.Background()
	s := testService(t)
	f, err := s.feed(ctx, server.URL)
	if err != nil || len(f.Episodes) != 1 || f.Episodes[0].Caption != "https://example.org/en.vtt" {
		t.Fatal(f, err)
	}
	q := request{URL: f.Episodes[0].URL, Key: "../sample"}
	value, err := s.run(ctx, "download", q)
	if err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("GET", "http://127.0.0.1:1234/api/media/"+value.(string), nil)
	r.Header.Set("Range", "bytes=1-3")
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	if w.Code != 206 || w.Body.String() != "bcd" {
		t.Fatal(w.Code, w.Body.String())
	}
	if _, err = s.run(ctx, "remove", q); err != nil {
		t.Fatal(err)
	}
}
func TestPersistence(t *testing.T) {
	s := testService(t)
	for _, step := range []struct {
		op, header string
		code       int
	}{{"save", "", 400}, {"save", "1", 200}, {"load", "1", 200}} {
		r := httptest.NewRequest("POST", "http://127.0.0.1:1234/api/"+step.op, bytes.NewBufferString(`{"key":"library","data":{"count":3}}`))
		r.Header.Set("X-Omnicast", step.header)
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		if w.Code != step.code || step.op == "load" && w.Body.String() != "{\"count\":3}\n" {
			t.Fatal(w.Code, w.Body.String())
		}
	}
}
func TestAI(t *testing.T) {
	keyring.MockInit()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/chat/completions" || r.Header.Get("Authorization") != "Bearer test-key" {
			t.Error("invalid model request")
		}
		io.WriteString(w, `{"choices":[{"message":{"content":"[01:05] test"}}]}`)
	}))
	defer server.Close()
	s := testService(t)
	q := request{Base: server.URL + "/v1", Secret: "test-key", Model: "mock", Text: "test"}
	if _, err := s.run(t.Context(), "secret", q); err != nil {
		t.Fatal(err)
	}
	if answer, err := s.ai(t.Context(), q); err != nil || answer != "[01:05] test" {
		t.Fatal(answer, err)
	}
}

func TestYouTubeURLs(t *testing.T) {
	for _, u := range []string{"https://youtube.com.attacker.example/watch?v=123", "file:///tmp/test", "https://www.youtube.com@localhost/watch", "--version"} {
		if _, err := probe(t.Context(), u, false); err == nil || err.Error() != "无效的 YouTube 链接" {
			t.Errorf("%q: %v", u, err)
		}
	}
}
func TestYouTubeCaptions(t *testing.T) {
	var v video
	err := json.Unmarshal([]byte(`{"url":"https://example.org/a.mp4","channel_url":"https://www.youtube.com/@channel","subtitles":{"en":[{"ext":"vtt","url":"official"}]},"automatic_captions":{"en":[{"ext":"vtt","url":"auto"}]}}`), &v)
	if err != nil {
		t.Fatal(err)
	}
	stream := resolveVideo(v)
	if stream.Caption != "official" || stream.URL == "" || stream.Link == "" {
		t.Fatal(stream)
	}
	v.Subtitles = nil
	if resolveVideo(v).Caption != "auto" {
		t.Fatal("missing fallback")
	}
}
func TestYouTubeError(t *testing.T) {
	err := youtubeError(t.Context(), &exec.ExitError{Stderr: []byte("ERROR: private video, other details")})
	if !strings.Contains(err.Error(), "私享") || strings.Contains(err.Error(), "details") {
		t.Fatal(err)
	}
}

func TestQwenModelIntegrity(t *testing.T) {
	path := filepath.Join(t.TempDir(), "models", qwenFile)
	if err := storeModel(path, strings.NewReader("good"), 4, id("good")); err != nil {
		t.Fatal(err)
	}
	for _, data := range []string{"bad", "evil", "extra"} {
		if err := storeModel(path, strings.NewReader(data), 4, id("good")); err == nil {
			t.Fatal("accepted invalid model")
		}
	}
	got, err := os.ReadFile(path)
	if err != nil || string(got) != "good" {
		t.Fatal("replaced verified model")
	}
	files, _ := os.ReadDir(filepath.Dir(path))
	if len(files) != 1 {
		t.Fatal("incomplete download left behind")
	}
}
func TestASRProgressAndCancel(t *testing.T) {
	s := testService(t)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	job := &task{cancel: cancel, done: make(chan outcome, 1)}
	s.jobs.Store("sample", job)
	progress := meter{ctx: context.WithValue(ctx, taskKey{}, job), total: qwenBytes / 2}
	progress.Write(nil)
	for _, op := range []string{"job", "cancel"} {
		r := httptest.NewRequest("POST", "http://127.0.0.1:1234/api/"+op, strings.NewReader(`{"key":"sample"}`))
		r.Header.Set("X-Omnicast", "1")
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		if op == "job" && (w.Code != 202 || w.Header().Get("X-Stage") != "model:50") {
			t.Fatal("wrong progress")
		}
	}
	if ctx.Err() != context.Canceled {
		t.Fatal("cancel did not stop task")
	}
}

func TestExportSafety(t *testing.T) {
	dir := t.TempDir()
	q := request{URL: "../../a:b", Key: "srt", Text: "test"}
	name, e := exportFile(dir, q)
	if e != nil || filepath.Base(name) != name {
		t.Fatal(name, e)
	}
	q.Text = "next"
	second, e := exportFile(dir, q)
	if e != nil || second == name {
		t.Fatal("would overwrite export", e)
	}
	data, e := os.ReadFile(filepath.Join(dir, name))
	if e != nil || string(data) != "test" {
		t.Fatal("changed prior export")
	}
	q.Key = "../html"
	if _, e = exportFile(dir, q); e == nil {
		t.Fatal("accepted unsafe extension")
	}
}
func TestLocalImport(t *testing.T) {
	s := testService(t)
	for _, name := range []string{"sample.mp3", "renamed.mp3", "unsafe.html"} {
		req := httptest.NewRequest("POST", "http://127.0.0.1:1234/api/import?name="+name, strings.NewReader("sample"))
		req.Header.Set("X-Omnicast", "1")
		w := httptest.NewRecorder()
		s.ServeHTTP(w, req)
		if name == "unsafe.html" {
			if w.Code != 400 {
				t.Fatal("accepted html")
			}
			continue
		}
		var result map[string]string
		if json.Unmarshal(w.Body.Bytes(), &result) != nil || result["key"] != "local:"+id("sample") || result["id"] != id(result["key"]) {
			t.Fatal(w.Body.String())
		}
	}
	files, _ := os.ReadDir(s.dir)
	if len(files) != 1 {
		t.Fatal("duplicate copies", len(files))
	}
}
