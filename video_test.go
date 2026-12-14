package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/herlanai/omnison"
)

func TestVideoSources(t *testing.T) {
	s := testService(t)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/feed" {
			w.Header().Set("Content-Type", "video/mp4")
			return
		}
		io.WriteString(w, `<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>Test</title>
  <item><title>Mixed</title><enclosure type="audio/mpeg" url="/audio.mp3"/><enclosure type="video/mp4" url="/video"/></item>
  <item><title>Video</title><media:content medium="video" url="media.webm"/></item>
  <item><title>Audio</title><enclosure type="audio/mp4" url="/audio.mp4"/></item></channel></rss>`)
	}))
	defer server.Close()
	f, err := s.feed(t.Context(), server.URL+"/feed")
	if err != nil || len(f.Episodes) != 3 {
		t.Fatal(f, err)
	}
	if f.Episodes[0].AudioURL != server.URL+"/audio.mp3" {
		t.Fatal("missing audio-only alternative")
	}
	for i, path := range []string{"/video", "/media.webm", "/audio.mp4"} {
		if ep := f.Episodes[i]; ep.URL != server.URL+path || ep.Video != (i < 2) {
			t.Error(ep)
		}
	}
	direct, err := s.feed(t.Context(), server.URL+"/video?key=example")
	if err != nil || direct.Stream == nil || !direct.Stream.Video || direct.Stream.URL != direct.URL || direct.Stream.Title != "video" {
		t.Fatal(direct, err)
	}
}

type atomTransport struct{}

func (atomTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	return &http.Response{Request: r, StatusCode: 200, Body: io.NopCloser(strings.NewReader(`<feed xmlns="http://www.w3.org/2005/Atom">
 <title>AI Engineer</title><entry><id>yt:video:abcdefghijk</id><title>Talk</title><published>2026-05-01T00:00:00Z</published></entry>
 <entry><id>yt:video:bad</id></entry></feed>`))}, nil
}

func TestYouTubeAtom(t *testing.T) {
	s := testService(t)
	s.client.Transport = atomTransport{}
	f, err := s.feed(t.Context(), "https://www.youtube.com/feeds/videos.xml?channel_id=example")
	if err != nil || len(f.Episodes) != 1 {
		t.Fatal(f, err)
	}
	ep := f.Episodes[0]
	if !ep.Video || !ep.YouTube || ep.URL != "https://www.youtube.com/watch?v=abcdefghijk" || ep.Date != "2026-05-01" {
		t.Fatal(ep)
	}
}

func TestSeparateVideoTracks(t *testing.T) {
	var v video
	if err := omnison.Unmarshal([]byte(`{"requested_formats":[{"url":"https://example.com/video","acodec":"none","vcodec":"avc1"},{"url":"https://example.com/audio","vcodec":"none","acodec":"mp4a"}]}`), &v); err != nil {
		t.Fatal(err)
	}
	ep := resolveVideo(v)
	if ep.URL != "https://example.com/audio" || ep.VideoURL != "https://example.com/video" || !ep.Video {
		t.Fatal(ep)
	}
}

func TestPlaylistJSON(t *testing.T) {
	var v video
	err := omnison.Unmarshal([]byte(`{"entries":[{"id":"abcdefghijk","title":"访谈","channel_url":"https://www.youtube.com/@show","upload_date":"20261214","duration":123.2,"thumbnail":null,"unknown":[1,{"a":false}]}]}`), &v)
	if err != nil || len(v.Entries) != 1 {
		t.Fatal(v, err)
	}
	item := v.Entries[0]
	ep := item.metadata()
	if item.ID != "abcdefghijk" || item.Channel_URL != "https://www.youtube.com/@show" || ep.Title != "访谈" || ep.Date != "2026-12-14" || ep.Duration != "2:03" {
		t.Fatal(item, ep)
	}
}
