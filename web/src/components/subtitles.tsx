import { memo, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Cue, Detail, Episode } from "@/lib/types";
import {
  app,
  db,
  fmt,
  modal,
  previewLines,
  publish,
  save,
  saveDetail,
  report,
  close,
  toast,
} from "@/lib/state";
import { modelOptions } from "@/lib/api";
import { runASR, runSubtitleTask, stopSubtitleTask } from "@/lib/subtitles";
import { parseCaptions, captionText } from "@/lib/captions";
import { seek, highlight } from "@/lib/player";
import { youtubeSession } from "@/lib/youtube";
import { Action } from "./controls";
import { Icon } from "./icons";
import { Input } from "./ui/input";
import { noteEditor, Poster, StylePanel, ExportPanel } from "./learning";
import { settings } from "./dialogs";
function importButton(label: string) {
  return (
    <Action
      action="import"
      icon="Plus"
      label={label}
      run={() => document.getElementById("file")?.click()}
    />
  );
}
function start() {
  if (db.engine !== "cloud") return runASR(false);
  modal(
    "云端转写",
    <>
      <p>
        将使用 ffmpeg 提取整集音频并发送到 {db.base}{" "}
        进行识别。服务商可能收取费用。
      </p>
      <Action
        action="upload"
        icon="Mic"
        label="发送音频并转写"
        variant="primary"
        run={() => {
          close();
          return runASR(true);
        }}
      />
    </>,
  );
}
const cancel = (
  <Action action="stopASR" icon="X" label="取消任务" run={stopSubtitleTask} />
);
function Engine({ d, e }: { d: Detail; e: Episode }) {
  const { data: modelInfo } = useQuery(modelOptions);
  const engine = db.engine || "qwen3-asr",
    local = engine !== "cloud",
    qwen = engine === "qwen3-asr";
  const state = app.task?.key === e.URL ? app.task : null;
  const heading = state
    ? "正在生成字幕"
    : d.lines.length
      ? "重新生成字幕"
      : "这集还没有字幕";
  const note = qwen
    ? !modelInfo?.engine
      ? "请使用带有 CrispASR 的 macOS 安装包。"
      : modelInfo.ready
        ? "模型已下载。语音识别在本机完成，无需 API Key。"
        : "首次下载约 960 MiB。音频只在本机识别。"
    : local
      ? "使用本机的 Whisper 和 ffmpeg，模型可在设置中更换。"
      : "使用已配置的云端接口识别，发送音频前会再次确认。";
  return (
    <div className="asr-panel">
      <div className="signal">
        <Icon name="AudioLines" />
        <span>···</span>
        <Icon name="Captions" />
      </div>
      <h2>{heading}</h2>
      {state ? (
        <>
          <p role="status" id="asr-stage">
            {state.status}
          </p>
          {cancel}
        </>
      ) : (
        <>
          <p>{note}</p>
          <label className="engine">
            识别引擎
            <select
              id="engine"
              aria-label="识别引擎"
              value={engine}
              onChange={(ev) => {
                db.engine = ev.target.value;
                save();
                publish();
              }}
            >
              <optgroup label="本机模型 · 音频不上传">
                <option value="qwen3-asr">Qwen3-ASR 0.6B（推荐）</option>
                <option value="whisper">Whisper · {db.whisper}</option>
              </optgroup>
              <optgroup label="云端服务 · 需要配置接口">
                <option value="cloud">{db.cloud || "whisper-1"}</option>
              </optgroup>
            </select>
            <small>
              {qwen
                ? modelInfo?.ready
                  ? "已就绪"
                  : "960 MiB"
                : local
                  ? "本地"
                  : "云端"}
            </small>
          </label>
          <label className="auto-translate">
            <Input
              type="checkbox"
              id="autoZh"
              checked={!!db.autoZh}
              onChange={(ev) => {
                db.autoZh = ev.target.checked;
                save();
                publish();
              }}
            />
            自动翻译为中文
          </label>
          <small>
            {db.translator === "local" || db.dub
              ? "使用内置英中翻译模型，字幕文本留在本机。"
              : "开启后，字幕文本将发送到" +
                (db.translator === "AI" ? db.base : " Google 翻译") +
                "。"}
          </small>
          {!app.source ? (
            app.playbackError || e.YouTube ? null : (
              <p>正在准备媒体…</p>
            )
          ) : qwen && !modelInfo?.engine ? null : (
            <Action
              action={local ? "asr" : "cloud"}
              icon={qwen && !modelInfo?.ready ? "Download" : "Mic"}
              label={
                qwen && !modelInfo?.ready ? "下载模型并生成字幕" : "生成字幕"
              }
              variant="primary"
              run={start}
            />
          )}
          <div className="row">
            {importButton("导入字幕")}
            <Action
              action="settings"
              icon="Settings"
              label="识别设置"
              run={settings}
            />
          </div>
        </>
      )}
    </div>
  );
}
const CueRow = memo(function CueRow({
  index: i,
  line: l,
  zh,
  time,
  mode,
  live,
  loop,
  hidden,
}: {
  index: number;
  line: Cue;
  zh?: string;
  time: number;
  mode: string;
  live: boolean;
  loop: boolean;
  hidden: boolean;
}) {
  return (
    <div className={live ? "cue live" : "cue"} id={"c" + i} hidden={hidden}>
      <time>{fmt(time)}</time>
      <Action className="grow" action="jump" n={time} run={() => seek(time)}>
        {(mode !== "中文" || !zh) && l.text}
        {mode !== "原文" && zh && <p>{zh}</p>}
      </Action>
      <Action
        action="loop"
        icon="RefreshCw"
        n={i}
        variant={loop ? "active" : "default"}
        run={() => {
          if (!loop) return seek(time, i);
          app.loopIndex = -1;
          publish();
        }}
      />
      <Action action="note" icon="BookOpen" n={i} run={() => noteEditor(i)} />
      <Action
        action="poster"
        icon="Image"
        n={i}
        run={() => modal("金句海报", <Poster e={app.current!} line={l} />)}
      />
      <Action
        action="copyLine"
        icon="Copy"
        n={i}
        run={async () => {
          await navigator.clipboard.writeText(captionText(l, "双语"));
          toast("已复制");
        }}
      />
    </div>
  );
});
export function Subtitles({ d, e }: { d: Detail; e: Episode }) {
  const [query, setQuery] = useState("");

  const task = app.task?.key === e.URL ? app.task : null;
  const term = query.trim().toLocaleLowerCase();
  const { follow, live, mode } = app;
  useEffect(() => {
    highlight();
  }, [d.lines, d.delay]);
  useEffect(() => {
    const el = document.getElementById("c" + live),
      view = document.getElementById("view");
    if (
      !el ||
      el.hidden ||
      !view ||
      !follow ||
      !(youtubeSession?.playing ?? app.playing)
    )
      return;
    if (
      el.getBoundingClientRect().bottom >
        view.getBoundingClientRect().bottom - 40 ||
      el.getBoundingClientRect().top < view.getBoundingClientRect().top
    )
      el.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [live, follow]);
  async function read(file: File) {
    const lines = parseCaptions(await file.text());
    if (!lines.length) throw Error("未识别出时间轴");
    d.delay = 0;
    app.rolling = false;
    d.lines = lines;
    saveDetail(e.URL, d);
    if (app.detail === d) {
      app.showEngine = false;
      app.loopIndex = -1;
      setQuery("");
      highlight();
      publish();
    }
  }
  function engine() {
    app.showEngine = !app.showEngine;
    publish();
  }
  const matches = (l: Cue) =>
    !term ||
    [l.text, l.zh || ""].some((s) => s.toLocaleLowerCase().includes(term));
  return (
    <>
      <Input
        hidden
        id="file"
        type="file"
        accept=".srt,.vtt,.json"
        onChange={(ev) => {
          const f = ev.target.files?.[0];
          if (f) read(f).catch(report);
          ev.target.value = "";
        }}
      />
      {task && !!d.lines.length && (
        <div className="row wrap play-state">
          <span className="spinner" />
          <span className="grow" role="status" id="asr-stage">
            {task.status}
          </span>
          {cancel}
        </div>
      )}
      {!task && youtubeSession && !app.source && !d.lines.length ? (
        importButton("导入字幕")
      ) : !d.lines.length || (app.showEngine && !task) ? (
        <>
          {!!d.lines.length && (
            <Action
              action="enginePanel"
              icon="ChevronLeft"
              label="返回字幕"
              run={engine}
            />
          )}
          <Engine d={d} e={e} />
        </>
      ) : (
        <>
          <div className="row wrap">
            {["双语", "原文", "中文"].map((x) => (
              <Action
                key={x}
                action="mode"
                label={x}
                n={x}
                variant={mode === x ? "active" : "default"}
                run={() => {
                  app.mode = x;
                  publish();
                }}
              />
            ))}
            <span className="grow" />
            <Action
              action="follow"
              label={follow ? "跟随中" : "跟随播放"}
              run={() => {
                app.follow = !follow;
                publish();
              }}
            />
            {!task && (
              <>
                {previewLines.has(d.lines) ? (
                  <small>实时字幕 · 仅本次播放</small>
                ) : (
                  <>
                    {!db.dub && (
                      <Action
                        action="translate"
                        icon="Languages"
                        variant={app.rolling ? "active" : "default"}
                        label={app.rolling ? "停止随播翻译" : "边播边译"}
                        title={
                          app.rolling
                            ? "停止随播翻译"
                            : "从播放位置开始，提前翻译 10 条"
                        }
                        run={() => {
                          app.rolling = !app.rolling;
                          publish();
                        }}
                      />
                    )}
                    <Action
                      action="translateAll"
                      label="翻译整集"
                      run={() => runSubtitleTask(false)}
                    />
                  </>
                )}
                <Action
                  action="enginePanel"
                  icon="Mic"
                  label="重新转写"
                  run={engine}
                />
                {importButton("导入")}
              </>
            )}
          </div>
          <div className="row wrap cue-tools">
            <Input
              className="grow"
              type="search"
              id="cueQuery"
              placeholder="搜索原文或译文"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <small id="matches">
              {term && d.lines.filter(matches).length + " 条"}
            </small>
            <Action
              action="style"
              icon="Captions"
              label="显示与校时"
              run={() => modal("字幕显示与校时", <StylePanel />)}
            />
            <Action
              action="export"
              icon="Download"
              label="导出字幕"
              run={() => modal("导出字幕", <ExportPanel />)}
            />
          </div>
          <div id="cueList">
            {d.lines.map((line, i) => (
              <CueRow
                key={i}
                index={i}
                line={line}
                zh={line.zh}
                time={Math.max(0, line.t + (d.delay || 0))}
                mode={mode}
                live={live === i}
                loop={app.loopIndex === i}
                hidden={!matches(line)}
              />
            ))}
          </div>
        </>
      )}
    </>
  );
}
