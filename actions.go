package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode"

	"github.com/herlanai/omnigo/omniwindow/system"
	"github.com/herlanai/omnison"
	"github.com/skip2/go-qrcode"
	"github.com/zalando/go-keyring"
)

func (s *service) run(ctx context.Context, op string, q request) (any, error) {
	path := filepath.Join(s.dir, id(q.Key))
	switch op {
	case "liveInfo":
		return s.liveInfo(), nil
	case "installLive":
		return nil, s.installLive(ctx)
	case "liveWindow":
		return s.liveWindow(ctx, q)
	case "liveTranslate":
		return s.liveCall(ctx, "mt", q.Text, "")
	case "voices":
		return map[string][]voiceOption{"light": s.voices.system(ctx, true).options, "mlx": mlxVoices}, nil
	case "narrate":
		return s.narrate(ctx, q)
	case "export":
		home, err := os.UserHomeDir()
		if err != nil {
			return nil, err
		}
		return exportFile(filepath.Join(home, "Downloads"), q)
	case "installModel":
		return nil, s.prepareQwen(ctx)
	case "deleteModel":
		if !s.modelLock.TryLock() {
			return nil, fmt.Errorf("模型正在下载或识别中")
		}
		defer s.modelLock.Unlock()
		return nil, os.Remove(s.qwenPath())
	case "asrInfo":
		return map[string]bool{"ready": s.modelReady(), "engine": crispPath() != ""}, nil
	case "tools":
		_, info := youtubeTool()
		return info, nil
	case "captionStatus":
		return s.captionStatus(ctx, q.Keys)
	case "save":
		return nil, atomicWrite(path+".json", bytes.NewReader(q.data))
	case "load":
		b, e := os.ReadFile(path + ".json")
		if os.IsNotExist(e) {
			return nil, nil
		}
		return json.RawMessage(b), e
	case "secret":
		if q.Secret == "" {
			return nil, keyring.Delete(s.keyringService, account(q))
		}
		return nil, keyring.Set(s.keyringService, account(q), q.Secret)
	case "qr":
		return qrcode.Encode(q.URL, qrcode.Medium, 200)
	case "download":
		body, e := s.get(ctx, q.URL)
		if e != nil {
			return nil, e
		}
		defer body.Close()
		if e = atomicWrite(path+".media", body); e != nil {
			return nil, e
		}
		return id(q.Key), nil
	case "remove":
		return nil, os.Remove(path + ".media")
	case "storage":
		files, e := filepath.Glob(filepath.Join(s.dir, "*.media"))
		m := map[string]int64{}
		for _, p := range files {
			if st, err := os.Stat(p); err == nil && len(filepath.Base(p)) == 70 {
				m[filepath.Base(p)[:64]] = st.Size()
			}
		}
		return m, e
	case "channelSearch":
		return channelSearch(ctx, q.Text)
	case "search":
		country := "us"
		if strings.ContainsFunc(q.Text, func(r rune) bool { return unicode.Is(unicode.Han, r) }) {
			country = "cn"
		}
		return s.read(ctx, "https://itunes.apple.com/search?media=podcast&entity=podcast&limit=24&country="+country+"&term="+url.QueryEscape(q.Text))
	case "feed":
		return s.fetchFeed(ctx, q)
	case "openYouTube":
		if !youtubeID.MatchString(q.Key) {
			return nil, fmt.Errorf("无效的 YouTube 视频 ID")
		}
		return nil, system.OpenURL(ctx, "https://www.youtube.com/watch?v="+q.Key)
	case "youtube":
		return youtube(ctx, q.URL)
	case "captions":
		return s.read(ctx, q.URL)
	case "ai":
		return s.ai(ctx, q)
	case "asr":
		return s.asr(ctx, q)
	case "translate", "translateAI":
		// Short batches return directly, without a 350 ms job poll per request.
		ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
		defer cancel()
		if op == "translateAI" {
			return s.ai(ctx, q)
		}
		return s.translate(ctx, q.Text)
	}
	return nil, fmt.Errorf("unknown operation")
}
func (s *service) read(ctx context.Context, u string) (string, error) {
	body, e := s.get(ctx, u)
	if e != nil {
		return "", e
	}
	defer body.Close()
	b, e := io.ReadAll(io.LimitReader(body, 24<<20))
	return string(b), e
}

// Check only the current page of episodes. A saved detail may contain notes
// or an AI summary but no captions, so file existence alone isn't enough.
func (s *service) captionStatus(ctx context.Context, keys []string) (map[string]bool, error) {
	if len(keys) > 64 {
		return nil, fmt.Errorf("每次最多检查 64 集")
	}
	result := make(map[string]bool, len(keys))
	for _, key := range keys {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if _, ok := result[key]; ok {
			continue
		}
		data, err := os.ReadFile(filepath.Join(s.dir, id(key)+".json"))
		if os.IsNotExist(err) {
			result[key] = false
			continue
		}
		var detail struct{ Lines []struct{ Text string } }
		if err != nil || omnison.Unmarshal(data, &detail) != nil {
			continue
		}
		result[key] = false
		for _, line := range detail.Lines {
			if strings.TrimSpace(line.Text) != "" {
				result[key] = true
				break
			}
		}
	}
	return result, nil
}
