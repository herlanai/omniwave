package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sync"
	"time"

	"github.com/herlanai/omnifuse"
	"github.com/herlanai/omnigo"
	"github.com/herlanai/omnilog"
	"github.com/herlanai/omnison"
)

const productName = "OmniWave"

type rateLimitError struct{ retryAfter string }

func (e *rateLimitError) Error() string { return "在线服务请求过于频繁，请稍后重试" }

type service struct {
	googleMu       sync.Mutex
	googleNext     time.Time
	voices         voiceCatalog
	jobs           sync.Map
	live           liveEngine
	modelLock      sync.Mutex
	dir            string
	keyringService string
	log            *omnilog.Logger
	client         *http.Client
}

func newService(log *omnilog.Logger) (*service, error) {
	d, err := os.UserConfigDir()
	if err != nil {
		return nil, err
	}
	return openService(d, log)
}

func openService(configDir string, log *omnilog.Logger) (*service, error) {
	// Keep existing libraries, models and credentials together without moving user data.
	const legacyName = "OmniCast"
	name := productName
	if _, err := os.Stat(filepath.Join(configDir, name, "library")); os.IsNotExist(err) {
		if _, err := os.Stat(filepath.Join(configDir, legacyName, "library")); err == nil {
			name = legacyName
		} else if !os.IsNotExist(err) {
			return nil, err
		}
	}
	dir := filepath.Join(configDir, name, "library")
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	return &service{dir: dir, keyringService: name, log: log, client: &http.Client{Transport: desktopClientTransport(), Timeout: 30 * time.Minute}}, nil
}

func newDesktopApp(s *service) (*omnigo.Application, error) {
	root, err := fs.Sub(assets, "web-dist")
	if err != nil {
		return nil, err
	}
	return omnigo.New(omnigo.Options{
		Name: productName,
		Window: &omnigo.WindowOptions{
			Title: productName, URL: "/",
			Width: 1280, Height: 840, MinWidth: 800, MinHeight: 560,
			TitleBarStyle:        omnigo.TitleBarHidden,
			TrafficLightPosition: &omnigo.Point{X: 17, Y: 14},
		},
		Assets:        root,
		Registrations: []omnigo.Registration{omnigo.Route("/api/", s)},
	})
}

func buildApp(log *omnilog.Logger) (*omnigo.Application, error) {
	var app *omnigo.Application
	_, err := omnifuse.Build(log, newService, newDesktopApp, omnifuse.Into(&app))
	return app, err
}

func runDesktop() {
	if runtime.GOOS == "darwin" {
		// Finder launches applications with a minimal PATH.
		os.Setenv("PATH", os.Getenv("PATH")+":/opt/homebrew/bin:/usr/local/bin")
	}
	log := omnilog.New(os.Stderr)
	app, err := buildApp(log)
	if err == nil {
		log.Info().Msg(productName + " started")
		err = app.RunMain()
	}
	if err != nil {
		log.Error().Str("error", err.Error()).Msg("startup failed")
		os.Exit(1)
	}
}
func id(key string) string { return fmt.Sprintf("%x", sha256.Sum256([]byte(key))) }

type request struct {
	Voice                                         string
	Key, URL, AudioURL, Text, Model, Base, Secret string
	ETag, LastModified                            string
	Keys                                          []string
	Start                                         float64
	data                                          json.RawMessage
}

