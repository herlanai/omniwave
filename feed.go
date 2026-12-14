package main

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/mmcdole/gofeed"
	"net/url"

	"regexp"
	"strings"
	"time"
)

type Episode struct {
	Title, URL, Link, Image, Caption, Date, Duration string
	YouTube                                          bool
}
type Feed struct {
	Stream            *Episode `json:",omitempty"`
	Title, URL, Image string
	Episodes          []Episode
}

func (s *service) feed(ctx context.Context, raw string) (Feed, error) {
	var f Feed
	ctx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	if strings.HasPrefix(raw, "@") {
		raw = "https://www.youtube.com/" + raw
	}
	u, e := url.Parse(raw)
	if e != nil || u.Host == "" || (u.Scheme != "https" && u.Scheme != "http") {
		return f, fmt.Errorf("请输入 HTTP(S) 订阅地址")
	}
	h := strings.TrimPrefix(u.Hostname(), "www.")
	if youtubeHost(u.Hostname()) {
		return channel(ctx, raw)
	}
	if h == "podcasts.apple.com" {
		match := regexp.MustCompile("/id([0-9]+)").FindStringSubmatch(u.Path)
		if match == nil {
			return f, fmt.Errorf("Apple Podcasts 链接缺少 ID")
		}
		body, e := s.read(ctx, "https://itunes.apple.com/lookup?id="+match[1])
		if e != nil {
			return f, e
		}
		var a struct{ Results []struct{ FeedURL string } }
		if json.Unmarshal([]byte(body), &a) != nil || len(a.Results) == 0 {
			return f, fmt.Errorf("未找到播客")
		}
		raw = a.Results[0].FeedURL
	}
	b, e := s.read(ctx, raw)
	if e != nil {
		return f, e
	}
	if h == "xiaoyuzhoufm.com" {
		return xiaoyuzhou(raw, b)
	}
	feed, e := gofeed.NewParser().ParseString(b)
	if e != nil {
		return f, e
	}
	f.Title = feed.Title
	f.URL = raw
	if feed.Image != nil {
		f.Image = feed.Image.URL
	}
	for _, item := range feed.Items {
		ep := Episode{Title: item.Title, Link: item.Link, Image: f.Image}
		if item.Image != nil {
			ep.Image = item.Image.URL
		}
		if item.PublishedParsed != nil {
			ep.Date = item.PublishedParsed.Format("2006-01-02")
		}
		if item.ITunesExt != nil {
			ep.Duration = item.ITunesExt.Duration
		}
		for _, en := range item.Enclosures {
			if !strings.HasPrefix(en.Type, "image/") {
				ep.URL = en.URL
				break
			}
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
func xiaoyuzhou(raw, b string) (Feed, error) {
	f := Feed{URL: raw}
	match := regexp.MustCompile(`(?s)<script[^>]*id="__NEXT_DATA__"[^>]*>(.*?)</script>`).FindStringSubmatch(b)
	if match != nil {
		type entry struct {
			Title, Eid string
			Enclosure  struct{ URL string }
			Image      struct{ PicUrl string }
			Podcast    struct{ Title string }
		}
		var data struct {
			Props struct {
				PageProps struct {
					Podcast  entry
					Episode  entry
					Episodes []entry
				}
			}
		}
		json.Unmarshal([]byte(match[1]), &data)
		p := data.Props.PageProps
		f.Title = p.Podcast.Title
		f.Image = p.Podcast.Image.PicUrl
		if p.Episode.Eid != "" {
			p.Episodes = []entry{p.Episode}
			f.Title = p.Episode.Podcast.Title
		}
		for _, v := range p.Episodes {
			if v.Enclosure.URL != "" {
				f.Episodes = append(f.Episodes, Episode{Title: v.Title, URL: v.Enclosure.URL, Link: "https://www.xiaoyuzhoufm.com/episode/" + v.Eid, Image: f.Image})
			}
		}
	}
	if len(f.Episodes) == 0 {
		return f, fmt.Errorf("无法读取小宇宙页面，请尝试搜索节目名称")
	}
	return f, nil
}
