package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"
)

type toolInfo struct {
	Source string
	Node   bool
}

func youtubeTool() (string, toolInfo) {
	_, nodeErr := exec.LookPath("node")
	info := toolInfo{Node: nodeErr == nil}
	if exe, err := os.Executable(); err == nil {
		dir := filepath.Dir(exe)
		if filepath.Base(dir) == "MacOS" && filepath.Base(filepath.Dir(dir)) == "Contents" {
			if path, err := exec.LookPath(filepath.Join(filepath.Dir(dir), "Helpers", "yt-dlp")); err == nil {
				info.Source = "应用内置"
				return path, info
			}
		}
	}
	// go run uses a temporary executable. Resolve the build cache from the
	// source file, never from an arbitrary current working directory.
	if _, file, _, ok := runtime.Caller(0); ok && filepath.IsAbs(file) && runtime.GOOS == "darwin" {
		if path, err := exec.LookPath(filepath.Join(filepath.Dir(file), "dist", "tools", "yt-dlp")); err == nil {
			info.Source = "开发工具"
			return path, info
		}
	}
	if path, err := exec.LookPath("yt-dlp"); err == nil {
		info.Source = "系统安装"
		return path, info
	}
	if h, err := os.UserHomeDir(); err == nil {
		if path, err := exec.LookPath(filepath.Join(h, ".local", "bin", "yt-dlp")); err == nil {
			info.Source = "用户安装"
			return path, info
		}
	}
	return "", info
}
func youtubeHost(h string) bool {
	switch strings.ToLower(h) {
	case "youtube.com", "www.youtube.com", "music.youtube.com", "m.youtube.com", "youtu.be", "www.youtu.be":
		return true
	}
	return false
}
func youtubeError(ctx context.Context, err error) error {
	if ctx.Err() != nil {
		return errors.New("YouTube 请求超时，请检查网络或代理后重试")
	}
	var exit *exec.ExitError
	if errors.As(err, &exit) {
		msg := strings.ToLower(string(exit.Stderr))
		switch {
		case strings.Contains(msg, "private video"):
			return errors.New("这是私享视频，请选择公开的视频")
		case strings.Contains(msg, "sign in") || strings.Contains(msg, "login"):
			return errors.New("YouTube 要求登录验证，暂时无法读取该内容")
		case strings.Contains(msg, "unavailable") || strings.Contains(msg, "not available"):
			return errors.New("视频或播放格式不可用，请检查链接和地区限制")
		case strings.Contains(msg, "timed out") || strings.Contains(msg, "network") || strings.Contains(msg, "connection") || strings.Contains(msg, "resolve"):
			return errors.New("无法连接 YouTube，请检查网络或代理后重试")
		}
	}
	return errors.New("无法解析 YouTube 内容，请检查链接或在设置中查看解析器状态")
}

var youtubeID = regexp.MustCompile("^[a-zA-Z0-9_-]{11}$")

