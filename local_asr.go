package main

import (
	"bufio"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

const (
	qwenFile   = "qwen3-asr-0.6b-q8_0.gguf"
	qwenDigest = "f547589d5ca582e093b2d3312ad9ff13b609b43d413f972c0e92b823dde70a00"
	qwenBytes  = 1006809760
)

type task struct {
	done     chan outcome
	cancel   context.CancelFunc
	stage    atomic.Value
	preview  atomic.Pointer[Feed]
	mu       sync.Mutex
	captions strings.Builder
}

func (t *task) takeCaptions() string {
	t.mu.Lock()
	defer t.mu.Unlock()
	text := t.captions.String()
	t.captions.Reset()
	return text
}

type taskKey struct{}

func stage(ctx context.Context, msg string) {
	if t, ok := ctx.Value(taskKey{}).(*task); ok {
		t.stage.Store(msg)
	}
}
func crispPath() string {
	if exe, e := os.Executable(); e == nil && filepath.Base(filepath.Dir(exe)) == "MacOS" {
		if p, e := exec.LookPath(filepath.Join(filepath.Dir(filepath.Dir(exe)), "Helpers", "crispasr")); e == nil {
			return p
		}
	}
	if _, file, _, ok := runtime.Caller(0); ok && filepath.IsAbs(file) {
		if p, e := exec.LookPath(filepath.Join(filepath.Dir(file), "dist", "tools", "crispasr-macos-arm64", "crispasr")); e == nil {
			return p
		}
	}
	p, _ := exec.LookPath("crispasr")
	return p
}
func (s *service) qwenPath() string { return filepath.Join(filepath.Dir(s.dir), "models", qwenFile) }
func (s *service) modelReady() bool {
	f, e := os.Stat(s.qwenPath())
	return e == nil && f.Mode().IsRegular() && f.Size() == qwenBytes
}

type meter struct {
	ctx   context.Context
	total int64
}

func (m *meter) Write(b []byte) (int, error) {
	m.total += int64(len(b))
	stage(m.ctx, fmt.Sprintf("model:%d", m.total*100/qwenBytes))
	return len(b), nil
}
func storeModel(path string, r io.Reader, size int64, digest string) error {
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(path), ".download-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	h := sha256.New()
	n, err := io.Copy(io.MultiWriter(f, h), io.LimitReader(r, size+1))
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	if n != size || fmt.Sprintf("%x", h.Sum(nil)) != digest {
		return errors.New("模型校验失败")
	}
	return os.Rename(f.Name(), path)
}
func (s *service) prepareQwen(ctx context.Context) error {
	if s.modelReady() {
		return nil
	}
	if !s.modelLock.TryLock() {
		return errors.New("模型正在下载，请等待完成")
	}
	defer s.modelLock.Unlock()
	if s.modelReady() {
		return nil
	}
	stage(ctx, "model:0")
	client := *s.client
	client.Transport = &http.Transport{Proxy: http.ProxyFromEnvironment, DialContext: (&net.Dialer{Timeout: 8 * time.Second}).DialContext, ResponseHeaderTimeout: 12 * time.Second, TLSHandshakeTimeout: 10 * time.Second}
	defer client.CloseIdleConnections()
	for _, host := range []string{"huggingface.co", "hf-mirror.com"} {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		req, _ := http.NewRequestWithContext(ctx, "GET", "https://"+host+"/cstr/qwen3-asr-0.6b-GGUF/resolve/main/"+qwenFile, nil)
		res, e := client.Do(req)
		if e != nil {
			continue
		}
		if res.StatusCode == 200 {
			e = storeModel(s.qwenPath(), io.TeeReader(res.Body, &meter{ctx: ctx}), qwenBytes, qwenDigest)
			res.Body.Close()
			if e == nil {
				return nil
			}
		} else {
			res.Body.Close()
		}
	}
	return errors.New("模型下载或校验失败，请检查网络及可用空间后重试")
}
func (s *service) qwen(ctx context.Context, file, dir string) (string, error) {
	stage(ctx, "convert")
	wav := filepath.Join(dir, "audio.wav")
	err := exec.CommandContext(ctx, "/usr/bin/afconvert", "-f", "WAVE", "-d", "LEI16@16000", "-c", "1", file, wav).Run()
	if err != nil {
		if e := exec.CommandContext(ctx, ffmpegPath(), "-nostdin", "-y", "-protocol_whitelist", "file", "-i", file, "-vn", "-ac", "1", "-ar", "16000", wav).Run(); e != nil {
			return "", errors.New("无法提取音轨，请尝试安装 ffmpeg 或更换音频格式")
		}
	}
	text, err := s.recognizeWAV(ctx, wav)
	if err == nil && text == "" {
		return "", errors.New("未生成字幕，请检查音频中是否包含语音")
	}
	return text, err
}
func (s *service) recognizeWAV(ctx context.Context, wav string) (string, error) {
	stage(ctx, "recognize")
	// Flush complete SRT blocks as the decoder finishes each slice, keeping
	// one model loaded and the engine's native overlap and deduplication.
	cmd := exec.CommandContext(ctx, crispPath(), "-m", s.qwenPath(), "-f", wav, "-osrt", "--flush-after", "1", "-pp", "-sp", "-ml", "85", "-sow", "-np", "-t", "8", "-l", "auto", "--lid-backend", "off")
	cmd.Stderr = recognitionProgress{ctx}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return "", err
	}
	if err = cmd.Start(); err != nil {
		return "", err
	}
	text, readErr := readCaptions(ctx, stdout)
	if readErr != nil {
		stdout.Close()
	}
	if err := cmd.Wait(); err != nil || readErr != nil {
		return "", errors.New("本地识别未能完成，请检查模型和音频格式")
	}
	return text, nil
}

type recognitionProgress struct{ ctx context.Context }

func (p recognitionProgress) Write(b []byte) (int, error) {
	for _, line := range strings.Split(string(b), "\n") {
		var percent int
		if _, err := fmt.Sscanf(line, "crispasr: progress = %d%%", &percent); err == nil {
			stage(p.ctx, fmt.Sprintf("recognize:%d", percent))
		}
	}
	return len(b), nil
}

func readCaptions(ctx context.Context, r io.Reader) (string, error) {
	var all, block strings.Builder
	job, _ := ctx.Value(taskKey{}).(*task)
	flush := func() {
		if strings.Contains(block.String(), "-->") {
			block.WriteByte('\n')
			all.WriteString(block.String())
			if job != nil {
				job.mu.Lock()
				job.captions.WriteString(block.String())
				job.mu.Unlock()
			}
		}
		block.Reset()
	}
	scan := bufio.NewScanner(r)
	scan.Buffer(make([]byte, 4096), 1<<20)
	for scan.Scan() {
		if scan.Text() == "" {
			flush()
			continue
		}
		block.WriteString(scan.Text())
		block.WriteByte('\n')
	}
	flush()
	return all.String(), scan.Err()
}
