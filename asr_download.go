package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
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
	mu       sync.Mutex
	received int64
}

func (m *audioMeter) Write(p []byte) (int, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	prev := m.received
	m.received += int64(len(p))
	if prev == 0 || m.received>>17 != prev>>17 || m.received == m.size {
		stage(m.ctx, fmt.Sprintf("audio:%d:%d", m.received, m.size))
	}
	return len(p), nil
}

var errAudioIdle = errors.New("音轨下载长时间没有响应，请检查网络后重试")
var errBadRange = errors.New("音轨服务器未返回匹配的分段")

// Each request gets its own inactivity deadline, including the wait for
// response headers. A slow but active stream can keep downloading.
type audioStream struct {
	*http.Response
	timer  *time.Timer
	cancel context.CancelCauseFunc
	idle   time.Duration
}

func (s *service) openAudio(req *http.Request, idle time.Duration) (*audioStream, error) {
	ctx, cancel := context.WithCancelCause(req.Context())
	timer := time.AfterFunc(idle, func() { cancel(errAudioIdle) })
	res, err := s.client.Do(req.WithContext(ctx))
	if err != nil {
		timer.Stop()
		defer cancel(nil)
		if cause := context.Cause(ctx); cause != nil {
			return nil, cause
		}
		return nil, err
	}
	timer.Reset(idle)
	return &audioStream{res, timer, cancel, idle}, nil
}

func (a *audioStream) Close() {
	a.timer.Stop()
	a.cancel(nil)
	a.Body.Close()
}

func (a *audioStream) Read(p []byte) (int, error) {
	n, err := a.Body.Read(p)
	if n > 0 {
		a.timer.Reset(a.idle)
	}
	if err != nil && errors.Is(context.Cause(a.Request.Context()), errAudioIdle) {
		err = errAudioIdle
	}
	return n, err
}

func (s *service) fetchMedia(ctx context.Context, raw, path string) error {
	return s.downloadAudio(ctx, raw, path, 10*time.Second)
}

func (s *service) downloadAudio(ctx context.Context, raw, path string, idle time.Duration) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, raw, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 "+productName+"/1.0")
	req.Header.Set("Accept-Encoding", "identity")
	for attempt := 0; attempt < 2; attempt++ {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if attempt > 0 {
			stage(ctx, "audioSingle")
		}
		var stream *audioStream
		stream, err = s.openAudio(req, idle)
		if err != nil {
			continue
		}
		if stream.StatusCode != http.StatusOK {
			stream.Close()
			return fmt.Errorf("音轨下载失败：HTTP %s", stream.Status)
		}
		f, e := os.Create(path)
		if e != nil {
			stream.Close()
			return e
		}
		err = s.copyTrack(ctx, f, stream, attempt == 0)
		stream.Close()
		closeErr := f.Close()
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if closeErr != nil {
			return closeErr
		}
		if err == nil {
			return nil
		}
		var diskErr *os.PathError
		if errors.As(err, &diskErr) {
			return err
		}
	}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	return fmt.Errorf("音轨下载中断：%w", err)
}

// Each segment has a single writer. next is the first byte not yet written,
// so even a partially received range can be resumed without double counting.
type audioSegment struct {
	next, end int64
	err       error
}

func (p *audioSegment) write(f *os.File, src io.Reader, meter *audioMeter) {
	n, err := io.CopyN(io.MultiWriter(io.NewOffsetWriter(f, p.next), meter), src, p.end-p.next)
	p.next += n
	p.err = err
}

func (s *service) copyTrack(ctx context.Context, f *os.File, src *audioStream, parallel bool) error {
	size := src.ContentLength
	meter := &audioMeter{ctx: ctx, size: size}
	validator := src.Header.Get("ETag")
	field := "ETag"
	if validator == "" || strings.HasPrefix(validator, "W/") {
		field = "Last-Modified"
		validator = src.Header.Get(field)
	}
	if !parallel || size < 8<<20 || !strings.EqualFold(src.Header.Get("Accept-Ranges"), "bytes") || validator == "" {
		n, err := io.Copy(io.MultiWriter(f, meter), src)
		if err != nil {
			return err
		}
		if n == 0 {
			return errors.New("音轨为空")
		}
		if size > 0 && n != size {
			return io.ErrUnexpectedEOF
		}
		return nil
	}
	parts := [3]audioSegment{}
	for i := range parts {
		parts[i].next = size * int64(i) / 3
		parts[i].end = size * int64(i+1) / 3
	}
	fetch := func(p *audioSegment) {
		req := src.Request.Clone(ctx)
		req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", p.next, p.end-1))
		req.Header.Set("If-Range", validator)
		part, err := s.openAudio(req, src.idle)
		if err != nil {
			p.err = err
			return
		}
		defer part.Close()
		expected := fmt.Sprintf("bytes %d-%d/%d", p.next, p.end-1, size)
		tag := part.Header.Get(field)
		if part.StatusCode != http.StatusPartialContent || part.Header.Get("Content-Range") != expected ||
			(tag != "" && tag != validator) || (part.ContentLength >= 0 && part.ContentLength != p.end-p.next) {
			p.err = errBadRange
			return
		}
		p.write(f, part, meter)
	}
	var wg sync.WaitGroup
	for i := 1; i < len(parts); i++ {
		wg.Go(func() { fetch(&parts[i]) })
	}
	parts[0].write(f, src, meter)
	// The primary response is intentionally idle while we wait for the other
	// two streams. If the server ignores Range we can continue it in place.
	src.timer.Stop()
	wg.Wait()
	if ctx.Err() != nil {
		return ctx.Err()
	}
	canContinue := parts[0].err == nil
	for i := range parts {
		p := &parts[i]
		if p.err == nil {
			continue
		}
		if !errors.Is(p.err, errBadRange) {
			stage(ctx, fmt.Sprintf("audioRetry:%d:%d", meter.received, size))
			fetch(p)
			if ctx.Err() != nil {
				return ctx.Err()
			}
			if p.err == nil {
				continue
			}
		}
		if !canContinue {
			return p.err
		}
		stage(ctx, "audioSingle")
		src.timer.Reset(src.idle)
		pos := size / 3
		for j := 1; j < len(parts); j++ {
			segment := &parts[j]
			if segment.next >= segment.end {
				continue
			}
			if _, err := io.CopyN(io.Discard, src, segment.next-pos); err != nil {
				return err
			}
			segment.write(f, src, meter)
			if segment.err != nil {
				return segment.err
			}
			pos = segment.end
		}
		return nil
	}
	return nil
}
