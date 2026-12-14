package main

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type podcastTransport func(*http.Request) (*http.Response, error)

func (fn podcastTransport) RoundTrip(r *http.Request) (*http.Response, error) { return fn(r) }
func pageResponse(r *http.Request, body string) *http.Response {
	return &http.Response{Request: r, StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}
}
func TestXYZPublicEpisodes(t *testing.T) {
	s := testService(t)
	const pid = "6a9956fafbb9512fc83ddbb5"
	const show = xyzBase + "/podcast/" + pid
	s.client.Transport = podcastTransport(func(r *http.Request) (*http.Response, error) {
		var data string
		switch r.URL.String() {
		case show:
			data = `{"podcast":{"pid":"` + pid + `","title":"Next","description":"<p>Intro</p>","image":{"picUrl":"show.png"},"episodes":[
    {"eid":"a","title":"New","payType":"FREE","duration":3723,"pubDate":"2026-12-13T16:38:04Z","video":{"cover":{"middlePicUrl":"cover.jpg"}},"media":{"source":{"url":"https://example.com/a.mp3","mode":"PUBLIC"}},"shownotes":"<p>00:10 Start</p><script>ignore<\/script><p>12:34 Q&amp;A</p>"},
    {"eid":"x","isPrivateMedia":true,"enclosure":{"url":"https://example.com/private.mp3"}},
    {"eid":"y","payType":"PAY","enclosure":{"url":"https://example.com/paid.mp3"}}
   ]}}`
		case xyzBase + "/episode/b":
			data = `{"episode":{"eid":"b","pid":"` + pid + `","title":"Earlier","podcast":{"title":"Next"},"enclosure":{"url":"https://example.com/b.m4a"}}}`
		default:
			return nil, fmt.Errorf("unexpected request %s", r.URL)
		}
		return pageResponse(r, `<script type="application/json" id='__NEXT_DATA__'>{"props":{"pageProps":`+data+`}}</script>`), nil
	})
	f, err := s.feed(t.Context(), "https://feed.xyzfm.space/"+pid)
	if err != nil || f.URL != show || f.Description != "Intro" || len(f.Episodes) != 1 {
		t.Fatal(f, err)
	}
	e := f.Episodes[0]
	if e.Date != "2026-12-14" || e.Duration != "1:02:03" || e.Description != "00:10 Start\n12:34 Q&A" || e.Video || e.Image != "cover.jpg" {
		t.Fatal(e)
	}
	f, err = s.feed(t.Context(), xyzBase+"/episode/b")
	if err != nil || f.URL != show || len(f.Episodes) != 2 || f.Episodes[0].Title != "Earlier" {
		t.Fatal(f, err)
	}
}

func TestChannelAtomWithoutExtractor(t *testing.T) {
	s := testService(t)
	const id = "UCSI7h9hydQ40K5MJHnCrQvw"
	const feed = "https://www.youtube.com/feeds/videos.xml?channel_id=" + id
	s.client.Transport = podcastTransport(func(r *http.Request) (*http.Response, error) {
		if r.URL.Path == "/@test" {
			return pageResponse(r, `<link rel="alternate" href="`+feed+`"/>`), nil
		}
		if r.URL.String() != feed {
			return nil, fmt.Errorf("unexpected request %s", r.URL)
		}
		return pageResponse(r, `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/"><title>Test</title><entry><id>yt:video:abcdefghijk</id><title>A</title><media:group><media:description>00:01 Welcome</media:description></media:group></entry></feed>`), nil
	})
	for _, raw := range []string{"@test", "https://www.youtube.com/channel/" + id + "/videos"} {
		f, err := s.feed(t.Context(), raw)
		if err != nil || f.URL != feed || len(f.Episodes) != 1 || f.Episodes[0].Description != "00:01 Welcome" || !f.Episodes[0].Video {
			t.Fatal(raw, f, err)
		}
	}
}

func TestRSSPreviewAndConditionalRefresh(t *testing.T) {
	s := testService(t)
	resume := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("If-None-Match") == `"rev1"` && r.Header.Get("If-Modified-Since") != "" {
			w.WriteHeader(304)
			return
		}
		w.Header().Set("ETag", `"rev1"`)
		w.Header().Set("Last-Modified", time.Now().UTC().Format(http.TimeFormat))
		io.WriteString(w, `<rss version="2.0"><channel><title>Test</title>`)
		for i := 0; i < 7; i++ {
			fmt.Fprintf(w, `<item><title>%d</title><enclosure type="audio/mpeg" url="/%d.mp3"/></item>`, i, i)
			if i == 4 {
				w.(http.Flusher).Flush()
				select {
				case <-resume:
				case <-r.Context().Done():
					return
				}
			}
		}
		io.WriteString(w, "</channel></rss>")
	}))
	defer server.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 4*time.Second)
	defer cancel()
	job := &task{}
	done := make(chan outcome, 1)
	go func() {
		f, err := s.feed(context.WithValue(ctx, taskKey{}, job), server.URL)
		done <- outcome{f, err}
	}()
	for job.preview.Load() == nil {
		select {
		case <-ctx.Done():
			t.Fatal("no preview before archive finished")
		case <-time.After(time.Millisecond):
		}
	}
	if len(job.preview.Load().Episodes) != 5 {
		t.Fatal("preview size")
	}
	close(resume)
	result := <-done
	f := result.result.(Feed)
	if result.err != nil || len(f.Episodes) != 7 {
		t.Fatal(f, result.err)
	}
	next, err := s.fetchFeed(ctx, request{URL: f.URL, ETag: f.ETag, LastModified: f.LastModified})
	if err != nil || !next.Unchanged {
		t.Fatal(next, err)
	}
}
