package main

import (
	"bytes"
	"context"
	_ "embed"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path"
	"strings"
	"time"

	"github.com/herlanai/omnison"
	"github.com/mmcdole/gofeed"
)

// Share exact public URLs with Discover. Never forward arbitrary subscription
// URLs, private feed tokens or conditional headers to the directory.
//
//go:embed web/src/lib/featured.json
var featuredJSON []byte

type featuredSource struct {
	RSS     string `json:"rss"`
	Legacy  string `json:"legacy"`
	AppleID string `json:"appleID"`
}

var featuredSources = func() map[string]featuredSource {
	var list []featuredSource
	if err := omnison.Unmarshal(featuredJSON, &list); err != nil {
		panic(err)
	}
	sources := make(map[string]featuredSource)
	for _, source := range list {
		sources[source.RSS] = source
		if source.Legacy != "" {
			sources[source.Legacy] = source
		}
	}
	return sources
}()

type Episode struct {
	Title, URL, Link, Image, Caption, Date, Duration string
	Description                                      string `json:",omitempty"`
	YouTube                                          bool
	Video                                            bool   `json:",omitempty"`
	AudioURL                                         string `json:",omitempty"`
	VideoURL                                         string `json:",omitempty"`
}
type Feed struct {
	Stream             *Episode `json:",omitempty"`
	Title, URL, Image  string
	Episodes           []Episode
	Description        string `json:",omitempty"`
	ETag, LastModified string `json:",omitempty"`
	Unchanged          bool   `json:",omitempty"`
}

func (s *service) feed(ctx context.Context, raw string) (Feed, error) {
	return s.fetchFeed(ctx, request{URL: raw})
}
func (s *service) fetchFeed(ctx context.Context, q request) (Feed, error) {
	var f Feed
	raw := strings.TrimSpace(q.URL)
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	if strings.HasPrefix(raw, "@") {
		raw = "https://www.youtube.com/" + raw
	}
	u, e := url.Parse(raw)
	if e != nil || u.Host == "" || (u.Scheme != "https" && u.Scheme != "http") {
		return f, fmt.Errorf("请输入 HTTP(S) 订阅地址")
	}
	host := strings.TrimPrefix(strings.ToLower(u.Hostname()), "www.")
	if host == "podcasts.apple.com" {
		return s.appleFeed(ctx, u)
	}
	if host == "feed.xyzfm.space" && xyzID.MatchString(strings.Trim(u.Path, "/")) {
		raw = xyzBase + "/podcast/" + strings.Trim(u.Path, "/")
	}
	if youtubeHost(u.Hostname()) && u.Path != "/feeds/videos.xml" {
		if id := s.channelID(ctx, u); id != "" {
			atom := "https://www.youtube.com/feeds/videos.xml?channel_id=" + id
			if f, err := s.readFeed(ctx, atom, q); err == nil {
				return f, nil
			}
		}
		return channel(ctx, raw)
	}
	source := featuredSources[raw]
	if source.Legacy == raw {
		raw = source.RSS
		q.ETag, q.LastModified = "", ""
	}
	primary := ctx
	if source.AppleID != "" {
		// Leave time for the directory if the publisher stops responding.
		var stop context.CancelFunc
		primary, stop = context.WithTimeout(ctx, 18*time.Second)
		defer stop()
	}
	f, err := s.readFeed(primary, raw, q)
	if err == nil {
		return f, nil
	}
	if source.AppleID != "" && ctx.Err() == nil {
		if backup, e := s.appleEpisodes(ctx, "us", source.AppleID, raw, false); e == nil {
			return backup, nil
		}
	}
	if ctx.Err() != nil {
		return Feed{}, ctx.Err()
	}
	if errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) {
		return Feed{}, fmt.Errorf("订阅源连接提前断开，请稍后重试或检查网络代理")
	}
	return Feed{}, err
}

func (s *service) readFeed(ctx context.Context, raw string, q request) (Feed, error) {
	var f Feed
	req, e := http.NewRequestWithContext(ctx, http.MethodGet, raw, nil)
	if e != nil {
		return f, e
	}
	u := req.URL
	req.Header.Set("User-Agent", "Mozilla/5.0 "+productName+"/1.0")
	if q.ETag != "" {
		req.Header.Set("If-None-Match", q.ETag)
	}
	if q.LastModified != "" {
		req.Header.Set("If-Modified-Since", q.LastModified)
	}
	res, e := s.client.Do(req)
	if e != nil {
		return f, e
	}
	defer res.Body.Close()
	if res.StatusCode == 304 && (q.ETag != "" || q.LastModified != "") {
		return Feed{URL: raw, Unchanged: true}, nil
	}
	if res.StatusCode/100 != 2 {
		return f, fmt.Errorf("HTTP %s", res.Status)
	}
	contentType := strings.ToLower(res.Header.Get("Content-Type"))
	if isVideo(res.Request.URL.Path, contentType) || strings.HasPrefix(contentType, "audio/") {
		title := path.Base(res.Request.URL.Path)
		if title == "/" || title == "." {
			title = u.Hostname()
		}
		ep := Episode{URL: raw, Link: raw, Title: title, Video: isVideo(res.Request.URL.Path, contentType)}
		return Feed{URL: raw, Title: u.Hostname(), Episodes: []Episode{ep}, Stream: &ep}, nil
	}
	final := res.Request.URL
	host := strings.ToLower(final.Hostname())
	reader := io.LimitReader(res.Body, 24<<20)
	if host == "xiaoyuzhoufm.com" || host == "www.xiaoyuzhoufm.com" {
		return s.xyzPage(ctx, final, reader)
	}
	var body bytes.Buffer
	// Publish the first few complete RSS entries while the archive continues downloading.
	if job, ok := ctx.Value(taskKey{}).(*task); ok && !youtubeHost(host) && (res.ContentLength < 0 || res.ContentLength > 128<<10) {
		if e := previewRSS(reader, &body, job, raw, final); e != nil {
			return f, e
		}
	}
	if _, e := body.ReadFrom(reader); e != nil {
		return f, e
	}
	f, e = parseFeed(raw, final, body.String())
	if e != nil && host == "feed.xyzfm.space" {
		return f, fmt.Errorf("此小宇宙 RSS 暂不可用，请粘贴节目分享链接或搜索节目名称")
	}
	f.ETag = res.Header.Get("ETag")
	f.LastModified = res.Header.Get("Last-Modified")
	return f, e
}

