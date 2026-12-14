import { app, db, positions, publish, save } from "./state";
// Keep remote code inside the cross-origin player, away from OmniWave's local API.
const youtubeOrigin = "https://www.youtube.com";
const defaultRates = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
interface Session {
  time: number;
  duration: number;
  readonly ready: boolean;
  readonly playing: boolean;
  rates: number[];
  playDirectVideo?: () => void;
  rate: number;
  volume: number;
  muted: boolean;
  setRate: (rate: number) => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  setNarrating: (active: boolean, gain?: number) => void;
  buffering: boolean;
  seek: (seconds: number, resume?: boolean) => void;
  play: () => void;
  pause: () => void;
  dispose: () => void;
}
export let youtubeSession: Session | null = null;
export function createFrame(host: HTMLElement) {
  const frame = document.createElement("iframe");
  frame.id = "youtubeFrame";
  frame.hidden = true;
  frame.title = "YouTube";
  frame.allow = "autoplay; encrypted-media; picture-in-picture";
  frame.referrerPolicy = "origin";
  frame.allowFullscreen = true;
  host.replaceChildren(frame);
  return frame;
}

export function youtubeVideoID(url: string) {
  try {
    const u = new URL(url);
    if (
      !/^https?:$/.test(u.protocol) ||
      u.username ||
      u.password ||
      u.port ||
      !/^(?:(?:www|m|music)\.)?(youtube\.com|youtu\.be)$/.test(u.hostname)
    )
      return;
    const id = u.hostname.endsWith("youtu.be")
      ? u.pathname.split("/")[1]
      : u.searchParams.get("v") ||
        u.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1];
    if (/^[a-zA-Z0-9_-]{11}$/.test(id || "")) return id;
  } catch {}
}

