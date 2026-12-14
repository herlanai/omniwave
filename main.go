package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"embed"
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
)

//go:embed web
var assets embed.FS

type service struct {
	jobs      sync.Map
	modelLock sync.Mutex
	dir       string
	log       *omnilog.Logger
	client    *http.Client
}

func newService(log *omnilog.Logger) (*service, error) {
	d, err := os.UserConfigDir()
	if err != nil {
		return nil, err
	}
	d = filepath.Join(d, "OmniCast", "library")
	return &service{dir: d, log: log, client: &http.Client{Timeout: 30 * time.Minute}}, os.MkdirAll(d, 0700)
}
func main() {
	if runtime.GOOS == "darwin" {
		// Finder launches applications with a minimal PATH.
		os.Setenv("PATH", os.Getenv("PATH")+":/opt/homebrew/bin:/usr/local/bin")
	}
	log := omnilog.New(os.Stderr)
	var app *omnigo.Application
	container, err := omnifuse.New(omnifuse.Supply(log), omnifuse.Provide(newService), omnifuse.Invoke(func(s *service) error {
		root, e := fs.Sub(assets, "web")
		if e != nil {
			return e
		}
		app, e = omnigo.New(omnigo.Options{Name: "OmniCast", Window: &omnigo.WindowOptions{Title: "OmniCast", URL: "/", Width: 1280, Height: 840, MinWidth: 800, MinHeight: 560, TitleBarStyle: omnigo.TitleBarHidden, TrafficLightPosition: &omnigo.Point{X: 17, Y: 14}}, Assets: root, Registrations: []omnigo.Registration{omnigo.Route("/api/", s)}})
		return e
	}))
	ctx := context.Background()
	if err == nil {
		err = container.Start(ctx)
	}
	if err == nil {
		log.Info().Msg("OmniCast started")
		err = app.RunMain()
		container.Stop(ctx)
	}
	if err != nil {
		log.Error().Str("error", err.Error()).Msg("startup failed")
		os.Exit(1)
	}
}
func id(key string) string { return fmt.Sprintf("%x", sha256.Sum256([]byte(key))) }

type request struct {
	Key, URL, Text, Model, Base, Secret string
	Data                                json.RawMessage
}

func (s *service) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	host, _, _ := net.SplitHostPort(r.Host)
	if host != "127.0.0.1" && host != "localhost" && host != "::1" {
		http.Error(w, "Invalid host", 403)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	if r.Method == "GET" && regexp.MustCompile("^/api/media/[a-f0-9]{64}$").MatchString(r.URL.Path) {
		w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
		http.ServeFile(w, r, filepath.Join(s.dir, filepath.Base(r.URL.Path)+".media"))
		return
	}
	if r.URL.Path == "/api/import" && r.Method == "POST" && r.Header.Get("X-Omnicast") == "1" {
		s.importMedia(w, r)
		return
	}
	var q request
	if r.Method != "POST" || r.Header.Get("X-Omnicast") != "1" || json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<20)).Decode(&q) != nil {
		http.Error(w, "Invalid request", 400)
		return
	}
	op := r.URL.Path[5:]
	var result any
	var err error
	switch op {
	case "job", "cancel":
		value, ok := s.jobs.Load(q.Key)
		if !ok {
			http.Error(w, "任务不存在", 404)
			return
		}
		job := value.(*task)
		if op == "cancel" {
			job.cancel()
			json.NewEncoder(w).Encode(true)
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
			w.WriteHeader(202)
			json.NewEncoder(w).Encode(q.Key)
			return
		}
	case "installModel", "download", "asr", "ai", "feed", "youtube", "translate", "captions", "search", "channelSearch":
		s.log.Info().Str("operation", op).Msg("started")
		token := rand.Text()
		ch := make(chan outcome, 1)
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Hour)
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
		w.WriteHeader(202)
		json.NewEncoder(w).Encode(token)
		return
	default:
		result, err = s.run(r.Context(), op, q)
	}
	if err != nil {
		s.log.Warn().Str("operation", op).Msg("request failed")
		http.Error(w, err.Error(), 422)
		return
	}
	if png, ok := result.([]byte); ok {
		w.Header().Set("Content-Type", "image/png")
		w.Write(png)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(result)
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
	req, e := http.NewRequestWithContext(ctx, "GET", u, nil)
	if e != nil {
		return nil, e
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 OmniCast/1.0")
	res, e := s.client.Do(req)
	if e != nil {
		return nil, e
	}
	if res.StatusCode/100 != 2 {
		res.Body.Close()
		return nil, fmt.Errorf("HTTP %s", res.Status)
	}
	return res.Body, nil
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
