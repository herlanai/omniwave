import { EpisodeBadges } from "@/components/episode-badges";
import { setDubbing, playLanguage } from "@/lib/dubbing";
import { tr } from "@/lib/locale";
import { useRef } from "react";
import { Action } from "@/components/controls";
import { EpisodeButtons } from "@/components/episode-buttons";
import { Subtitles } from "@/components/subtitles";
import { Notes } from "@/components/learning";
import { Textarea } from "@/components/ui/textarea";
import { exitEmbed } from "@/components/player";
import { api } from "@/lib/api";
import { seconds, playbackWindow } from "@/lib/captions";
import { openFeed } from "@/lib/library";
import { media, picture, play, seek, playhead } from "@/lib/player";
import { app, db, fmt, publish, save, toast, useSession } from "@/lib/state";
import type { Detail, Episode } from "@/lib/types";
import { youtubeVideoID, youtubeSession } from "@/lib/youtube";

export function Article({ text }: { text: string }) {
  return (
    <div className="article">
      {text.split(/(\[?\d{1,3}:\d{2}(?::\d{2})?\]?)/g).map((s, i) => {
        if (!(i % 2)) return s;
        const t = s.replace(/[[\]]/g, "");
        return (
          <Action
            action="jump"
            key={i}
            label={t}
            run={() => seek(seconds(t))}
          />
        );
      })}
    </div>
  );
}
function Assistant({ e, d }: { e: Episode; d: Detail }) {
  const field = app.tab === "精读" ? "essay" : "guide";
  const question = useRef<HTMLTextAreaElement>(null);
  async function copy(text: string) {
    await navigator.clipboard.writeText(text);
    toast("已复制");
  }
  async function generate(ask = false, retry = false) {
    if (!d.lines.length) return toast("请先导入字幕或转写音频");
    const transcript = d.lines
      .map((l) => "[" + fmt(l.t) + "] " + l.text)
      .join("\n");
    const ai = (text: string) =>
      api("ai", { text, base: db.base, model: db.model });
    if (!ask) {
      toast("正在生成…");
      d[field] = await ai(
        (field === "guide"
          ? "用简体中文写一句话总结、时间线、核心观点、原话和推荐先听片段，每项带时间戳。"
          : "以中文撰写一篇结构清晰的精读长文，解释论证、背景、重要原话与启示，保留时间戳。") +
          "\n" +
          transcript,
      );
    } else {
      const q = retry ? d.chat.at(-1)?.[0] : question.current?.value.trim();
      if (!q) return;
      toast("正在分析文字稿…");
      const answer = await ai(
        "文字稿：\n" +
          transcript +
          "\n对话：" +
          JSON.stringify(d.chat.slice(-4)) +
          "\n请用中文回答并引用原文时间戳：" +
          q,
      );
      if (retry) d.chat.pop();
      d.chat.push([q, answer]);
      if (question.current) question.current.value = "";
    }
    save(e.URL, d);
    toast("已生成");
  }
  if (app.tab === "问答")
    return (
      <>
        <div className="row">
          <Action
            action="clear"
            icon="Plus"
            label="新对话"
            run={() => {
              d.chat = [];
              save(e.URL, d);
              publish();
            }}
          />
          <span className="grow" />
          <Action
            action="retry"
            icon="RefreshCw"
            label="重新回答"
            run={() => generate(true, true)}
          />
        </div>
        {d.chat.map(([q, a], i) => (
          <div key={i} style={{ display: "contents" }}>
            <h3>{q}</h3>
            <Article text={a} />
            <div className="row">
              <Action
                action="edit"
                label="编辑重问"
                run={() => {
                  question.current!.value = q;
                  question.current!.focus();
                }}
              />
              <Action
                action="copy"
                icon="Copy"
                label="复制"
                run={() => copy(a)}
              />
              <Action
                action="plain"
                label="移除时间戳复制"
                run={() => copy(a.replace(/\[?\d+:\d{2}(:\d{2})?\]?/g, ""))}
              />
            </div>
            <hr />
          </div>
        ))}
        <Textarea
          id="question"
          ref={question}
          placeholder="这一集有哪些值得关注的观点？"
        />
        <Action
          action="ask"
          icon="Sparkles"
          label="提问"
          variant="primary"
          run={() => generate(true)}
        />
      </>
    );
  return (
    <>
      <div className="row">
        <Action
          action="generate"
          icon="Sparkles"
          label={d[field] ? "重新生成" : "生成" + app.tab}
          variant="primary"
          run={() => generate()}
        />
        {d[field] && (
          <>
            <Action
              action="read"
              icon="Volume2"
              label="朗读 / 停止"
              run={() =>
                speechSynthesis.speaking
                  ? speechSynthesis.cancel()
                  : speechSynthesis.speak(
                      new SpeechSynthesisUtterance(d[field]),
                    )
              }
            />
            <Action
              action="copy"
              icon="Copy"
              label="复制"
              run={() => copy(d[field])}
            />
          </>
        )}
      </div>
      <Article text={d[field] || "请先准备字幕，并在设置中配置模型。"} />
    </>
  );
}
function PlaybackStatus({ e }: { e: Episode }) {
  const open = (
    <Action
      action="openYouTube"
      icon="ArrowUpRight"
      label="在浏览器打开"
      variant={app.playbackError ? "primary" : "default"}
      run={async () => {
        await api("openYouTube", {
          key: youtubeVideoID(e.YouTubeURL || e.URL),
        });
        if (app.current === e && youtubeSession) exitEmbed();
      }}
    />
  );
  const embed = (
    <Action
      action="embedYouTube"
      icon="CirclePlay"
      label="使用 YouTube 播放器"
      run={() => play(e, app.queue)}
    />
  );
  if (youtubeSession)
    return (
      <div className="row wrap play-state">
        <Action
          action="directPlayback"
          icon="RefreshCw"
          label={e.YouTubeURL ? "播放原版音频" : "切换到直连播放"}
          run={() => play(e, app.queue, undefined, true)}
        />
        {open}
      </div>
    );
  if (e.YouTubeURL && !db.offline[e.URL] && !app.playbackError) return embed;
  if (app.playbackError)
    return (
      <div className="play-state" role="alert">
        <p>{app.playbackError}</p>
        <div className="row wrap">
          {e.YouTube && open}
          <Action
            action="retryPlayback"
            icon="RefreshCw"
            label="重新播放"
            run={() => play(e, app.queue)}
          />
        </div>
      </div>
    );
  if (app.detail && e.YouTube && !app.source)
    return (
      <div className="row play-state" role="status">
        <span className="spinner" />
        正在解析视频…{embed}
      </div>
    );
  if (
    e.YouTube &&
    app.source &&
    media.readyState &&
    !media.videoWidth &&
    picture.hidden
  )
    return embed;
  return null;
}
const tabs = [
  ["字幕", "Captions"],
  ["AI 导读", "Sparkles"],
  ["精读", "BookOpen"],
  ["问答", "MessageCircle"],
  ["笔记", "Library"],
] as const;
export function EpisodePage() {
  const { current: e, detail: d, tab, channelURL } = useSession();
  if (!e) return null;
  return (
    <>
      <div className="row">
        <div className="grow">
          <small>{e.show}</small>
          <h2 style={{ margin: "5px 0" }}>{e.Title}</h2>
        </div>
        <EpisodeButtons e={e} />
        {channelURL && (
          <Action
            action="channel"
            icon="Rss"
            label="频道"
            run={() => openFeed(channelURL)}
          />
        )}
      </div>
      {e.Description && (
        <details key={e.URL} className="episode-intro">
          <summary>
            单集简介 {[e.Date, e.Duration].filter(Boolean).join(" · ")}
          </summary>
          <Article text={e.Description} />
        </details>
      )}
      <div className="row tab">
        {tabs.map(([x, icon]) => (
          <Action
            key={x}
            action="tab"
            icon={icon}
            label={x}
            n={x}
            variant={x === tab ? "active" : "default"}
            run={() => {
              app.tab = x;
              publish();
            }}
          />
        ))}
      </div>
      <PlaybackStatus e={e} />
      <div className="row dub-control">
        <label htmlFor="playLanguage">{tr("播放语言")}</label>
        <select
          id="playLanguage"
          value={playLanguage()}
          onChange={(ev) =>
            setDubbing(
              ev.target.value !== "original",
              ev.target.value === "mix",
            )
          }
        >
          <option value="original">{tr("原声")}</option>
          <option value="zh">{tr("中文配音")}</option>
          <option value="mix">{tr("中英混音")}</option>
        </select>
        <small>
          {tr(
            db.dub
              ? app.dubStatus || "正在准备中文配音"
              : app.rolling
                ? "边播边译"
                : "本地英译中",
          )}
          {d && (db.dub || app.rolling) && <BufferStatus detail={d} />}
        </small>
      </div>
      {!d ? (
        <p>正在载入…</p>
      ) : tab === "字幕" ? (
        <Subtitles key={e.URL} d={d} e={e} />
      ) : tab === "笔记" ? (
        <Notes d={d} e={e} />
      ) : (
        <Assistant key={e.URL} d={d} e={e} />
      )}
    </>
  );
}

export function VideoInfo({ e }: { e: Episode }) {
  const excerpt = app.detail?.lines
    .slice(0, 6)
    .map((line) => line.text)
    .join(" ");
  const related = app.queue
    .filter((item) => item.URL !== e.URL && item.show === e.show)
    .slice(0, 3);
  return (
    <div className="video-info">
      <h3>{e.Title}</h3>
      <small>{[e.show, e.Date, e.Duration].filter(Boolean).join(" · ")}</small>
      {(e.Description || excerpt) && (
        <>
          <h4>{e.Description ? "单集简介" : "字幕摘录"}</h4>
          <Article text={e.Description || excerpt || ""} />
        </>
      )}
      {related.length > 0 && (
        <>
          <h4>更多单集</h4>
          {related.map((item) => (
            <Action
              key={item.URL}
              action="related"
              icon="CirclePlay"
              run={() => play(item, app.queue)}
            >
              <span>
                <EpisodeBadges episode={item} />
                {item.Title}
              </span>
            </Action>
          ))}
        </>
      )}
    </div>
  );
}

function BufferStatus({ detail }: { detail: Detail }) {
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