export function closeYouTube() {
  if (!youtubeSession) return;
  youtubeSession.dispose();
  youtubeSession = null;
  // Removing src alone can leave a playing frame alive if the host rejects about:blank.
  const frame = document.querySelector<HTMLIFrameElement>("#youtubeFrame")!;
  createFrame(frame.parentElement!);
  document.getElementById("dock")!.hidden = true;
  publish();
}
export function embedYouTube(
  id: string,
  fallback: (reason: string) => void,
  onProgress: () => void,
  onEnded: () => void,
) {
  const frame = document.querySelector<HTMLIFrameElement>("#youtubeFrame")!;
  const media = document.querySelector<HTMLVideoElement>("#media")!;
  const picture = document.querySelector<HTMLVideoElement>("#picture")!;
  const current = app.current!;
  const key = current.URL;
  const start = positions[key] || 0;
  const src = new URL("/embed/" + id, youtubeOrigin);
  src.searchParams.set("autoplay", "1");
  src.searchParams.set("playsinline", "1");
  // Keep the entire video visible. OmniWave's footer supplies the controls.
  src.searchParams.set("controls", "0");
  src.searchParams.set("fs", "0");
  src.searchParams.set("iv_load_policy", "3");
  src.searchParams.set("rel", "0");
  src.searchParams.set(
    "hl",
    ["zh-CN", "zh-TW", "en", "ja"][db.lang || 0] || "zh-CN",
  );
  src.searchParams.set("start", String(Math.floor(start)));
  src.searchParams.set("enablejsapi", "1");
  src.searchParams.set("origin", location.origin);
  src.searchParams.set("widget_referrer", "https://ai.herlan.omniwave/");
  const send = (event: string, func?: string, args?: unknown[]) =>
    frame.contentWindow?.postMessage(
      JSON.stringify({ event, func, args, id: 1, channel: "widget" }),
      youtubeOrigin,
    );
  const command = (name: string, ...args: unknown[]) =>
    send("command", name, args);
  let saved = start;
  let ready = false;
  let playing = false;
  let narrating = false,
    gain = 1;
  function persist() {
    if (session.time === saved) return;
    positions[key] = saved = session.time;
    save("progress", positions);
  }
  function updatePlaying(state: number) {
    session.buffering = state === 3;
    // Buffering (3) can occur while playing or during a paused seek.
    if (state === 3 || playing === (state === 1)) return;
    playing = state === 1;
    publish();
  }
  function updateControls(info: {
    availablePlaybackRates?: unknown;
    playbackRate?: number;
    volume?: number;
    muted?: boolean;
  }) {
    let changed = false;
    if (Array.isArray(info.availablePlaybackRates)) {
      const rates = info.availablePlaybackRates.filter(
        (r) => Number.isFinite(r) && r > 0,
      );
      if (rates.includes(1) && rates.join() !== session.rates.join()) {
        const restore =
          ready &&
          db.rate === 1.2 &&
          !session.rates.includes(1.2) &&
          rates.includes(1.2);
        session.rates = rates;
        if (restore) session.setRate(1.2);
        changed = true;
      }
    }
    const { playbackRate, volume, muted } = info;
    if (
      typeof playbackRate === "number" &&
      session.rates.includes(playbackRate) &&
      session.rate !== playbackRate
    ) {
      session.rate = playbackRate;
      changed = true;
    }
    if (
      typeof volume === "number" &&
      volume >= 0 &&
      volume <= 100 &&
      session.volume !== volume / 100
    ) {
      session.volume = volume / 100;
      changed = true;
    }
    if (typeof muted === "boolean" && muted !== session.muted) {
      session.muted = muted;
      changed = true;
    }
    if (changed) publish();
  }
  function receive(event: MessageEvent) {
    if (event.source !== frame.contentWindow || event.origin !== youtubeOrigin)
      return;
    let data;
    try {
      data = JSON.parse(event.data);
    } catch {
      return;
    }
    if (!data || youtubeSession !== session) return;
    const info = data.info;
    if (data.event === "onError") {
      fallback("YouTube 播放器错误 " + Number(info));
      return;
    }
    if (data.event === "onReady" && !ready) {
      ready = true;
      publish();
      clearInterval(handshake);
      clearTimeout(timeout);
      command("addEventListener", "onError");
      command("addEventListener", "onStateChange");
      command("addEventListener", "onPlaybackRateChange");
      if (
        db.rate &&
        db.rate !== 1 &&
        (db.rate !== 1.2 || session.rates.includes(1.2))
      )
        session.setRate(db.rate);
      if (media.volume !== 1)
        command("setVolume", Math.round(media.volume * 100));
      return;
    }
    if (data.event === "onPlaybackRateChange") {
      updateControls({ playbackRate: info });
      return;
    }
    if (data.event === "onStateChange") {
      updatePlaying(info);
      if (info === 2) persist();
      if (info === 0) {
        session.time = 0;
        persist();
        onProgress();
        onEnded();
      }
      return;
    }
    if (!info || !["initialDelivery", "infoDelivery"].includes(data.event))
      return;
    const video = info.videoData;
    if (video?.video_id && video.video_id !== id) return;
    // Ignore the volume we temporarily sent to silence the original track.
    // A listener can still adjust narration volume from the footer.
    updateControls(
      narrating && info.volume !== undefined
        ? { ...info, volume: undefined }
        : info,
    );
    if (current.Title === "YouTube · " + id && video?.title) {
      current.Title = video.title;
      current.show = video.author || "YouTube";
      save();

      publish();
    }
    if (Number.isFinite(info.duration) && info.duration > 0)
      session.duration = info.duration;
    if (typeof info.playerState === "number") updatePlaying(info.playerState);
    // A paused player also reports timeline changes made with its own controls.
    if (
      Number.isFinite(info.currentTime) &&
      info.currentTime >= 0 &&
      (playing ||
        info.playerState === 2 ||
        (ready && info.playerState === undefined))
    ) {
      session.time = info.currentTime;
      if (!playing || Math.abs(session.time - saved) >= 10) persist();
    }
    onProgress();
  }
  const handshake = setInterval(() => send("listening"), 400);
  const timeout = setTimeout(() => {
    if (youtubeSession === session && !ready)
      fallback("YouTube 播放器连接超时");
  }, 22000);
  const session: Session = {
    time: start,
    duration: 0,
    rate: 1,
    rates: defaultRates,
    volume: media.volume,
    muted: false,
    buffering: false,
    setNarrating(active, level = 0) {
      const next = active ? level : 1;
      if (!ready || next === gain || youtubeSession !== session) return;
      narrating = active;
      gain = next;
      command("setVolume", Math.round(session.volume * 100 * gain));
    },
    setRate(rate) {
      if (!ready) return;
      const supported = session.rates.reduce((best, r) =>
        Math.abs(rate - r) < Math.abs(rate - best) ? r : best,
      );
      command("setPlaybackRate", supported);
    },
    setVolume(volume) {
      if (!ready) return;
      const level = Math.round(volume * 100);
      media.volume = volume;
      if (gain) command("setVolume", Math.round(level * gain));
      if (level && session.muted) command("unMute");
      updateControls({ volume: level, muted: !level && session.muted });
    },
    toggleMute() {
      if (!ready) return;
      if (session.volume === 0) return session.setVolume(1);
      command(session.muted ? "unMute" : "mute");
      updateControls({ muted: !session.muted });
    },
    get ready() {
      return ready;
    },
    get playing() {
      return playing;
    },
    seek(seconds, resume = true) {
      if (!ready || !Number.isFinite(seconds)) return;
      session.time = Math.min(
        session.duration || Infinity,
        Math.max(0, seconds),
      );
      command("seekTo", session.time, true);
      if (resume) command("playVideo");
      persist();
      onProgress();
    },
    play() {
      if (ready) command("playVideo");
    },
    pause() {
      command("pauseVideo");
    },
    dispose() {
      clearInterval(handshake);
      clearTimeout(timeout);
      window.removeEventListener("message", receive);
      persist();
    },
  };
  youtubeSession = session;
  window.addEventListener("message", receive);
  media.hidden = picture.hidden = true;
  document.getElementById("dock")!.hidden = frame.hidden = false;
  frame.src = src.href;
  publish();
}
