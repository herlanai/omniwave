package main

import (
	"bytes"
	"context"
	"errors"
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
	"github.com/herlanai/omnison"
	"github.com/zalando/go-keyring"
)

func TestNarrationRejectsEmptyAndOversizedInput(t *testing.T) {
	for _, input := range []string{"  ", "[[ ]] ", strings.Repeat("x", 4097)} {
		if _, err := synthesizeMandarin(t.Context(), input, "Tingting"); err == nil {
			t.Error("unexpected narration for invalid input")
		}
	}
}

func TestCaptionStatus(t *testing.T) {
	s := testService(t)
	const key = "https://example.org/ep?a=1&b=2"
	for k, data := range map[string]string{
		key:       `{"lines":[{"text":"  "},{"t":2,"text":"hello","zh":"你好"}]}`,
		"notes":   `{"notes":[{"text":"my note"}]}`,
		"empty":   `{"lines":[{"text":" "}]}`,
		"corrupt": `{"lines":`,
	} {
		if err := os.WriteFile(filepath.Join(s.dir, id(k)+".json"), []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
	}
	body := `{"keys":["notes","empty","corrupt","missing","notes","` + key + `"]}`
	req := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:1234/api/captionStatus", strings.NewReader(body))
	req.Header.Set("X-OmniWave", "1")
	w := httptest.NewRecorder()
	s.ServeHTTP(w, req)
	var got map[string]bool
	if w.Code != http.StatusOK || omnison.Unmarshal(w.Body.Bytes(), &got) != nil {
		t.Fatalf("captionStatus: %d %s", w.Code, w.Body.String())
	}
	if _, unknown := got["corrupt"]; unknown || len(got) != 4 || !got[key] || got["notes"] || got["empty"] || got["missing"] {
		t.Fatalf("unexpected status: %v", got)
	}
	if _, err := s.captionStatus(t.Context(), make([]string, 65)); err == nil {
		t.Fatal("oversized batch accepted")
	}
}

func TestBuildApp(t *testing.T) {
	home := t.TempDir()
	for _, key := range []string{"HOME", "USERPROFILE", "AppData", "XDG_CONFIG_HOME"} {
		t.Setenv(key, home)
	}
	config, err := os.UserConfigDir()
	if err != nil {
		t.Fatal(err)
	}
	log := omnilog.New(io.Discard)
	app, err := buildApp(log)
	if err != nil {
		t.Fatal(err)
	}
	if app.Name() != productName {
		t.Fatalf("unexpected app name %q", app.Name())
	}

	// A service constructor failure must reach main before RunMain is called.
	library := filepath.Join(config, productName, "library")
	if err := os.Remove(library); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(library, nil, 0600); err != nil {
		t.Fatal(err)
	}
	app, err = buildApp(log)
	var pathErr *os.PathError
	if app != nil || !errors.As(err, &pathErr) || pathErr.Path != library {
		t.Fatalf("expected library error and no application, got app=%p err=%v", app, err)
	}
}

func testService(t *testing.T) *service {
	s, err := openService(t.TempDir(), omnilog.New(io.Discard))
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestProductStorage(t *testing.T) {
	for _, tc := range []struct {
		name     string
		existing []string
		want     string
	}{
		{"fresh", nil, "OmniWave"},
		{"upgrade", []string{"OmniCast"}, "OmniCast"},
		{"both", []string{"OmniCast", "OmniWave"}, "OmniWave"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			root := t.TempDir()
			for _, name := range tc.existing {
				if err := os.MkdirAll(filepath.Join(root, name, "library"), 0700); err != nil {
					t.Fatal(err)
				}
			}
			s, err := openService(root, omnilog.New(io.Discard))
			if err != nil {
				t.Fatal(err)
			}
			if s.dir != filepath.Join(root, tc.want, "library") || s.keyringService != tc.want {
				t.Fatalf("library %s, keyring %s", s.dir, s.keyringService)
			}
		})
	}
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
		r.Header.Set("X-OmniWave", step.header)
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
	err := omnison.Unmarshal([]byte(`{"url":"https://example.org/a.mp4","channel_url":"https://www.youtube.com/@channel","subtitles":{"en":[{"ext":"vtt","url":"official"}]},"automatic_captions":{"en":[{"ext":"vtt","url":"auto"}]}}`), &v)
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
		r.Header.Set("X-OmniWave", "1")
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
		req.Header.Set("X-OmniWave", "1")
		w := httptest.NewRecorder()
		s.ServeHTTP(w, req)
		if name == "unsafe.html" {
			if w.Code != 400 {
				t.Fatal("accepted html")
			}
			continue
		}
		var result map[string]string
		if omnison.Unmarshal(w.Body.Bytes(), &result) != nil || result["key"] != "local:"+id("sample") || result["id"] != id(result["key"]) {
			t.Fatal(w.Body.String())
		}
	}
	files, _ := os.ReadDir(s.dir)
	if len(files) != 1 {
		t.Fatal("duplicate copies", len(files))
	}
}

func TestJSONStorageCompatibility(t *testing.T) {
	s := testService(t)
	post := func(op, body string, code int) string {
		t.Helper()
		r := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:1234/api/"+op, strings.NewReader(body))
		r.Header.Set("X-OmniWave", "1")
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		if w.Code != code {
			t.Fatalf("%s status %d: %s", op, w.Code, w.Body.String())
		}
		if code == 200 && w.Header().Get("Content-Type") != "application/json" {
			t.Fatalf("content type %s", w.Header().Get("Content-Type"))
		}
		return w.Body.String()
	}
	const old = `{"feeds":[{"Title":"节目 🌊","URL":"https://example.org/a"}],"extra":[9007199254740993,null,0.125]}`
	if err := os.WriteFile(filepath.Join(s.dir, id("library")+".json"), []byte(old), 0600); err != nil {
		t.Fatal(err)
	}
	const key = `{"key":"library","future":true}`
	if got := post("load", key, 200); got != old+"\n" {
		t.Fatal(got)
	}
	const updated = `{"liked":{},"extra":[9007199254740995,"引号\"和换行\n",true]}`
	post("save", "{\n\"key\":\"library\",\n\"data\":"+updated+"\n}", 200)
	for _, bad := range []string{`{"key":"library"}`, `{"key":"library","data": [}`, `{"key":"library","data":null} {}`} {
		post("save", bad, 400)
	}
	if got := post("load", key, 200); got != updated+"\n" {
		t.Fatal(got)
	}
	post("load", key+" {}", 400)
}

func TestJSONPreviewEnvelope(t *testing.T) {
	s := testService(t)
	job := &task{done: make(chan outcome, 1)}
	job.preview.Store(&Feed{Title: "播客", Episodes: []Episode{{Title: "Talk", URL: "https://example.org/a", Video: true}}})
	s.jobs.Store("p", job)
	r := httptest.NewRequest("POST", "http://127.0.0.1:1234/api/job", strings.NewReader(`{"key":"p"}`))
	r.Header.Set("X-OmniWave", "1")
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	if w.Code != 202 || !strings.Contains(w.Body.String(), `"key":"p"`) || !strings.Contains(w.Body.String(), `"preview":{"Title":"播客"`) || !strings.Contains(w.Body.String(), `"Video":true`) {
		t.Fatal(w.Code, w.Body.String())
	}
}
