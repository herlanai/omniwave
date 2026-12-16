package main

import (
	"context"
	"fmt"
	"io"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/herlanai/omnison"
	"golang.org/x/net/html"
)

func plainDescription(raw string, limit int) string {
	if strings.Contains(raw, "<") {
		z := html.NewTokenizer(strings.NewReader(raw))
		var out strings.Builder
		skip := false
		for z.Next() != html.ErrorToken {
			t := z.Token()
			switch t.Type {
			case html.TextToken:
				if !skip {
					out.WriteString(t.Data)
				}
			case html.StartTagToken, html.SelfClosingTagToken, html.EndTagToken:
				switch t.Data {
				case "script", "style":
					skip = t.Type == html.StartTagToken
				case "p", "br", "li", "div", "h2", "h3":
					if out.Len() > 0 && !strings.HasSuffix(out.String(), "\n") {
						out.WriteByte('\n')
					}
				}
			}
		}
		raw = out.String()
	}
	raw = strings.TrimSpace(raw)
	if len(raw) > limit {
		runes := []rune(raw)
		if len(runes) > limit {
			return string(runes[:limit]) + "…"
		}
	}
	return raw
}

const xyzBase = "https://www.xiaoyuzhoufm.com"

var xyzID = regexp.MustCompile("^[a-f0-9]{24}$")

type xyzImage struct{ MiddlePicURL, PicURL string }

func (img xyzImage) url() string {
	if img.MiddlePicURL != "" {
		return img.MiddlePicURL
	}
	return img.PicURL
}

type xyzShow struct {
	PID, Title, Description string
	Image                   xyzImage
	Episodes                []xyzEpisode
}
type xyzEpisode struct {
	EID, PID, Title, Description, Shownotes, PubDate, PayType string
	IsPrivateMedia                                            bool
	Duration                                                  float64
	Image                                                     xyzImage
	Video                                                     struct{ Cover xyzImage }
	Enclosure                                                 struct{ URL string }
	Media                                                     struct{ Source struct{ URL, Mode string } }
	Podcast                                                   struct {
		PID, Title, Description string
		Image                   xyzImage
	}
}

func durationLabel(seconds float64) string {
	n := int(seconds)
	if n <= 0 {
		return ""
	}
	if n >= 3600 {
		return fmt.Sprintf("%d:%02d:%02d", n/3600, n/60%60, n%60)
	}
	return fmt.Sprintf("%d:%02d", n/60, n%60)
}

func parseXYZ(r io.Reader, raw string) (Feed, error) {
	var data struct {
		Props struct {
			PageProps struct {
				Podcast  xyzShow
				Episodes []xyzEpisode
				Episode  xyzEpisode
			}
		}
	}
	z := html.NewTokenizer(r)
	for typ := z.Next(); typ != html.ErrorToken; typ = z.Next() {
		if typ != html.StartTagToken {
			continue
		}
		tok := z.Token()
		if tok.Type != html.StartTagToken || tok.Data != "script" {
			continue
		}
		for _, a := range tok.Attr {
			if a.Key == "id" && a.Val == "__NEXT_DATA__" && z.Next() == html.TextToken {
				if err := omnison.Unmarshal(z.Text(), &data); err != nil {
					return Feed{}, fmt.Errorf("小宇宙节目信息不完整")
				}
				break
			}
		}
		if data.Props.PageProps.Podcast.Title != "" || data.Props.PageProps.Episode.EID != "" {
			break
		}
	}
	p := data.Props.PageProps
	show, episodes := p.Podcast, p.Podcast.Episodes
	if len(episodes) == 0 {
		episodes = p.Episodes
	}
	if p.Episode.EID != "" {
		parent := p.Episode.Podcast
		show = xyzShow{PID: parent.PID, Title: parent.Title, Description: parent.Description, Image: parent.Image}
		if show.PID == "" {
			show.PID = p.Episode.PID
		}
		episodes = []xyzEpisode{p.Episode}
	}
	f := Feed{Title: show.Title, URL: raw, Image: show.Image.url(), Description: plainDescription(show.Description, 3000)}
	if xyzID.MatchString(show.PID) {
		f.URL = xyzBase + "/podcast/" + show.PID
	}
	for _, v := range episodes {
		if v.IsPrivateMedia || (v.PayType != "" && v.PayType != "FREE") {
			continue
		}
		media := v.Enclosure.URL
		if media == "" && (v.Media.Source.Mode == "" || v.Media.Source.Mode == "PUBLIC") {
			media = v.Media.Source.URL
		}
		u, err := url.Parse(media)
		if err != nil || u.Host == "" || (u.Scheme != "https" && u.Scheme != "http") {
			continue
		}
		image := v.Video.Cover.url()
		if image == "" {
			image = v.Image.url()
		}
		if image == "" {
			image = f.Image
		}
		desc := v.Description
		if desc == "" {
			desc = v.Shownotes
		}
		e := Episode{Title: v.Title, URL: media, Link: xyzBase + "/episode/" + v.EID, Duration: durationLabel(v.Duration), Image: image, Description: plainDescription(desc, 6000), Video: isVideo(u.Path, "")}
		if t, err := time.Parse(time.RFC3339, v.PubDate); err == nil {
			e.Date = t.In(time.FixedZone("CST", 8*3600)).Format(time.DateOnly)
		}
		f.Episodes = append(f.Episodes, e)
	}
	if len(f.Episodes) == 0 {
		return f, fmt.Errorf("未找到公开可播放的单集，请检查小宇宙分享链接")
	}
	return f, nil
}

