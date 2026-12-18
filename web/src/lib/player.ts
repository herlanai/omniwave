import {
  app,
  db,
  positions,
  stats,
  history,
  toast,
  close,
  go,
  save,
  saveDetail,
  publish,
  report,
  message,
} from "./state";
import { api, load, resolveVideo } from "./api";
import {
  activeCue,
  cueEnd,
  normalizeCaptions,
  parseCaptions,
  seconds,
} from "./captions";
import {
  youtubeVideoID,
  closeYouTube,
  embedYouTube,
  youtubeSession,
} from "./youtube";
import type { Detail, Episode } from "./types";

export let media: HTMLVideoElement,
  picture: HTMLVideoElement,
  dock: HTMLElement;
let generation = 0,
  lastTick = 0,
  deadline = 0,
  sleepEnd = false,
  sleepTick: number;

export function bindPlayer() {
  media = document.querySelector<HTMLVideoElement>("#media")!;
  picture = document.querySelector<HTMLVideoElement>("#picture")!;
  dock = document.getElementById("dock")!;
}
export function playhead() {
  return youtubeSession?.time ?? media?.currentTime ?? 0;
}
// Only the footer needs to update on every tick, even between subtitle cues.
const clockListeners = new Set<() => void>();
// WebKit's currentTime can advance between two reads in the same render.
// React needs a snapshot that stays stable until the next notification.
let tick = 0;
export function clockRevision() {
  return tick;
}
export function subscribeClock(listener: () => void) {
  clockListeners.add(listener);
  return () => {
    clockListeners.delete(listener);
  };
}
export function clockChanged() {
  tick++;
  clockListeners.forEach((listener) => listener());
}
export function duration() {
  const value = youtubeSession
    ? youtubeSession.duration || seconds(app.current?.Duration)
    : media?.duration;
  return Number.isFinite(value) && value > 0 ? value : 0;
}
// Transport controls preserve pause. Clicking a subtitle explicitly starts playback.
export function scrub(to: number) {
  if (!Number.isFinite(to)) return;
  if (app.loopIndex !== -1) {
    app.loopIndex = -1;
    publish();
  }
  const target = Math.max(0, Math.min(duration() || Infinity, to));
  if (youtubeSession) return youtubeSession.seek(target, false);
  if (!app.source) return;
  media.currentTime = target;
  clockChanged();
}
export function skip(delta: number) {
  scrub(playhead() + delta);
}
export function cueTime(i: number) {
  const d = app.detail!;
  return Math.max(0, d.lines[i].t + (d.delay || 0));
}
export function seek(to: number, loop = -1) {
  app.loopIndex = loop;
  publish();
  if (youtubeSession) return youtubeSession.seek(to);
  media.currentTime = to;
  return media.play();
}
export function highlight() {
  const { detail, loopIndex } = app;
  if (!detail) return;
  const time = playhead() - (detail.delay || 0);
  if (
    loopIndex >= 0 &&
    detail.lines[loopIndex] &&
    (youtubeSession ? youtubeSession.playing : !media.paused) &&
    time >= cueEnd(detail.lines, loopIndex)
  ) {
    if (youtubeSession) youtubeSession.seek(cueTime(loopIndex));
    else media.currentTime = cueTime(loopIndex);
    return;
  }
  const idx = activeCue(detail.lines, time);
  if (app.live !== idx) {
    app.live = idx;
    publish();
  }
}
export function toggle() {
  if (youtubeSession)
    return youtubeSession.playing
      ? youtubeSession.pause()
      : youtubeSession.play();
  if (!app.source)
    return app.current ? play(app.current, app.queue) : go("/library");
  return media.paused ? media.play() : media.pause();
}
export function ended() {
  const { current, loopIndex, detail } = app;
  if (!current) return;
  stats.finished[current.URL] = Date.now();
  save("stats", stats);
  positions[current.URL] = 0;
  save("progress", positions);
  if (sleepEnd) return setSleep(0);
  if (loopIndex >= 0 && detail?.lines[loopIndex]) {
    seek(cueTime(loopIndex), loopIndex)?.catch(report);
    return;
  }
  step(1).catch(report);
}
export function onTime() {
  if (youtubeSession) return;
  clockChanged();
  syncPicture();
  trackListen();
  if (Date.now() - lastSaved > 10000) {
    lastSaved = Date.now();
    progress();
  }
  highlight();
}
export function onPause() {
  picture.pause();
  app.playing = false;
  publish();
  progress();
}
export function onPlay() {
  lastTick = performance.now();
  app.playing = true;
  publish();
}
export function enqueue(e: Episode) {
  if (!app.current) return play(e, [e]);
  if (e.URL === app.current.URL) return toast("这集正在播放");
  app.queue = app.queue.filter((x) => x.URL !== e.URL);
  app.queue.splice(
    app.queue.findIndex((x) => x.URL === app.current?.URL) + 1,
    0,
    e,
  );
  toast("已设为下一集");
}
// With split tracks the audio drives the controls, captions and saved position.
export function syncPicture() {
  if (picture.hidden || !picture.readyState) return;
  if (Math.abs(picture.currentTime - media.currentTime) > 0.25)
    picture.currentTime = media.currentTime;
  if (picture.playbackRate !== media.playbackRate)
    picture.playbackRate = media.playbackRate;
  if (media.paused || media.seeking || media.readyState < 3 || dock.hidden)
    picture.pause();
  else if (picture.paused && !picture.ended)
    picture.play().catch((err) => {
      if (err.name !== "AbortError") report(err);
    });
}
function failedPlayback(message: string) {
  app.playbackError = message;
  app.source = "";
  media.pause();
  picture.pause();
  dock.hidden = document.getElementById("showVideo")!.hidden = true;
  if (history.location.pathname === "/episode") publish();
  else toast(message);
}
export async function play(
  e: Episode,
  list: Episode[],
  stream?: Episode,
  direct = false,
) {
  if (!e) return toast("没有更多单集");
  if (e.URL.startsWith("local:") && !db.offline[e.URL])
    return toast("请重新导入这个本地文件");
  if (app.dialog) close();
  const seq = ++generation;
  progress();
  app.playbackError = "";
  closeYouTube();
  media.onerror = media.onloadedmetadata = null;
  for (const track of [media, picture]) {
    track.pause();
    track.removeAttribute("src");
    track.load();
  }
  media.hidden = false;
  picture.hidden = true;
  dock.classList.remove("wide");
  dock.hidden = true;
  document.getElementById("showVideo")!.hidden = true;

  app.live = -1;
  app.loopIndex = -1;

  app.showEngine = false;
  app.rolling = false;
  app.current = e;
  app.queue = list.slice();
  app.tab = "字幕";
  app.channelURL = "";
  app.detail = null;
  app.loadingCaptions = true;
  app.source = "";
  app.audioSource = "";
  db.recent = [e, ...db.recent.filter((x) => x.URL !== e.URL)].slice(0, 100);
  save();
  publish();
  if (history.location.pathname !== "/episode") go("/episode");
  const d = (app.task?.key === e.URL
    ? app.task.detail
    : await load<Detail>(e.URL)) || {
    lines: [],
    chat: [],
    guide: "",
    essay: "",
  };
  if (seq !== generation) return;
  if (app.task?.detail !== d && normalizeCaptions(d.lines)) {
    void saveDetail(e.URL, d);
  }
  app.detail = d;
  publish();
  const offline = db.offline[e.URL];
  const videoID =
    !offline &&
    (e.YouTubeURL || e.YouTube) &&
    youtubeVideoID(e.YouTubeURL || e.URL);
  let lookup = stream ? Promise.resolve(stream) : null;
  function resolve() {
    return (lookup ??= resolveVideo(e.YouTubeURL || e.URL).then((result) => {
      if (seq === generation && e.YouTube) {
        for (const key of [
          "Title",
          "Date",
          "Duration",
          "Description",
        ] as const) {
          if (result[key]) e[key] = result[key];
        }
        save();
        publish();
      }
      return result;
    }));
  }
  if (videoID && !direct) {
    embedYouTube(
      videoID,
      (reason) => {
        if (seq !== generation || !youtubeSession) return;
        closeYouTube();
        toast(
          reason +
            (e.YouTubeURL ? "，正在切换到原版音频" : "，正在切换到直连播放"),
        );
        playDirect(reason).catch(report);
      },
      () => {
        clockChanged();
        highlight();
      },
      ended,
    );
    if (e.YouTubeURL) {
      app.source = e.URL;
      publish();
    }
    // Retrieve captions independently. A resolver failure must not stop the iframe.
    resolve()
      .then((result) => {
        if (seq !== generation || !youtubeSession) return;
        // The iframe only accepts its advertised speeds. Offer an explicit
        // alternative when we already have a playable video, never audio alone.
        if (result.Video || result.VideoURL) {
          const session = youtubeSession;
          session.playDirectVideo = () => {
            if (youtubeSession !== session) return;
            const resume = session.playing;
            media.volume = session.muted ? 0 : session.volume;
            closeYouTube();
            playDirect("", result, resume).catch(report);
          };
        }
        app.channelURL = result.Link || "";
        app.source = e.YouTubeURL ? e.URL : result.URL;
        app.audioSource = e.YouTubeURL ? "" : result.AudioURL || "";
        publish();
        return loadCaptions(result.Caption || e.Caption);
      })
      .catch(() => {})
      .finally(() => {
        if (seq === generation && youtubeSession) app.loadingCaptions = false;
      });
    return;
  }
  return playDirect();

  async function playDirect(reason = "", video?: Episode, autoplay = true) {
    media.hidden = false;
    app.source = "";
    publish();
    let resolved: Partial<Episode> & { URL: string };
    try {
      resolved =
        video ??
        (offline
          ? {
              URL: "/api/media/" + offline.id,
              Caption: e.Caption,
              VideoURL: offline.videoID && "/api/media/" + offline.videoID,
            }
          : e.YouTube
            ? stream || (await resolve())
            : e);
    } catch (err) {
      if (seq === generation)
        failedPlayback([reason, message(err)].filter(Boolean).join("。"));
      return;
    }
    if (seq !== generation) return;
    if (e.YouTube) app.channelURL = resolved.Link || "";
    const valid = (url: string) => /^(https?:\/\/|\/api\/media\/)/i.test(url);
    if (
      !valid(resolved.URL) ||
      (resolved.VideoURL && !valid(resolved.VideoURL))
    )
      return failedPlayback("无效的媒体地址");
    app.source = resolved.URL;
    app.audioSource = resolved.AudioURL || "";
    dock.hidden =
      !video &&
      (!!e.YouTubeURL || !(e.Video || e.YouTube || resolved.VideoURL));
    if (resolved.VideoURL) {
      media.hidden = true;
      picture.hidden = false;
      picture.muted = true;
      picture.src = resolved.VideoURL;
    }
    media.onloadedmetadata = () => {
      if (seq !== generation) return;
      const hasVideo = media.videoWidth > 0 || !picture.hidden;
      dock.hidden = !hasVideo || !document.getElementById("showVideo")!.hidden;
      if (e.YouTube && !hasVideo) {
        toast("当前播放源仅提供音频");
      }
      publish();
      media.currentTime = positions[e.URL] || 0;
    };
    media.onerror = () => {
      if (seq === generation && app.source)
        failedPlayback(
          [
            reason,
            e.YouTube
              ? "YouTube 直连播放失败，请重试或在浏览器打开"
              : "媒体无法播放，请检查网络或视频编码后重试",
          ]
            .filter(Boolean)
            .join("。"),
        );
    };
    media.src = app.source;
    media.playbackRate = db.rate || 1;
    if (autoplay)
      media.play().catch((err) => {
        if (
          seq !== generation ||
          Boolean(youtubeSession) ||
          err.name === "AbortError" ||
          app.playbackError
        )
          return;
        if (err.name === "NotAllowedError")
          return toast("请点击底部播放按钮开始播放");
        failedPlayback("媒体加载失败，请重试或下载后播放");
      });
    publish();
    return loadCaptions(resolved.Caption).finally(() => {
      if (seq === generation) app.loadingCaptions = false;
    });
  }
  async function loadCaptions(caption?: string) {
    if (d.lines.length || !caption) return;
    let lines;
    try {
      lines = parseCaptions(await api("captions", { url: caption }));
    } catch {
      if (seq === generation && !youtubeSession)
        toast("字幕暂时无法读取，仍可播放或导入字幕");
      return;
    }
    if (lines.length && !d.lines.length && app.task?.key !== e.URL) {
      d.lines = lines;
      saveDetail(e.URL, d);
      if (app.detail === d) publish();
    }
  }
}
export function step(n: number) {
  return play(
    app.queue[app.queue.findIndex((x) => x.URL === app.current?.URL) + n],
    app.queue,
  );
}
let lastSaved = 0;
function progress() {
  if (
    app.current &&
    !youtubeSession &&
    media.readyState &&
    Number.isFinite(media.currentTime)
  ) {
    positions[app.current.URL] = media.ended ? 0 : media.currentTime;
    save("progress", positions);
    save("stats", stats);
  }
}
function trackListen() {
  const now = performance.now();
  if (
    lastTick &&
    app.current &&
    !media.paused &&
    !media.seeking &&
    media.readyState >= 2
  ) {
    const date = new Date().toLocaleDateString("sv-SE");
    stats.days[date] =
      (stats.days[date] || 0) + Math.min(now - lastTick, 2000) / 1000;
  }
  lastTick = now;
}
export function setSleep(value: string | number) {
  clearInterval(sleepTick);
  sleepEnd = value === "end";
  deadline = Number(value) > 0 ? Date.now() + Number(value) * 60000 : 0;

  function tick() {
    if (deadline && Date.now() >= deadline) {
      if (youtubeSession) youtubeSession.pause();
      else media.pause();
      setSleep(0);
      toast("睡眠定时已结束");
      return;
    }
    const status = sleepEnd
      ? "本集结束"
      : deadline
        ? Math.ceil((deadline - Date.now()) / 60000) + " 分钟"
        : "";
    if (app.timer !== status) {
      app.timer = status;
      publish();
    }
  }
  tick();
  if (deadline) sleepTick = window.setInterval(tick, 1000);
}
