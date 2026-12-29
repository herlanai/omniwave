import { DropdownMenu } from "radix-ui";
import { tr } from "@/lib/locale";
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
      icon="FileUp"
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
  const [folded, setFolded] = useState(false);
  const [searching, setSearching] = useState(false);
  const preview = previewLines.has(d.lines);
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
    const bounds = view.getBoundingClientRect();
    const bottom =
      document.getElementById("cueBar")?.getBoundingClientRect().top ??
      bounds.bottom;
    const row = el.getBoundingClientRect();
    if (row.bottom > bottom || row.top < bounds.top) {
      const offset = Math.max(0, (bottom - bounds.top - row.height) / 2);
      view.scrollBy({ top: row.top - bounds.top - offset, behavior: "smooth" });
    }
  }, [live, follow, folded, searching, mode, term, app.showEngine]);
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
          <div
            id="cueBar"
            data-folded={folded}
            role="group"
            aria-label={tr("字幕工具栏")}
          >
            {task && (
              <div className="row wrap play-state">
                <span className="spinner" />
                <span className="grow" role="status" id="asr-stage">
                  {task.status}
                </span>
                {cancel}
              </div>
            )}

            {preview && <small>实时字幕 · 仅本次播放</small>}
            {searching && !folded && (
              <div className="row cue-search">
                <Icon name="Search" />
                <Input
                  autoFocus
                  className="grow"
                  type="search"
                  id="cueQuery"
                  placeholder={tr("搜索原文或译文")}
                  aria-label={tr("搜索原文或译文")}
                  value={query}
                  onChange={(ev) => setQuery(ev.target.value)}
                  onKeyDown={(ev) => {
                    if (ev.key === "Escape") {
                      ev.preventDefault();
                      setSearching(false);
                      setQuery("");
                    }
                  }}
                />
                <small id="matches" role="status">
                  {term && d.lines.filter(matches).length + " 条"}
                </small>
              </div>
            )}
            <div className="row cue-controls">
              {!folded && (
                <>
                  <label className="cue-mode">
                    <Icon name="Captions" />
                    <select
                      aria-label={tr("字幕模式")}
                      value={mode}
                      onChange={(ev) => {
                        app.mode = ev.target.value;
                        publish();
                      }}
                    >
                      {["双语", "原文", "中文"].map((x) => (
                        <option key={x} value={x}>
                          {tr(x)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Action
                    action="follow"
                    icon="LocateFixed"
                    title={follow ? "跟随中" : "跟随播放"}
                    aria-pressed={follow}
                    variant={follow ? "active" : "default"}
                    run={() => {
                      app.follow = !follow;
                      publish();
                    }}
                  >
                    <span>{tr(follow ? "跟随中" : "跟随播放")}</span>
                  </Action>
                  {!task && !preview && !db.dub && (
                    <Action
                      action="translate"
                      icon="Languages"
                      title={
                        app.rolling
                          ? "停止随播翻译"
                          : (db.translator === "local"
                              ? tr("本地英译中")
                              : db.translator) +
                            " · " +
                            tr("从播放位置开始，提前翻译 10 条")
                      }
                      aria-label={tr(app.rolling ? "停止随播翻译" : "边播边译")}
                      aria-pressed={app.rolling}
                      variant={app.rolling ? "active" : "default"}
                      run={() => {
                        app.rolling = !app.rolling;
                        publish();
                      }}
                    >
                      <span>
                        {tr(app.rolling ? "停止随播翻译" : "边播边译")}
                      </span>
                    </Action>
                  )}
                  <div className="grow" />
                  <Action
                    action="cueSearch"
                    icon={searching ? "X" : "Search"}
                    title={searching ? "关闭搜索" : "搜索原文或译文"}
                    aria-expanded={searching}
                    run={() => {
                      setSearching(!searching);
                      setQuery("");
                    }}
                  />
                  <DropdownMenu.Root modal={false}>
                    <DropdownMenu.Trigger
                      title={tr("更多字幕操作")}
                      aria-label={tr("更多字幕操作")}
                    >
                      <Icon name="Ellipsis" />
                    </DropdownMenu.Trigger>
                    <DropdownMenu.Portal>
                      <DropdownMenu.Content
                        className="cue-menu"
                        side="top"
                        align="end"
                        sideOffset={10}
                        collisionPadding={8}
                      >
                        {!task && (
                          <>
                            {!preview && (
                              <DropdownMenu.Item
                                onSelect={() =>
                                  void runSubtitleTask(false).catch(report)
                                }
                              >
                                <Icon name="FileText" />
                                {tr("翻译整集")}
                              </DropdownMenu.Item>
                            )}
                            <DropdownMenu.Item onSelect={engine}>
                              <Icon name="Mic" />
                              {tr("重新转写")}
                            </DropdownMenu.Item>
                            <DropdownMenu.Item
                              onSelect={() =>
                                document.getElementById("file")?.click()
                              }
                            >
                              <Icon name="FileUp" />
                              {tr("导入字幕")}
                            </DropdownMenu.Item>
                            <DropdownMenu.Separator className="line" />
                          </>
                        )}
                        <DropdownMenu.Item
                          onSelect={() =>
                            modal("字幕显示与校时", <StylePanel />)
                          }
                        >
                          <Icon name="SlidersHorizontal" />
                          {tr("显示与校时")}
                        </DropdownMenu.Item>
                        <DropdownMenu.Item
                          onSelect={() => modal("导出字幕", <ExportPanel />)}
                        >
                          <Icon name="Download" />
                          {tr("导出字幕")}
                        </DropdownMenu.Item>
                      </DropdownMenu.Content>
                    </DropdownMenu.Portal>
                  </DropdownMenu.Root>
                </>
              )}
              <Action
                action="foldCues"
                aria-label={tr(folded ? "展开字幕工具栏" : "收起字幕工具栏")}
                icon={folded ? "ChevronUp" : "ChevronDown"}
                title={folded ? "展开字幕工具栏" : "收起字幕工具栏"}
                aria-expanded={!folded}
                run={() => setFolded(!folded)}
              >
                {folded &&
                  (term
                    ? tr("字幕工具栏") + " · " + d.lines.filter(matches).length
                    : tr("字幕工具栏"))}
              </Action>
            </div>
          </div>
        </>
      )}
    </>
  );
}