func (s *service) xyzPage(ctx context.Context, u *url.URL, r io.Reader) (Feed, error) {
	f, err := parseXYZ(r, u.String())
	if err != nil || !strings.HasPrefix(u.Path, "/episode/") || !strings.HasPrefix(f.URL, xyzBase+"/podcast/") {
		return f, err
	}
	// A shared episode may be older than the public list. Keep it first, but subscribe to the show.
	sub, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if body, err := s.get(sub, f.URL); err == nil {
		defer body.Close()
		if show, err := parseXYZ(io.LimitReader(body, 24<<20), f.URL); err == nil && show.URL == f.URL {
			f.Description = show.Description
			for _, e := range show.Episodes {
				if e.Link != f.Episodes[0].Link {
					f.Episodes = append(f.Episodes, e)
				}
			}
		}
	}
	return f, nil
}

var appleID = regexp.MustCompile("/id([0-9]+)")
var xyzMedia = regexp.MustCompile("(?:media[.]xyzcdn[.]net|dts-api[.]xiaoyuzhoufm[.]com/track)/([a-f0-9]{24})/")

func (s *service) appleFeed(ctx context.Context, u *url.URL) (Feed, error) {
	m := appleID.FindStringSubmatch(u.Path)
	if m == nil {
		return Feed{}, fmt.Errorf("Apple Podcasts 链接缺少 ID")
	}
	country, _, _ := strings.Cut(strings.TrimPrefix(u.Path, "/"), "/")
	if len(country) != 2 {
		country = "us"
	}
	return s.appleEpisodes(ctx, country, m[1], u.String(), true)
}

func (s *service) appleEpisodes(ctx context.Context, country, id, raw string, tryRSS bool) (Feed, error) {
	body, err := s.read(ctx, "https://itunes.apple.com/lookup?country="+url.QueryEscape(country)+"&entity=podcastEpisode&limit=50&id="+id)
	if err != nil {
		return Feed{}, err
	}
	var a struct {
		Results []struct {
			FeedURL, EpisodeURL, CollectionName, TrackName, Description, ArtworkURL600, ReleaseDate, TrackViewURL string
			TrackTimeMillis                                                                                       int
		}
	}
	if omnison.Unmarshal([]byte(body), &a) != nil || len(a.Results) == 0 {
		return Feed{}, fmt.Errorf("未找到播客")
	}
	show := a.Results[0]
	src, err := url.Parse(show.FeedURL)
	if tryRSS && err == nil && src.Hostname() == "feed.xyzfm.space" {
		for _, ep := range a.Results[1:] {
			if id := xyzMedia.FindStringSubmatch(ep.EpisodeURL); id != nil {
				if f, e := s.readFeed(ctx, xyzBase+"/podcast/"+id[1], request{}); e == nil {
					return f, nil
				}
				break
			}
		}
	} else if tryRSS && err == nil && src.Host != "" && (src.Scheme == "https" || src.Scheme == "http") {
		if f, e := s.readFeed(ctx, show.FeedURL, request{}); e == nil {
			return f, nil
		}
	}
	f := Feed{Title: show.CollectionName, URL: raw, Image: show.ArtworkURL600}
	for _, ep := range a.Results[1:] {
		if !strings.HasPrefix(ep.EpisodeURL, "https://") {
			continue
		}
		date, _, _ := strings.Cut(ep.ReleaseDate, "T")
		f.Episodes = append(f.Episodes, Episode{Title: ep.TrackName, URL: ep.EpisodeURL, Image: ep.ArtworkURL600, Date: date, Link: ep.TrackViewURL, Duration: durationLabel(float64(ep.TrackTimeMillis) / 1000), Description: plainDescription(ep.Description, 4500)})
	}
	if len(f.Episodes) == 0 {
		return f, fmt.Errorf("未找到公开可播放的单集")
	}
	return f, nil
}
