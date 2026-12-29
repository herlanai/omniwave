import { api } from "@/lib/api";
import { speechEngine } from "@/lib/speech";
import { useQuery } from "@tanstack/react-query";
import { EpisodeBadges } from "@/components/episode-badges";
import { startRollingTranslation } from "@/lib/rolling-translation";
import { playbackWindow } from "@/lib/captions";
import type { Detail } from "@/lib/types";
import {
  startDubbing,
  setOriginalVolume,
  playLanguage,
  setDubbing,
  playbackLanguages,
} from "@/lib/dubbing";
import {
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Action, Thumb } from "./controls";
import { EnginePicker, VoicePicker } from "./voice-picker";
import { Icon } from "./icons";
import { Input } from "./ui/input";
import {
  app,
  db,
  close,
  fmt,
  go,
  modal,
  publish,
  report,
  save,
  toast,
  useSession,
} from "@/lib/state";
import { tr } from "@/lib/locale";
import {
  bindPlayer,
  subscribeClock,
  clockRevision,
  clockChanged,
  playhead,
  duration,
  scrub,
  skip,
  media,
  picture,
  dock,
  step,
  syncPicture,
  toggle,
  onTime,
  onPlay,
  onPause,
  ended,
  play,
  setSleep,
} from "@/lib/player";
import { createFrame, closeYouTube, youtubeSession } from "@/lib/youtube";
export const defaultStyle = {
  original: "#ffffff",
  translation: "#ffda99",
  size: 16,
  opacity: 68,
  visible: true,
};
export function exitEmbed() {
  closeYouTube();
  app.source = "";
  app.playbackError = "YouTube 播放器已关闭";
  publish();
}
function episode() {
  go(app.current ? "/episode" : "/");
}
function BufferStatus({ detail }: { detail: Detail }) {
  useSyncExternalStore(subscribeClock, clockRevision);
  const { next } = playbackWindow(
    detail.lines,
    playhead() - (detail.delay || 0),
  );
  if (!next.length) return null;
  const missing = next.findIndex((c) => !c.zh);
  return (
    <>
      {" "}
      · {tr("已预译")} {missing < 0 ? next.length : missing}/{next.length}
    </>
  );
}