func previewRSS(r io.Reader, body *bytes.Buffer, job *task, raw string, base *url.URL) error {
	chunk := make([]byte, 16<<10)
	for body.Len() < 512<<10 {
		n, err := r.Read(chunk)
		body.Write(chunk[:n])
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
		if bytes.Count(body.Bytes(), []byte("</item>")) >= 5 {
			end := bytes.LastIndex(body.Bytes(), []byte("</item>")) + len("</item>")
			if f, err := parseFeed(raw, base, string(body.Bytes()[:end])+"</channel></rss>"); err == nil {
				job.preview.Store(&f)
			}
			break
		}
	}
	return nil
}

func parseFeed(raw string, base *url.URL, xml string) (Feed, error) {
	var f Feed
	ytFeed := youtubeHost(base.Hostname()) && base.Path == "/feeds/videos.xml"
	feed, e := gofeed.NewParser().ParseString(xml)
	if e != nil {
		return f, e
	}
	f.Title = feed.Title
	f.Description = plainDescription(feed.Description, 3000)
	f.URL = raw
	if feed.Image != nil {
		f.Image = feed.Image.URL
	}
	for _, item := range feed.Items {
		ep := Episode{Title: item.Title, Link: item.Link, Image: f.Image}
		description := item.Description
		if description == "" {
			description = item.Content
		}
		if description == "" && item.ITunesExt != nil {
			description = item.ITunesExt.Summary
		}
		if ytFeed {
			for _, g := range item.Extensions["media"]["group"] {
				if d := g.Children["description"]; len(d) > 0 {
					description = d[0].Value
				}
			}
		}
		limit := 4500
		if len(f.Episodes) >= 40 {
			limit = 500
		}
		ep.Description = plainDescription(description, limit)
		if item.Image != nil {
			ep.Image = item.Image.URL
		}
		if item.PublishedParsed != nil {
			ep.Date = item.PublishedParsed.Format("2006-01-02")
		}
		if item.ITunesExt != nil {
			ep.Duration = item.ITunesExt.Duration
		}
		if ytFeed {
			id := strings.TrimPrefix(item.GUID, "yt:video:")
			if !youtubeID.MatchString(id) {
				continue
			}
			ep.YouTube, ep.Video = true, true
			ep.URL = "https://www.youtube.com/watch?v=" + id
			ep.Link = ep.URL
			ep.Image = "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg"
			if f.Image == "" {
				f.Image = ep.Image
			}
		} else {
			choose := func(raw, typ string) {
				if raw == "" || strings.HasPrefix(typ, "image/") {
					return
				}
				link, err := base.Parse(raw)
				if err != nil || (link.Scheme != "https" && link.Scheme != "http") {
					return
				}
				if isVideo(link.Path, typ) {
					if !ep.Video {
						ep.URL, ep.Video = link.String(), true
					}
				} else {
					if ep.URL == "" {
						ep.URL = link.String()
					}
					if ep.AudioURL == "" && strings.HasPrefix(typ, "audio/") {
						ep.AudioURL = link.String()
					}
				}
			}
			for _, en := range item.Enclosures {
				choose(en.URL, en.Type)
			}
			for _, m := range item.Extensions["media"]["content"] {
				if m.Attrs["medium"] == "video" {
					choose(m.Attrs["url"], "video/*")
				} else if isVideo(m.Attrs["url"], m.Attrs["type"]) {
					choose(m.Attrs["url"], m.Attrs["type"])
				}
			}
		}
		if !ep.Video {
			ep.AudioURL = ""
		}
		for _, t := range item.Extensions["podcast"]["transcript"] {
			if t.Attrs["url"] != "" {
				ep.Caption = t.Attrs["url"]
				if strings.Contains(t.Attrs["type"], "vtt") {
					break
				}
			}
		}
		if ep.URL != "" {
			f.Episodes = append(f.Episodes, ep)
		}
	}
	if len(f.Episodes) == 0 {
		return f, fmt.Errorf("没有找到可播放的单集")
	}
	return f, nil
}

func isVideo(filename, typ string) bool {
	if strings.HasPrefix(strings.ToLower(typ), "video/") {
		return true
	}
	if strings.HasPrefix(strings.ToLower(typ), "audio/") {
		return false
	}
	switch strings.ToLower(path.Ext(filename)) {
	case ".mp4", ".m4v", ".webm", ".mov":
		return true
	}
	return false
}
