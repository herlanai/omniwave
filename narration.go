package main

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// Request only short, plain-text utterances. Never pass podcast text on the
// command line or let it control the system speech synthesizer via [[...]].
func synthesizeMandarin(ctx context.Context, text, voice string) ([]byte, error) {
	text = strings.TrimSpace(strings.NewReplacer("[", " ", "]", " ").Replace(text))
	if text == "" || len(text) > 4096 {
		return nil, errors.New("配音文本为空或过长")
	}
	dir, err := os.MkdirTemp("", "omniwave-voice-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	file := filepath.Join(dir, "voice.wav")
	cmd := exec.CommandContext(ctx, "/usr/bin/say", "-v", voice, "-o", file, "--file-format=WAVE", "--data-format=LEI16@22050", "-f", "-")
	cmd.Stdin = strings.NewReader(text)
	if cmd.Run() != nil {
		return nil, errors.New("中文配音失败，请检查 macOS 系统音色 " + voice)
	}
	data, err := os.ReadFile(file)
	if err != nil || len(data) <= 4096 || string(data[:4]) != "RIFF" {
		return nil, errors.New("未生成中文语音，请检查 macOS 系统音色 " + voice)
	}
	return data, nil
}