const languageIcons = {
  original: "Headphones",
  zh: "Mic",
  mix: "AudioLines",
} as const;
function PlaybackLanguage() {
  const { data: live } = useQuery({
    queryKey: ["liveInfo"],
    queryFn: () => api("liveInfo"),
  });
  const { detail, dubStatus, rolling } = useSession();
  const selected = playLanguage();
  const status =
    db.dub && detail
      ? dubStatus || "正在准备中文配音"
      : rolling
        ? "边播边译"
        : "本地英译中";
  return (
    <div className="playback-language">
      {playbackLanguages.map(({ value, label }) => (
        <Action
          key={value}
          action="setLanguage"
          n={value}
          title={label}
          icon={languageIcons[value]}
          variant={selected === value ? "active" : "default"}
          aria-pressed={selected === value}
          run={() => {
            if (selected !== value)
              setDubbing(value !== "original", value === "mix");
          }}
        >
          <span className="grow">{tr(label)}</span>
          {selected === value && <Icon name="Check" />}
        </Action>
      ))}
      <EnginePicker
        engine={speechEngine()}
        ready={!!live?.ready}
        onChange={(engine) => {
          db.mili = engine === "mili";
          db.mlx = engine === "mlx";
          save();
          publish();
        }}
      />
      <VoicePicker
        key={selected}
        engine={speechEngine()}
        voices={db.voices ?? {}}
        onChange={(voices) => {
          db.voices = voices;
          save();
          publish();
        }}
      />
      <div className="row">
        <small className="grow" role="status">
          {tr(status)}
          {detail && (db.dub || rolling) && <BufferStatus detail={detail} />}
        </small>
        <Action action="done" label="完成" variant="primary" run={close} />
      </div>
    </div>
  );
}
function Timer() {
  const { timer } = useSession();
  return (
    <>
      <p id="remaining">{timer || "未开启"}</p>
      <div className="row wrap">
        {[15, 30, 45, 60, "end", 0].map((n) => (
          <Action
            key={n}
            action="sleep"
            label={n === "end" ? "本集结束" : n ? n + " 分钟" : "关闭"}
            run={() => {
              setSleep(n);
              close();
            }}
          />
        ))}
      </div>
    </>
  );
}
function Queue() {
  const { queue, current } = useSession();
  const [page, setPage] = useState(0);
  const start = queue.findIndex((x) => x.URL === current?.URL) + 1,
    count = queue.length - start;
  const offset = Math.max(0, Math.min(page, Math.floor((count - 1) / 40) * 40));
  function move(i: number, by?: number) {
    const [item] = queue.splice(i, 1);
    if (by) queue.splice(i + by, 0, item);
    publish();
  }
  return (
    <>
      <h3>{current?.Title || "尚未播放"}</h3>
      <div className="row">
        <span className="grow">接下来 · {count}</span>
        {offset > 0 && (
          <Action
            action="earlier"
            icon="ChevronLeft"
            run={() => setPage(offset - 40)}
          />
        )}
        {count > offset + 40 && (
          <Action
            action="later"
            icon="ChevronRight"
            run={() => setPage(offset + 40)}
          />
        )}
        {count > 0 && (
          <Action
            action="emptyQueue"
            icon="Trash2"
            label="清空待播"
            run={() => {
              queue.splice(start);
              setPage(0);
              publish();
            }}
          />
        )}
      </div>
      {count ? (
        queue.slice(start + offset, start + offset + 40).map((item, n) => {
          const i = n + start + offset;
          return (
            <div className="row queued" key={item.URL + i}>
              <Action
                action="playQueue"
                className="grow clip"
                run={() => play(item, queue)}
              >
                <EpisodeBadges episode={item} />
                {item.Title}
              </Action>
              {i > start && (
                <Action action="moveUp" label="↑" run={() => move(i, -1)} />
              )}
              {i < queue.length - 1 && (
                <Action action="moveDown" label="↓" run={() => move(i, 1)} />
              )}
              <Action action="dequeue" icon="X" run={() => move(i)} />
            </div>
          );
        })
      ) : (
        <p>从单集列表点击队列图标添加下一集。</p>
      )}
    </>
  );
}
function Caption() {
  const { detail, mode, live } = useSession();
  const line = detail?.lines[live],
    style = db.captionStyle || defaultStyle;
  return (
    <div
      id="videoCaption"
      style={{
        fontSize: style.size,
        background: "rgba(0,0,0," + style.opacity / 100 + ")",
      }}
    >
      {!youtubeSession && line && style.visible && (
        <>
          {(mode !== "中文" || !line.zh) && (
            <span style={{ color: style.original }}>{line.text}</span>
          )}
          {mode !== "原文" && line.zh && (
            <span style={{ color: style.translation }}>{line.zh}</span>
          )}
        </>
      )}
    </div>
  );
}
function VideoSize() {
  return (
    <Action
      action="videoSize"
      title="切换影院模式"
      run={() => dock.classList.toggle("wide")}
    >
      <Icon name="Maximize2" />
      <Icon name="Minimize2" />
    </Action>
  );
}
export function Dock() {
  useSession();
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    bindPlayer();
    createFrame(host.current!);
    return () => {
      closeYouTube();
    };
  }, []);
  function hide() {
    dock.classList.remove("wide");
    dock.hidden = true;
    picture.pause();
    document.getElementById("showVideo")!.hidden = false;
  }
  return (
    <div id="dock" hidden>
      <video
        playsInline
        id="media"
        controls
        onPlaying={syncPicture}
        onSeeked={syncPicture}
        onRateChange={syncPicture}
        onSeeking={() => picture.pause()}
        onWaiting={() => picture.pause()}
        onTimeUpdate={onTime}
        onDurationChange={clockChanged}
        onEmptied={clockChanged}
        onPause={onPause}
        onPlay={onPlay}
        onEnded={ended}
      />
      <video
        playsInline
        muted
        id="picture"
        hidden
        onClick={() => toggle()?.catch(report)}
        onLoadedMetadata={syncPicture}
        onError={() => {
          if (picture.hidden) return;
          picture.hidden =
            dock.hidden =
            document.getElementById("showVideo")!.hidden =
              true;
          toast("视频画面加载失败，继续播放音频");
        }}
      />
      <div style={{ display: "contents" }} ref={host} />
      <Caption />
      <div className="videoButtons">
        {!youtubeSession && (
          <Action
            action="episode"
            icon="PanelRight"
            title="回到单集"
            run={episode}
          />
        )}
        <VideoSize />
        {!youtubeSession && (
          <Action
            action="hideVideo"
            title="收起视频，继续收听"
            icon="X"
            run={hide}
          />
        )}
      </div>
    </div>
  );
}
function clockLabel(value: number) {
  return value >= 3600
    ? Math.floor(value / 3600) + ":" + fmt(value % 3600)
    : fmt(value);
}

