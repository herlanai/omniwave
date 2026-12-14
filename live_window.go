package main

import (
	"context"
	"encoding/binary"
	"errors"
	"math"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"time"
)

const liveSeconds = 15
const pcmRate = 16000

func ffmpegPath() string {
	if exe, err := os.Executable(); err == nil && filepath.Base(filepath.Dir(exe)) == "MacOS" {
		if p, err := exec.LookPath(filepath.Join(filepath.Dir(filepath.Dir(exe)), "Helpers", "ffmpeg")); err == nil {
			return p
		}
	}
	if _, file, _, ok := runtime.Caller(0); ok && filepath.IsAbs(file) {
		if p, err := exec.LookPath(filepath.Join(filepath.Dir(file), "dist", "tools", "ffmpeg")); err == nil {
			return p
		}
	}
	return "ffmpeg"
}

// Seek at the demuxer, before decoding. Only the app's hashed offline copy
// can be opened as a file. No playlist or nested file protocols.
func audioSlice(ctx context.Context, source string, local bool, start float64) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, 18*time.Second)
	defer cancel()
	args := []string{"-nostdin", "-v", "error", "-format_whitelist", "mov,mp4,m4a,3gp,3g2,mj2,mp3,wav,aac,flac,ogg,matroska,webm,mpegts,aiff,caf,asf,ac3,flv"}
	if local {
		args = append(args, "-protocol_whitelist", "file")
	} else {
		u, err := url.Parse(source)
		if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Hostname() == "" || u.User != nil {
			return nil, errors.New("无效的音轨地址")
		}
		if p, _ := systemProxy(u); p != nil && p.Scheme == "http" {
			args = append(args, "-http_proxy", p.String())
		}
		args = append(args, "-protocol_whitelist", "http,https,tls,tcp,httpproxy", "-rw_timeout", "8000000", "-user_agent", "Mozilla/5.0 OmniWave/1.0")
	}
	args = append(args, "-ss", strconv.FormatFloat(start, 'f', 4, 64), "-i", source, "-t", strconv.Itoa(liveSeconds), "-map", "0:a:0", "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "pipe:1")
	pcm, err := exec.CommandContext(ctx, ffmpegPath(), args...).Output()
	if err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return nil, errors.New("无法读取当前音轨，可下载后播放或导入字幕")
	}
	return pcm, nil
}

// Prefer a quiet boundary within the last two seconds. The actual number
// of samples consumed determines the next seek, including on short tracks.
func waveWindow(pcm []byte) ([]byte, float64) {
	const rate = pcmRate * 2
	if len(pcm) >= liveSeconds*rate {
		for end := liveSeconds * rate; end >= 13*rate; end -= rate / 20 {
			var sum int
			for i := end - rate/10; i < end; i += 2 {
				v := int(int16(binary.LittleEndian.Uint16(pcm[i:])))
				sum += v * v
			}
			if sum < 1600*260*260 {
				pcm = pcm[:end-rate/20]
				break
			}
		}
	}
	wav := make([]byte, 44+len(pcm))
	copy(wav, "RIFF....WAVEfmt ")
	put := binary.LittleEndian.PutUint32
	put(wav[4:], uint32(len(wav)-8))
	put(wav[16:], 16)
	put(wav[20:], 1|1<<16)
	put(wav[24:], pcmRate)
	put(wav[28:], rate)
	put(wav[32:], 2|16<<16)
	copy(wav[36:], "data")
	put(wav[40:], uint32(len(pcm)))
	copy(wav[44:], pcm)
	return wav, float64(len(pcm)) / rate
}

type liveResult struct {
	Captions string  `json:"captions"`
	Seconds  float64 `json:"seconds"`
	Final    bool    `json:"final"`
}

func (s *service) liveWindow(ctx context.Context, q request) (liveResult, error) {
	var result liveResult
	if q.Key == "" || math.IsNaN(q.Start) || q.Start < 0 || q.Start > 7*24*3600 {
		return result, errors.New("无效的播放位置")
	}
	file := filepath.Join(s.dir, id(q.Key)+".media")
	var pcm []byte
	var err error
	if st, e := os.Stat(file); e == nil && st.Mode().IsRegular() {
		pcm, err = audioSlice(ctx, file, true, q.Start)
	} else {
		if q.AudioURL != "" && q.AudioURL != q.URL {
			pcm, err = audioSlice(ctx, q.AudioURL, false, q.Start)
		}
		if len(pcm) == 0 && ctx.Err() == nil {
			pcm, err = audioSlice(ctx, q.URL, false, q.Start)
		}
	}
	if ctx.Err() != nil {
		return result, ctx.Err()
	}
	if err != nil {
		return result, err
	}
	result.Final = len(pcm) < liveSeconds*pcmRate*2
	wav, seconds := waveWindow(pcm)
	result.Seconds = seconds
	if seconds < 0.15 {
		return result, nil
	}
	dir, err := os.MkdirTemp("", "omniwave-slice-")
	if err != nil {
		return result, err
	}
	defer os.RemoveAll(dir)
	name := filepath.Join(dir, "slice.wav")
	if err = os.WriteFile(name, wav, 0600); err != nil {
		return result, err
	}
	if q.Model == "mlx" {
		result.Captions, err = s.liveCall(ctx, "asr", name, "")
	} else {
		if !s.modelReady() {
			return result, errors.New("请先在设置中下载 Qwen3-ASR 模型")
		}
		result.Captions, err = s.recognizeWAV(ctx, name)
	}
	return result, err
}
