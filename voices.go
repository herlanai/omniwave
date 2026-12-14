package main

import (
	"context"
	"errors"
	"os/exec"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
)

type voiceOption struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Group string `json:"group"`
}

// Speaker IDs match the pinned Qwen3-TTS CustomVoice checkpoint.
var mlxVoices = []voiceOption{
	{"Vivian", "Vivian · 清亮女声", "中文"},
	{"Serena", "Serena · 温柔女声", "中文"},
	{"Uncle_Fu", "Uncle Fu · 醇厚男声", "中文"},
	{"Dylan", "Dylan · 北京男声", "中文"},
	{"Eric", "Eric · 四川男声", "中文"},
	{"Ryan", "Ryan · 活力男声", "其他音色"},
	{"Aiden", "Aiden · 阳光男声", "其他音色"},
	{"Ono_Anna", "Ono Anna · 俏皮女声", "其他音色"},
	{"Sohee", "Sohee · 温暖女声", "其他音色"},
}

var sayLine = regexp.MustCompile(`^(.+?)\s+(zh_CN|zh_TW|zh_HK)\s+#`)

type systemVoices struct {
	options []voiceOption
	names   map[string]string
}

func parseSystemVoices(output string) systemVoices {
	groups := map[string]string{"zh_CN": "普通话", "zh_TW": "台湾华语", "zh_HK": "粤语"}
	// "say" changes localized suffixes between launches. Persist only the
	// locale and speaker, resolving the full name again for synthesis.
	voices := []voiceOption{{"Tingting", "婷婷 · Tingting", "普通话"}}
	names := map[string]string{"Tingting": "Tingting"}
	for _, line := range strings.Split(output, "\n") {
		fields := sayLine.FindStringSubmatch(strings.TrimSpace(line))
		if fields == nil {
			continue
		}
		name, _, _ := strings.Cut(fields[1], " (")
		id := fields[2] + ":" + name
		if name == "Tingting" || names[id] != "" {
			continue
		}
		names[id] = fields[1]
		switch name {
		case "Meijia":
			name = "美佳 · Meijia"
		case "Sinji":
			name = "善怡 · Sinji"
		}
		voices = append(voices, voiceOption{id, name, groups[fields[2]]})
	}
	return systemVoices{voices, names}
}

type voiceCatalog struct {
	mu   sync.Mutex
	list systemVoices
}

func (v *voiceCatalog) system(ctx context.Context, refresh bool) systemVoices {
	v.mu.Lock()
	defer v.mu.Unlock()
	if refresh || v.list.names == nil {
		ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
		defer cancel()
		if data, err := exec.CommandContext(ctx, "/usr/bin/say", "-v", "?").Output(); err == nil {
			v.list = parseSystemVoices(string(data))
		}
	}
	if v.list.names == nil {
		return parseSystemVoices("")
	}
	return v.list
}

func (s *service) narrate(ctx context.Context, q request) ([]byte, error) {
	if q.Model == "mlx" {
		if q.Voice == "" {
			q.Voice = "Vivian"
		}
		if !slices.ContainsFunc(mlxVoices, func(v voiceOption) bool { return v.ID == q.Voice }) {
			return nil, errors.New("未知的增强配音音色")
		}
		return s.liveSpeech(ctx, q.Text, q.Voice)
	}
	if q.Voice == "" {
		q.Voice = "Tingting"
	}
	name := "Tingting"
	if q.Voice != "Tingting" {
		name = s.voices.system(ctx, false).names[q.Voice]
		if name == "" {
			return nil, errors.New("系统音色已不可用，请在设置中重新选择")
		}
	}
	return synthesizeMandarin(ctx, q.Text, name)
}