function Timeline() {
  useSyncExternalStore(subscribeClock, clockRevision);
  const time = playhead();
  const total = duration();
  const [drag, setDrag] = useState<number | null>(null);
  const position = drag ?? time;
  const enabled = !!total && (!youtubeSession || youtubeSession.ready);
  return (
    <div className="row">
      <time id="pos">{clockLabel(position)}</time>
      <Input
        id="seek"
        type="range"
        min="0"
        max="100"
        step="0.01"
        aria-label="播放进度"
        aria-valuetext={clockLabel(position) + " / " + clockLabel(total)}
        disabled={!enabled}
        value={total ? Math.min(100, (100 * position) / total) : 0}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          setDrag(time);
        }}
        onChange={(e) => {
          const target = (total * e.currentTarget.valueAsNumber) / 100;
          if (drag !== null) setDrag(target);
          else scrub(target);
        }}
        onPointerUp={(e) => {
          if (drag !== null)
            scrub((total * e.currentTarget.valueAsNumber) / 100);
          setDrag(null);
        }}
        onPointerCancel={() => setDrag(null)}
        onLostPointerCapture={() => setDrag(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            skip(e.key === "ArrowLeft" ? -15 : 15);
          }
        }}
      />
      <time id="total">{clockLabel(total)}</time>
    </div>
  );
}
const playbackRates = [0.25, 0.5, 0.75, 1, 1.2, 1.25, 1.5, 1.75, 2, 2.5, 3];
export function Footer() {
  const { current, detail, playing, timer } = useSession();
  const dub = db.dub;
  const rolling = app.rolling && !dub;
  useEffect(() => {
    if (rolling && detail) return startRollingTranslation(detail);
  }, [
    rolling,
    detail,
    detail?.lines,
    detail?.delay,
    db.translator,
    db.base,
    db.model,
  ]);
  useEffect(() => {
    if (dub && detail) return startDubbing(detail);
  }, [dub, detail, db.mlx, db.mili]);
  const yt = youtubeSession;
  const directRate =
    yt?.playDirectVideo && !yt.rates.includes(1.2) ? 1.2 : null;
  const rates = !yt
    ? playbackRates
    : directRate
      ? [...yt.rates, directRate].sort((a, b) => a - b)
      : yt.rates;
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (app.dialog) return;
      if (e.key === "Escape") return dock.classList.remove("wide");
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        (e.target as HTMLElement)?.matches(
          "input,select,textarea,[contenteditable]",
        )
      )
        return;
      if (app.current && ["ArrowLeft", "ArrowRight"].includes(e.code)) {
        e.preventDefault();
        skip(e.code === "ArrowLeft" ? -15 : 15);
      }
      if (e.code === "Space" && e.target === document.body) {
        e.preventDefault();
        toggle()?.catch(report);
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <footer>
      <Action id="now" action="episode" run={episode}>
        {current ? (
          <>
            <Thumb url={current.Image} />
            <span className="clip">
              {current.Title}
              <small className="clip">
                {dub ? tr(app.dubStatus || "中文配音") : current.show}
              </small>
            </span>
          </>
        ) : (
          <>
            <Icon name="Headphones" />
            {tr("尚未播放")}
          </>
        )}
      </Action>
      <div className="transport">
        <div className="row">
          <Action
            action="prev"
            icon="SkipBack"
            title="上一集"
            run={() => step(-1)}
          />
          <Action
            action="rew"
            icon="RotateCcw"
            title="后退 15 秒"
            run={() => skip(-15)}
          />
          <Action
            id="toggle"
            action="toggle"
            title="播放 / 暂停"
            icon={(youtubeSession?.playing ?? playing) ? "Pause" : "Play"}
            disabled={!!youtubeSession && !youtubeSession.ready}
            run={toggle}
          />
          <Action
            action="fwd"
            icon="RotateCw"
            title="前进 15 秒"
            run={() => skip(15)}
          />
          <Action
            action="next"
            title="下一集"
            icon="SkipForward"
            run={() => step(1)}
          />
        </div>
        <Timeline key={current?.URL} />
      </div>
      <div className={yt ? "row right youtube-tools" : "row right"}>
        <Action
          id="showVideo"
          hidden
          action="showVideo"
          icon="CirclePlay"
          title="显示视频"
          run={() => {
            dock.hidden = false;
            document.getElementById("showVideo")!.hidden = true;
            syncPicture();
          }}
        />
        <Action
          action="timer"
          icon="Clock3"
          id="timer"
          variant={timer ? "active" : "default"}
          title={timer || "睡眠定时"}
          run={() => modal("睡眠定时", <Timer />)}
        />
        <Action
          action="playlist"
          icon="ListMusic"
          title="播放队列"
          run={() => modal("播放队列", <Queue />)}
        />
        <select
          id="speed"
          aria-label={tr("倍速")}
          value={yt?.rate ?? db.rate ?? 1}
          disabled={!!yt && (!yt.ready || rates.length === 1)}
          onChange={(e) => {
            db.rate = +e.target.value;
            if (yt && db.rate === directRate) yt.playDirectVideo?.();
            else if (yt) yt.setRate(db.rate);
            else {
              media.playbackRate = db.rate;
              publish();
            }
            save();
          }}
        >
          {rates.map((x) => (
            <option key={x} value={x}>
              {x}×{x === directRate && " · " + tr("直连")}
            </option>
          ))}
        </select>
        {yt ? (
          <Action
            action="muteYouTube"
            disabled={!yt.ready}
            title={yt.muted || !yt.volume ? "取消静音" : "静音"}
            icon={yt.muted || !yt.volume ? "VolumeX" : "Volume2"}
            run={yt.toggleMute}
          />
        ) : (
          <i>
            <Icon name="Volume2" />
          </i>
        )}
        <Input
          key={yt ? "youtube" : "media"}
          id="volume"
          aria-label={tr("音量")}
          type="range"
          min="0"
          max="1"
          step=".01"
          disabled={!!yt && !yt.ready}
          {...(yt
            ? { value: yt.muted ? 0 : yt.volume }
            : { defaultValue: media?.volume ?? 1 })}
          onChange={(e) => {
            if (yt) yt.setVolume(e.currentTarget.valueAsNumber);
            else setOriginalVolume(e.currentTarget.valueAsNumber);
          }}
        />
        <Action
          action="playLanguage"
          icon="Languages"
          title="播放语言"
          aria-label={tr("播放语言")}
          aria-haspopup="dialog"
          variant={dub ? "active" : "default"}
          run={() => modal("播放语言", <PlaybackLanguage />)}
        />
        <Action action="episode" icon="Captions" title="字幕" run={episode} />
        {yt && (
          <>
            <VideoSize />
            <Action
              action="closeYouTube"
              title="关闭 YouTube 播放器"
              icon="X"
              run={exitEmbed}
            />
          </>
        )}
      </div>
    </footer>
  );
}
