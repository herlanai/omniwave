import { api } from "./api";
import { playbackWindow, cueEnd } from "./captions";
import { media, playhead, subscribeClock } from "./player";
import { app, db, message, publish, save, toast } from "./state";
import { liveCaptions } from "./live-captions";
import { youtubeSession } from "./youtube";
import type { Cue, Detail } from "./types";

const mixGain = 0.18;
let fullVolume: number | undefined;
export function setOriginalVolume(value: number) {
  if (fullVolume !== undefined) {
    fullVolume = value;
    media.volume = value * mixGain;
  } else media.volume = value;
}
export const playbackLanguages = [
  { value: "original", label: "原声" },
  { value: "zh", label: "中文配音" },
  { value: "mix", label: "中英混音" },
] as const;
export function playLanguage() {
  return db.dub ? (db.mix ? "mix" : "zh") : "original";
}
export function setDubbing(enabled: boolean, mix = false) {
  db.mix = mix;
  db.dub = enabled;
  app.dubStatus = "";
  save();
  publish();
}

export const voiceWindow = playbackWindow;
export const defaultVoiceRate = 1.2;

export function createVoiceAudio() {
  const voice = new Audio();
  voice.defaultPlaybackRate = defaultVoiceRate;
  voice.playbackRate = defaultVoiceRate;
  voice.preservesPitch = true;
  return voice;
}

export function voiceSpeed(seconds: number, slot: number, speed: number) {
  const fitRate = (seconds * speed) / Math.max(0.3, slot);
  return Math.min(2.5, Math.max(0.8, defaultVoiceRate * speed, fitRate));
}

