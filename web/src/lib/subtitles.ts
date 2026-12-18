import { api, client, modelOptions } from "./api";
import { app, db, publish, saveDetail, toast } from "./state";
import { parseCaptions } from "./captions";
import { translationQueue } from "./translation";
import type { SubtitleTask } from "./types";
import { playhead, highlight } from "./player";
export function stageLabel(stage: string | null) {
  const [name, value, total] = (stage || "").split(":");
  if (name === "model") return "正在下载 Qwen3-ASR · " + value + "%";
  if (name === "audioRetry") return "音轨下载中断，正在续传…";
  if (name === "audioSingle") return "正在切换为单路下载…";
  if (name === "audio") {
    if (!value) return "正在连接音频源…";
    const mb = (+value / 1048576).toFixed(1) + " MB";
    return (
      "正在下载音轨 · " +
      mb +
      (+total > 0 ? " · " + Math.floor((+value * 100) / +total) + "%" : "")
    );
  }
  if (name === "fallback") return "独立音轨不可用，正在读取原媒体…";
  if (name === "convert") return "正在提取音轨…";
  if (name === "recognize")
    return "正在识别语音" + (value ? " · " + value + "%" : "…");
  return "正在准备识别引擎…";
}

function updateSubtitleTask(task: SubtitleTask) {
  const count = task.lines.length;
  const status = [];
  if (task.stage) status.push(task.stage);
  if (count && task.generate && task.stage)
    status.push("已生成 " + count + " 条");
  if (task.translationError) status.push("翻译已暂停");
  else if (task.queue && count)
    status.push("翻译 " + task.translated + " / " + count);
  const next = task.controller.signal.aborted
    ? "正在取消…"
    : status.join(" · ");
  if (task.status !== next) {
    task.status = next;
    publish();
  }
}

function appendCaptions(
  task: SubtitleTask,
  raw: string | undefined,
  final: boolean,
) {
  if (!raw || task.controller.signal.aborted) return;
  const start = task.lines.length;
  // The final reply also contains all earlier blocks, including any that
  // landed between the last poll and completion.
  const added = parseCaptions(raw).slice(final ? start : 0);
  if (!added.length) return;
  for (const l of added) task.lines.push(l);
  if (!task.detail.lines.length || task.detail.lines === task.lines) {
    task.detail.lines = task.lines;
    if (!start) task.detail.delay = 0;
    highlight();
  }
  task.queue?.add(start);
}

export function stopSubtitleTask() {
  const task = app.task;
  if (!task) return;
  task.controller.abort();
  updateSubtitleTask(task);
  if (task.token) return api("cancel", { key: task.token }).catch(() => {});
}

export function runASR(cloud: boolean) {
  return runSubtitleTask(true, cloud);
}

export async function runSubtitleTask(generate: boolean, cloud = false) {
  if (!app.detail || !app.current) return;
  if (app.task) return toast("已有字幕任务正在进行");
  if (generate && !app.source) return toast("媒体尚未准备好");
  const key = app.current.URL,
    d = app.detail;
  const task: SubtitleTask = {
    status: "",
    key,
    detail: d,
    generate,
    lines: generate ? [] : d.lines,
    translated: generate ? 0 : d.lines.filter((l) => l.zh).length,
    controller: new AbortController(),
    stage: generate ? "正在启动…" : "",
  };
  app.rolling = false;
  app.task = task;
  let savedAt = 0;
  if (!generate || db.autoZh) {
    task.queue = translationQueue(
      task,
      (indices) => {
        task.translated += indices.length;
        updateSubtitleTask(task);

        if (task.lines === d.lines && Date.now() - savedAt > 3000) {
          savedAt = Date.now();
          saveDetail(key, d);
        }
      },
      () => (app.detail === d ? playhead() - (d.delay || 0) : 0),
    );
  }
  updateSubtitleTask(task);
  try {
    if (generate) {
      const model = cloud
        ? db.cloud || "whisper-1"
        : db.engine === "whisper"
          ? db.whisper
          : "qwen3-asr";
      const raw = await api(
        "asr",
        {
          key,
          url: app.source,
          audioURL: app.audioSource,
          model,
          base: cloud ? db.base : "",
        },
        (token, stage, partial) => {
          if (!task.token && task.controller.signal.aborted)
            api("cancel", { key: token }).catch(() => {});
          task.token = token;
          task.stage = stageLabel(stage);
          appendCaptions(task, partial, false);
          updateSubtitleTask(task);
        },
      );
      task.token = undefined;
      if (task.controller.signal.aborted) return;
      appendCaptions(task, raw, true);
      if (!task.lines.length) throw Error("未识别到语音");
      // Don't replace a previous transcript until regeneration succeeds.
      d.lines = task.lines;
      d.delay = 0;
      task.stage = "";
      if (app.detail === d) {
        app.loopIndex = -1;

        app.showEngine = false;
      }
      updateSubtitleTask(task);
      if (task.queue && task.translated < task.lines.length)
        await saveDetail(key, d);
    } else task.queue?.add(0);
    await task.queue?.finish();
    if (task.controller.signal.aborted) return;
    if (task.translationError)
      return toast("已保留字幕，翻译失败：" + task.translationError.message);
    if (task.queue && task.lines.some((line) => !line.zh))
      return toast("部分字幕未能翻译，已保留原文，可重新翻译");
    toast(generate ? "已生成 " + task.lines.length + " 条字幕" : "翻译完成");
  } catch (err) {
    if (!task.controller.signal.aborted) throw err;
  } finally {
    const cancelled = task.controller.signal.aborted;
    task.controller.abort();
    await task.queue?.finish();
    if (d.lines === task.lines && d.lines.length) await saveDetail(key, d);
    app.task = null;
    if (generate)
      void client.invalidateQueries({ queryKey: modelOptions.queryKey });
    if (app.detail === d) app.showEngine = false;
    publish();
    if (cancelled) toast("任务已取消，已保留现有字幕");
  }
}
