package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"net/http"
	"net/http/httptest"
	"os/exec"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestLiveWindowBoundary(t *testing.T) {
	pcm := bytes.Repeat([]byte{0, 32}, pcmRate*liveSeconds)
	clear(pcm[14*pcmRate*2 : 14*pcmRate*2+pcmRate/2])
	wav, seconds := waveWindow(pcm)
	if seconds < 14 || seconds > 14.25 || int(seconds*pcmRate*2) != len(wav)-44 || int(binary.LittleEndian.Uint32(wav[40:])) != len(wav)-44 {
		t.Fatalf("bad window %v %v", seconds, len(wav))
	}
}
func TestLiveWindowRejectsLocalURL(t *testing.T) {
	s := testService(t)
	for _, u := range []string{"file:///etc/hosts", "/etc/hosts", "concat:foo|bar", "http://"} {
		if _, err := s.liveWindow(t.Context(), request{URL: u, Key: "episode"}); err == nil {
			t.Errorf("accepted %q", u)
		}
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := s.liveWindow(ctx, request{Key: "test", URL: "http://example.invalid"}); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}
func TestLiveRemoteSeek(t *testing.T) {
	if _, err := exec.LookPath(ffmpegPath()); err != nil {
		t.Skip("run scripts/prepare-ffmpeg.sh for media test")
	}
	// A three-minute file, with a tone only in the requested interval.
	pcm := make([]byte, 180*pcmRate*2)
	for i := 120 * pcmRate * 2; i < 135*pcmRate*2; i += 2 {
		pcm[i+1] = 32
	}
	wav, _ := waveWindow(pcm[:2])
	wav = append(wav[:44], pcm...)
	binary.LittleEndian.PutUint32(wav[4:], uint32(len(wav)-8))
	binary.LittleEndian.PutUint32(wav[40:], uint32(len(pcm)))
	var sought atomic.Bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if b := r.Header.Get("Range"); strings.HasPrefix(b, "bytes=") && b != "bytes=0-" {
			sought.Store(true)
		}
		http.ServeContent(w, r, "sample.wav", time.Time{}, bytes.NewReader(wav))
	}))
	defer server.Close()
	data, err := audioSlice(t.Context(), server.URL, false, 120)
	if err != nil || !sought.Load() || !bytes.Equal(data, pcm[120*pcmRate*2:135*pcmRate*2]) {
		t.Fatalf("seek=%v size=%d err=%v", sought.Load(), len(data), err)
	}
}