type Clip = { controller: AbortController; url?: string };
export function startDubbing(detail: Detail) {
  const clips = new Map<string, Clip>();
  const engine = db.mlx ? "mlx" : "light";
  let speaker = db.voices?.[engine];
  const voice = createVoiceAudio();
  voice.preload = "auto";
  let closed = false,
    mixed = false,
    originalMuted = media.muted,
    slot = 0,
    spoken = "",
    lastTime = -1,
    activeURL = "";
  let unduck: (() => void) | undefined;
  const valid = () => !closed && db.dub && app.detail === detail;
  function status(text: string) {
    if (app.dubStatus === text) return;
    app.dubStatus = text;
    publish();
  }
  function restore() {
    unduck?.();
    unduck = undefined;
  }
  function stop() {
    voice.pause();
    restore();
    spoken = activeURL = "";
  }
  function fail(err: unknown) {
    if (!valid()) return;
    stop();
    setDubbing(false);
    toast("已恢复原声 · " + message(err));
  }
  const live = liveCaptions(detail, fail, tick);
  function prepare(lines: Cue[]) {
    const upcoming = new Set(
      lines.map((line) => line.zh?.trim()).filter((x): x is string => !!x),
    );
    let pending = 0;
    for (const [text, clip] of clips) {
      if (!upcoming.has(text)) {
        clip.controller.abort();
        if (clip.url) URL.revokeObjectURL(clip.url);
        clips.delete(text);
      } else if (!clip.url) pending++;
    }
    for (const text of upcoming) {
      if (pending >= 2) break;
      if (clips.has(text)) continue;
      const controller = new AbortController();
      const clip: Clip = { controller };
      clips.set(text, clip);
      pending++;
      api(
        "narrate",
        { text, model: engine === "mlx" ? "mlx" : undefined, voice: speaker },
        null,
        controller.signal,
      )
        .then((blob) => {
          if (!controller.signal.aborted && valid()) {
            clip.url = URL.createObjectURL(blob);
            tick();
          }
        })
        .catch((err) => {
          if (!controller.signal.aborted) fail(err);
        });
    }
  }
  function tick() {
    if (!valid() || app.playbackError) {
      stop();
      return;
    }
    if (speaker !== db.voices?.[engine]) {
      stop();
      prepare([]);
      speaker = db.voices?.[engine];
    }
    const yt = youtubeSession;
    const time = playhead() - (detail.delay || 0);
    const seek =
      lastTime >= 0 && (time < lastTime - 0.35 || time > lastTime + 1.2);
    const { index, next } = voiceWindow(detail.lines, time);
    const first = next[0]?.zh?.trim();
    const waitingForFirst =
      next.length > 0 && !(first && clips.get(first)?.url);
    const before = detail.lines;
    const loading = live.update(time, seek, next.length, waitingForFirst);
    if (detail.lines !== before) {
      stop();
      prepare([]);
      lastTime = time;
      return;
    }
    const { lines } = detail;
    if (loading) status(loading);
    else if (!lines.length && !app.loadingCaptions && !app.source)
      status("未获取音轨，可导入字幕");
    const text = lines[index]?.zh?.trim();
    const key = text ? index + "|" + text : "";
    if (
      (spoken && key !== spoken) ||
      time < lastTime - 0.35 ||
      time > lastTime + 1.2
    )
      stop();
    lastTime = time;
    // Submit the current voice before more translations compete for Metal.
    prepare(next);
    live.translate(next, seek);
    const clip = text && clips.get(text);
    if (!clip || !clip.url) {
      if (loading || (!lines.length && !app.loadingCaptions && !app.source))
        return;
      status(
        !lines.length
          ? app.loadingCaptions
            ? "正在获取字幕"
            : "正在本地识别语音"
          : index < 0
            ? "等待下一句"
            : text
              ? "正在合成中文"
              : "正在本地翻译",
      );
      return;
    }
    const url = clip.url;
    if (activeURL !== url) {
      status("正在合成中文");
      voice.src = activeURL = url;
      voice.load();
    }
    const playing = yt
      ? yt.playing && !yt.buffering
      : !media.paused && !media.seeking && media.readyState >= 3;
    if (!playing) {
      voice.pause();
      restore();
      status("中文配音已就绪");
      return;
    }
    if (voice.readyState < 2 || !Number.isFinite(voice.duration)) return;
    if (unduck && mixed !== !!db.mix) restore();
    if (!unduck && !yt) originalMuted = media.muted;
    voice.volume = yt
      ? yt.muted
        ? 0
        : yt.volume
      : originalMuted
        ? 0
        : (fullVolume ?? media.volume);
    if (!spoken) {
      const end = Math.min(
        cueEnd(lines, index),
        lines[index + 1]?.t ?? Infinity,
      );
      if (end - time < 0.18) return;
      spoken = key;
      voice.currentTime = 0;
      slot = end - time;
    }
    const speed = yt?.rate ?? media.playbackRate;
    const rate = voiceSpeed(voice.duration, slot, speed);
    if (voice.playbackRate !== rate) voice.playbackRate = rate;
    if (voice.paused && !voice.ended) {
      voice.play().catch((err) => {
        if (err.name !== "AbortError" && spoken === key) fail(err);
      });
    }
    if (voice.ended) {
      restore();
      status("等待下一句");
      return;
    }
    if (!unduck && !voice.paused) {
      mixed = !!db.mix;
      if (yt) {
        yt.setNarrating(true, mixed ? mixGain : 0);
        unduck = () => yt.setNarrating(false);
      } else if (mixed) {
        fullVolume = media.volume;
        media.volume = fullVolume * mixGain;
        unduck = () => {
          media.volume = fullVolume ?? media.volume;
          fullVolume = undefined;
        };
      } else {
        media.muted = true;
        unduck = () => {
          media.muted = originalMuted;
        };
      }
    }
    status("中文配音中");
  }
  voice.onerror = () => fail(Error("无法播放中文配音"));
  // WebKit throttles timers when the window is in the background.
  // Follow the actual transport and decoder events as well as polling.
  const unsubscribe = subscribeClock(tick);
  const track = media;
  const events = [
    "playing",
    "waiting",
    "pause",
    "seeking",
    "seeked",
    "ratechange",
  ];
  for (const event of events) track.addEventListener(event, tick);
  voice.oncanplay = tick;
  voice.onended = tick;
  const timer = window.setInterval(tick, 90);
  tick();
  return () => {
    closed = true;
    clearInterval(timer);
    unsubscribe();
    for (const event of events) track.removeEventListener(event, tick);
    voice.oncanplay = voice.onended = null;
    live.dispose();
    stop();
    voice.onerror = null;
    voice.removeAttribute("src");
    voice.load();
    prepare([]);
    app.dubStatus = "";
  };
}
