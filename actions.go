package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"github.com/skip2/go-qrcode"
	"github.com/zalando/go-keyring"
	"io"
	"net/url"
	"os"
	"path/filepath"
)

func (s *service) run(ctx context.Context, op string, q request) (any, error) {
	path := filepath.Join(s.dir, id(q.Key))
	switch op {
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
	case "save":
		return nil, atomicWrite(path+".json", bytes.NewReader(q.Data))
	case "load":
		b, e := os.ReadFile(path + ".json")
		if os.IsNotExist(e) {
			return nil, nil
		}
		return json.RawMessage(b), e
	case "secret":
		if q.Secret == "" {
			return nil, keyring.Delete("OmniCast", account(q))
		}
		return nil, keyring.Set("OmniCast", account(q), q.Secret)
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
		return s.read(ctx, "https://itunes.apple.com/search?media=podcast&limit=24&term="+url.QueryEscape(q.Text))
	case "feed":
		return s.feed(ctx, q.URL)
	case "youtube":
		return youtube(ctx, q.URL)
	case "captions":
		return s.read(ctx, q.URL)
	case "ai":
		return s.ai(ctx, q)
	case "asr":
		return s.asr(ctx, q)
	case "translate":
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
