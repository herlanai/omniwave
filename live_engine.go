package main

import (
	"bufio"
	"context"
	_ "embed"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/herlanai/omnison"
)

//go:embed scripts/live.py
var liveScript string

type liveEngine struct {
	install sync.Mutex
	mu      sync.Mutex
	worker  *liveWorker
}

type liveWorker struct {
	cmd    *exec.Cmd
	input  io.WriteCloser
	output *bufio.Reader
	idle   *time.Timer
}

func (s *service) liveDir() string    { return filepath.Join(filepath.Dir(s.dir), "live-v1") }
func (s *service) livePython() string { return filepath.Join(s.liveDir(), "runtime", "bin", "python") }
func findUV() string {
	if uv, err := exec.LookPath("uv"); err == nil {
		return uv
	}
	if home, err := os.UserHomeDir(); err == nil {
		uv, _ := exec.LookPath(filepath.Join(home, ".local", "bin", "uv"))
		return uv
	}
	return ""
}

func (s *service) liveReady() bool {
	for _, f := range []string{"runtime/bin/python", "asr/model.safetensors", "mt/model.safetensors", "tts/model.safetensors", "tts/speech_tokenizer/model.safetensors", "ready"} {
		if st, err := os.Stat(filepath.Join(s.liveDir(), f)); err != nil || !st.Mode().IsRegular() {
			return false
		}
	}
	return true
}
func (s *service) liveInfo() map[string]bool {
	return map[string]bool{"ready": s.liveReady(), "uv": findUV() != ""}
}
func (s *service) installLive(ctx context.Context) error {
	if !s.live.install.TryLock() {
		return errors.New("增强模型正在安装")
	}
	defer s.live.install.Unlock()
	if s.liveReady() {
		return nil
	}
	uv := findUV()
	if uv == "" {
		return errors.New("请先安装 uv，再下载增强模型")
	}
	dir := s.liveDir()
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	stage(ctx, "runtime")
	if _, err := os.Stat(s.livePython()); err != nil {
		if exec.CommandContext(ctx, uv, "venv", "--python", "3.12", filepath.Join(dir, "runtime")).Run() != nil {
			return errors.New("无法准备 Python 3.12 环境，请检查 uv 和网络")
		}
	}
	if exec.CommandContext(ctx, uv, "pip", "install", "--python", s.livePython(), "mlx-audio==0.4.8", "mlx-lm==0.32.2", "mlx==0.32.5", "transformers==5.27.1", "huggingface-hub==2.7.0").Run() != nil {
		return errors.New("无法安装 MLX 运行环境，请检查网络后重试")
	}
	cmd := exec.CommandContext(ctx, s.livePython(), "-I", "-c", liveScript, dir, "install")
	cmd.Env = append(os.Environ(), "HF_HUB_DISABLE_TELEMETRY=1", "HF_HUB_DOWNLOAD_TIMEOUT=45", "HF_HUB_DISABLE_XET=1")
	out, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	if err = cmd.Start(); err != nil {
		return err
	}
	scanner := bufio.NewScanner(out)
	for scanner.Scan() {
		line := scanner.Text()
		key, _, _ := strings.Cut(line, ":")
		switch key {
		case "asr", "mt", "tts", "verify":
			stage(ctx, line)
		}
	}
	if cmd.Wait() != nil || scanner.Err() != nil {
		return errors.New("增强模型下载、校验或加载失败。请检查网络和可用空间后重试")
	}
	return atomicWrite(filepath.Join(dir, "ready"), strings.NewReader("1"))
}

func (e *liveEngine) closeWorker() {
	w := e.worker
	if w == nil {
		return
	}
	if w.idle != nil {
		w.idle.Stop()
	}
	w.input.Close()
	w.cmd.Process.Kill()
	w.cmd.Wait()
	e.worker = nil
}
func (s *service) startWorker() error {
	cmd := exec.Command(s.livePython(), "-I", "-c", liveScript, s.liveDir(), "run")
	cmd.Env = append(os.Environ(), "HF_HUB_OFFLINE=1", "HF_HUB_DISABLE_TELEMETRY=1")
	in, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		in.Close()
		return err
	}
	if err = cmd.Start(); err != nil {
		return err
	}
	s.live.worker = &liveWorker{cmd: cmd, input: in, output: bufio.NewReader(out)}
	return nil
}

// Serialize Metal work. Queued requests recheck cancellation before touching
// the worker. Always drain the in-flight reply, even if the user has sought.
func (s *service) liveCall(ctx context.Context, op, text, voice string) (string, error) {
	if strings.TrimSpace(text) == "" || len(text) > 4096 {
		return "", errors.New("无效的推理输入")
	}
	if !s.liveReady() {
		return "", errors.New("请在设置中安装增强模型")
	}
	e := &s.live
	e.mu.Lock()
	defer e.mu.Unlock()
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	if e.worker == nil {
		if err := s.startWorker(); err != nil {
			return "", errors.New("无法启动 MLX 引擎")
		}
	}
	w := e.worker
	if w.idle != nil {
		w.idle.Stop()
	}
	req, err := omnison.Append(nil, map[string]string{"op": op, "text": text, "voice": voice})
	if err != nil {
		return "", err
	}
	timeout := time.AfterFunc(45*time.Second, func() { w.cmd.Process.Kill() })
	defer timeout.Stop()
	var reply struct {
		Value string
		Error string
	}
	if _, err = w.input.Write(append(req, '\n')); err == nil {
		var line []byte
		if line, err = w.output.ReadBytes('\n'); err == nil {
			err = omnison.Unmarshal(line, &reply)
		}
	}
	if err != nil {
		e.closeWorker()
		return "", errors.New("MLX 推理超时或进程中断")
	}
	var idle *time.Timer
	idle = time.AfterFunc(2*time.Minute, func() {
		e.mu.Lock()
		defer e.mu.Unlock()
		if e.worker == w && w.idle == idle {
			e.closeWorker()
		}
	})
	w.idle = idle
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	if reply.Error != "" || reply.Value == "" {
		return "", fmt.Errorf("MLX %s 推理失败 (%s)", op, reply.Error)
	}
	return reply.Value, nil
}

func (s *service) liveSpeech(ctx context.Context, text, voice string) ([]byte, error) {
	clip, err := s.liveCall(ctx, "tts", text, voice)
	if err != nil {
		return nil, err
	}
	data, err := base64.StdEncoding.DecodeString(clip)
	if err != nil || len(data) <= 44 || string(data[:4]) != "RIFF" {
		return nil, errors.New("未能合成中文语音")
	}
	return data, nil
}
