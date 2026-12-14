package main

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"sync"
	"sync/atomic"
)

func (s *service) fetchTrack(ctx context.Context, q request, path string) error {
	if q.AudioURL != "" && q.AudioURL != q.URL {
		if err := s.fetchMedia(ctx, q.AudioURL, path); err == nil {
			return nil
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		stage(ctx, "fallback")
	}
	return s.fetchMedia(ctx, q.URL, path)
}

type audioMeter struct {
	ctx      context.Context
	size     int64
	received atomic.Int64
}

func (m *audioMeter) Write(p []byte) (int, error) {
	n := m.received.Add(int64(len(p)))
	if n == int64(len(p)) || n>>17 != (n-int64(len(p)))>>17 || n == m.size {
		stage(m.ctx, fmt.Sprintf("audio:%d:%d", n, m.size))
	}
	return len(p), nil
}

// Only combine ranges of the same version. Keep the original response open
// until both extra ranges succeed so a server ignoring Range costs no restart.
func (s *service) fetchMedia(ctx context.Context, raw, path string) error {
	res, err := s.getResponse(ctx, raw)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	file, err := os.Create(path)
	if err != nil {
		return err
	}
	meter := &audioMeter{ctx: ctx, size: res.ContentLength}
	copyErr := s.copyTrack(ctx, file, res, meter)
	closeErr := file.Close()
	if copyErr != nil {
		return copyErr
	}
	if meter.received.Load() == 0 {
		return fmt.Errorf("音轨为空")
	}
	return closeErr
}

func (s *service) copyTrack(ctx context.Context, f *os.File, res *http.Response, meter *audioMeter) error {
	size := res.ContentLength
	validator := res.Header.Get("ETag")
	if validator == "" || strings.HasPrefix(validator, "W/") {
		validator = res.Header.Get("Last-Modified")
	}
	dst := io.MultiWriter(f, meter)
	if size < 8<<20 || res.StatusCode != 200 || res.Header.Get("Accept-Ranges") != "bytes" || validator == "" {
		_, err := io.Copy(dst, res.Body)
		return err
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	var failed atomic.Bool
	var wg sync.WaitGroup
	for i := int64(1); i < 3; i++ {
		wg.Go(func() {
			start, end := size*i/3, size*(i+1)/3
			req := res.Request.Clone(ctx)
			req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", start, end-1))
			req.Header.Set("If-Range", validator)
			part, err := s.client.Do(req)
			if err != nil {
				failed.Store(true)
				cancel()
				return
			}
			defer part.Body.Close()
			if part.StatusCode == 206 && part.Header.Get("Content-Range") == fmt.Sprintf("bytes %d-%d/%d", start, end-1, size) {
				_, err = io.CopyN(io.MultiWriter(io.NewOffsetWriter(f, start), meter), part.Body, end-start)
				if err == nil {
					return
				}
			}
			failed.Store(true)
			cancel()
		})
	}
	_, err := io.CopyN(dst, res.Body, size/3)
	if err != nil {
		cancel()
	}
	wg.Wait()
	if err == nil && failed.Load() {
		meter.received.Store(size / 3)
		_, err = io.CopyN(dst, res.Body, size-size/3)
	}
	return err
}
