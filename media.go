package main

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

// Use a content-based identity so importing the same file restores its notes and playback position.
func (s *service) importMedia(w http.ResponseWriter, r *http.Request) {
	name := filepath.Base(r.URL.Query().Get("name"))
	switch strings.ToLower(filepath.Ext(name)) {
	case ".mp3", ".mp4", ".m4a", ".m4v", ".ogg", ".opus", ".wav", ".flac", ".webm", ".mov", ".aac":
	default:
		http.Error(w, "不支持这个媒体格式", 400)
		return
	}
	f, err := os.CreateTemp(s.dir, "part-")
	if err != nil {
		http.Error(w, "无法创建媒体文件", 500)
		return
	}
	defer os.Remove(f.Name())
	h := sha256.New()
	size, err := io.Copy(io.MultiWriter(f, h), http.MaxBytesReader(w, r.Body, 8<<30))
	closed := f.Close()
	if err != nil || closed != nil || size == 0 {
		http.Error(w, "文件为空、超过 8 GiB 或复制失败", 400)
		return
	}
	key := fmt.Sprintf("local:%x", h.Sum(nil))
	if err = os.Rename(f.Name(), filepath.Join(s.dir, id(key)+".media")); err != nil {
		http.Error(w, "媒体保存失败", 500)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{"key": key, "id": id(key)})
}