// Only saves carry arbitrary JSON. Keep it opaque so identifiers and unrecognized
// library fields round-trip exactly, without forcing all requests onto the fallback codec.
func decodeRequest(op string, body []byte, q *request) error {
	if op != "save" {
		return omnison.Unmarshal(body, q)
	}
	var save struct {
		Key  string
		Data json.RawMessage
	}
	if err := omnison.Unmarshal(body, &save); err != nil {
		return err
	}
	if len(save.Data) == 0 {
		return fmt.Errorf("missing save data")
	}
	q.Key, q.data = save.Key, save.Data
	return nil
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	body, err := omnison.Append(nil, value)
	if err != nil {
		http.Error(w, "无法编码 JSON 响应", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	w.Write(append(body, '\n'))
}

func (s *service) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	host, _, _ := net.SplitHostPort(r.Host)
	if host != "127.0.0.1" && host != "localhost" && host != "::1" {
		http.Error(w, "Invalid host", 403)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	if (r.Method == "GET" || r.Method == "HEAD") && regexp.MustCompile("^/api/media/[a-f0-9]{64}$").MatchString(r.URL.Path) {
		w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
		http.ServeFile(w, r, filepath.Join(s.dir, filepath.Base(r.URL.Path)+".media"))
		return
	}
	if r.URL.Path == "/api/import" && r.Method == "POST" && r.Header.Get("X-OmniWave") == "1" {
		s.importMedia(w, r)
		return
	}
	if r.Method != "POST" || r.Header.Get("X-OmniWave") != "1" {
		http.Error(w, "Invalid request", 400)
		return
	}
	op := r.URL.Path[5:]
	var q request
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<20))
	if err != nil || decodeRequest(op, body, &q) != nil {
		http.Error(w, "Invalid request", 400)
		return
	}
	var result any
	switch op {
	case "translate", "translateAI", "liveTranslate", "liveWindow", "narrate":
		// The desktop host normally ends writes after 20s. A local AI model
		// may need longer on its first request.
		_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(125 * time.Second))
		result, err = s.run(r.Context(), op, q)
	case "job", "cancel":
		value, ok := s.jobs.Load(q.Key)
		if !ok {
			http.Error(w, "任务不存在", 404)
			return
		}
		job := value.(*task)
		if op == "cancel" {
			job.cancel()
			writeJSON(w, http.StatusOK, true)
			return
		}
		select {
		case done := <-job.done:
			result, err = done.result, done.err
			s.jobs.Delete(q.Key)
		default:
			if progress := job.stage.Load(); progress != nil {
				w.Header().Set("X-Stage", progress.(string))
			}
			if preview := job.preview.Swap(nil); preview != nil {
				writeJSON(w, http.StatusAccepted, struct {
					Key     string `json:"key"`
					Preview *Feed  `json:"preview"`
				}{q.Key, preview})
			} else if partial := job.takeCaptions(); partial != "" {
				writeJSON(w, http.StatusAccepted, map[string]string{"key": q.Key, "partial": partial})
			} else {
				writeJSON(w, http.StatusAccepted, q.Key)
			}
			return
		}
	case "installLive", "installModel", "download", "asr", "ai", "feed", "youtube", "captions", "search", "channelSearch":
		s.log.Info().Str("operation", op).Msg("started")
		token := rand.Text()
		ch := make(chan outcome, 1)
		timeout := 2 * time.Hour
		if op == "installLive" {
			timeout = 24 * time.Hour
		}
		ctx, cancel := context.WithTimeout(context.Background(), timeout)
		job := &task{done: ch, cancel: cancel}
		s.jobs.Store(token, job)
		go func() {
			ctx := context.WithValue(ctx, taskKey{}, job)
			defer cancel()
			data, e := s.run(ctx, op, q)
			if ctx.Err() == context.Canceled {
				e = fmt.Errorf("任务已取消")
			}
			ch <- outcome{data, e}
			time.AfterFunc(5*time.Minute, func() { s.jobs.Delete(token) })
		}()
		writeJSON(w, http.StatusAccepted, token)
		return
	default:
		result, err = s.run(r.Context(), op, q)
	}
	if err != nil {
		s.log.Warn().Str("operation", op).Msg("request failed")
		if limit, ok := err.(*rateLimitError); ok {
			if limit.retryAfter != "" {
				w.Header().Set("Retry-After", limit.retryAfter)
			}
			http.Error(w, limit.Error(), http.StatusTooManyRequests)
			return
		}
		http.Error(w, err.Error(), 422)
		return
	}
	if data, ok := result.([]byte); ok {
		if op == "narrate" {
			w.Header().Set("Content-Type", "audio/wav")
		} else {
			w.Header().Set("Content-Type", "image/png")
		}
		w.Write(data)
		return
	}
	writeJSON(w, http.StatusOK, result)
}
func atomicWrite(path string, src io.Reader) error {
	f, e := os.CreateTemp(filepath.Dir(path), "part-")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	_, e = io.Copy(f, src)
	ce := f.Close()
	if e != nil {
		return e
	}
	if ce != nil {
		return ce
	}
	return os.Rename(f.Name(), path)
}
func (s *service) get(ctx context.Context, u string) (io.ReadCloser, error) {
	res, err := s.getResponse(ctx, u)
	if err != nil {
		return nil, err
	}
	return res.Body, nil
}

func (s *service) getResponse(ctx context.Context, u string) (*http.Response, error) {
	req, e := http.NewRequestWithContext(ctx, "GET", u, nil)
	if e != nil {
		return nil, e
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 "+productName+"/1.0")
	res, e := s.client.Do(req)
	if e != nil {
		return nil, e
	}
	if res.StatusCode/100 != 2 {
		res.Body.Close()
		if res.StatusCode == http.StatusTooManyRequests && req.URL.Hostname() == "translate.googleapis.com" {
			return nil, &rateLimitError{res.Header.Get("Retry-After")}
		}
		return nil, fmt.Errorf("HTTP %s", res.Status)
	}
	return res, nil
}
func account(q request) string {
	u, _ := url.Parse(q.Base)
	if u == nil {
		return ""
	}
	return u.String()
}

type outcome struct {
	result any
	err    error
}