func probe(ctx context.Context, raw string, flat bool) (video, error) {
	var v video
	u, err := url.Parse(raw)
	if err != nil || !youtubeHost(u.Hostname()) || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil || u.Port() != "" {
		return v, fmt.Errorf("无效的 YouTube 链接")
	}
	return runExtractor(ctx, raw, flat)
}
func channelSearch(ctx context.Context, text string) ([]Feed, error) {
	text = strings.TrimSpace(text)
	if text == "" || len(text) > 300 {
		return nil, errors.New("请输入频道名称")
	}
	v, err := runExtractor(ctx, "ytsearch24:"+text, true)
	if err != nil {
		return nil, err
	}
	seen := map[string]bool{}
	channels := []Feed{}
	for _, item := range v.Entries {
		u, e := url.Parse(item.Channel_URL)
		if e != nil || u.Scheme != "https" || !youtubeHost(u.Hostname()) || item.Channel == "" || seen[item.Channel_URL] {
			continue
		}
		seen[item.Channel_URL] = true
		channels = append(channels, Feed{Title: item.Channel, URL: item.Channel_URL})
	}
	return channels, nil
}
func runExtractor(ctx context.Context, raw string, flat bool) (video, error) {
	var v video
	tool, info := youtubeTool()
	if tool == "" {
		return v, errors.New("缺少 YouTube 解析器，请打开包含 yt-dlp 的 OmniCast 安装包，或安装 yt-dlp 后重试")
	}
	ctx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	args := []string{"--ignore-config", "-J", "--no-warnings", "--socket-timeout", "15", "--retries", "2", "--extractor-retries", "2"}
	if info.Node {
		args = append(args, "--js-runtimes", "node")
	}
	if flat {
		args = append(args, "--flat-playlist", "--playlist-end", "60")
	} else {
		args = append(args, "--no-playlist", "-f", "b[ext=mp4][protocol=https]/ba[ext=m4a][protocol=https]/b[ext=mp4]/b")
	}
	b, err := exec.CommandContext(ctx, tool, append(args, "--", raw)...).Output()
	if err != nil {
		return v, youtubeError(ctx, err)
	}
	if json.Unmarshal(b, &v) != nil {
		return v, errors.New("YouTube 返回的数据不完整，请重试")
	}
	return v, nil
}

type video struct {
	ID, Title, Thumbnail, URL, Channel, Channel_URL string
	Entries                                         []video
	Subtitles, Automatic_Captions                   map[string][]struct{ Ext, URL string }
}

func channel(ctx context.Context, raw string) (Feed, error) {
	u, _ := url.Parse(raw)
	single := u.Query().Get("v") != "" || strings.HasSuffix(u.Hostname(), "youtu.be") || strings.HasPrefix(u.Path, "/shorts/") || strings.HasPrefix(u.Path, "/live/") || strings.HasPrefix(u.Path, "/embed/")
	if !single && strings.HasPrefix(u.Path, "/@") && !strings.Contains(strings.Trim(u.Path, "/"), "/") {
		u.Path = strings.TrimRight(u.Path, "/") + "/videos"
	}
	v, e := probe(ctx, u.String(), !single)
	f := Feed{URL: raw, Title: v.Title, Image: v.Thumbnail}
	if e != nil {
		return f, e
	}
	if len(v.Entries) == 0 {
		v.Entries = []video{v}
		if v.Channel != "" {
			f.Title = v.Channel
		}
	}
	for _, a := range v.Entries {
		if !youtubeID.MatchString(a.ID) {
			continue
		}
		link := "https://www.youtube.com/watch?v=" + a.ID
		img := a.Thumbnail
		if img == "" {
			img = "https://i.ytimg.com/vi/" + a.ID + "/hqdefault.jpg"
		}
		f.Episodes = append(f.Episodes, Episode{Title: a.Title, URL: link, Link: link, Image: img, YouTube: true})
	}
	if len(f.Episodes) == 0 {
		return Feed{}, errors.New("这个频道或播放列表中没有可播放的视频")
	}
	if single && v.URL != "" {
		stream := resolveVideo(v)
		f.Stream = &stream
	}
	if f.Image == "" {
		f.Image = f.Episodes[0].Image
	}
	return f, nil
}
func youtube(ctx context.Context, raw string) (Episode, error) {
	v, e := probe(ctx, raw, false)
	if e != nil {
		return Episode{}, e
	}
	if v.URL == "" {
		return Episode{}, errors.New("没有可用的媒体地址")
	}
	return resolveVideo(v), nil
}
func resolveVideo(v video) Episode {
	ep := Episode{URL: v.URL, Link: v.Channel_URL}
	for _, subs := range []map[string][]struct{ Ext, URL string }{v.Subtitles, v.Automatic_Captions} {
		langs := []string{"en", "en-US", "en-orig", "zh-Hans", "zh"}
		for l := range subs {
			langs = append(langs, l)
		}
		for _, lang := range langs {
			for _, t := range subs[lang] {
				if t.Ext == "vtt" {
					ep.Caption = t.URL
					return ep
				}
			}
		}
	}
	return ep
}
