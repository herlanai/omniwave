package main

import (
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

var badName = regexp.MustCompile(`[[:cntrl:]/\\:*?"<>|]`)

// Export only user-facing formats. Never let page content choose the directory.
func exportFile(dir string, q request) (string, error) {
	data := []byte(q.Text)
	switch q.Key {
	case "srt", "vtt", "ass", "txt", "md", "opml", "json":
	case "png":
		var err error
		data, err = base64.StdEncoding.DecodeString(q.Text)
		if err != nil || !strings.HasPrefix(string(data[:min(8, len(data))]), "\x89PNG\r\n\x1a\n") {
			return "", errors.New("无效的海报")
		}
	default:
		return "", errors.New("不支持此导出格式")
	}
	if len(data) == 0 {
		return "", errors.New("没有可导出的内容")
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return "", err
	}
	name := []rune(strings.Trim(badName.ReplaceAllString(q.URL, "_"), " ."))
	if len(name) == 0 {
		name = []rune(productName)
	}
	name = name[:min(48, len(name))]
	for i := 0; i < 1000; i++ {
		suffix := ""
		if i > 0 {
			suffix = fmt.Sprintf(" (%d)", i)
		}
		path := filepath.Join(dir, string(name)+suffix+"."+q.Key)
		file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
		if os.IsExist(err) {
			continue
		}
		if err != nil {
			return "", err
		}
		_, err = file.Write(data)
		closeErr := file.Close()
		if err == nil {
			err = closeErr
		}
		if err != nil {
			os.Remove(path)
			return "", err
		}
		return filepath.Base(path), nil
	}
	return "", errors.New("同名文件过多")
}
