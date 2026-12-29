import { api, client, modelOptions } from "./api";
import {
  brokenTranslation,
  needsEnglishTranslation,
  supportsLocalCaption,
  parseCaptions,
  playbackBufferSize,
} from "./captions";
import { duration, highlight } from "./player";
import { app, db, previewLines, publish } from "./state";
import { localTranslate } from "./local-translation";
import { translationSaver } from "./translation";
import { stageLabel } from "./subtitles";
import type { Cue, Detail } from "./types";

// Real-time windows belong to this playback session only. Never let a short
// preview suppress a future full transcript or overwrite imported captions.
export function liveCaptions(
  detail: Detail,
  fail: (e: unknown) => void,
  wake: () => void,
) {
  const key = app.current!.URL;
  const mlx = db.mlx;
  const saver = translationSaver(key, detail);
  let preview: Cue[] | undefined;
  let from = -1,
    until = -1,
    final = false;
  let request: AbortController | undefined;
  let translating: AbortController | undefined;
  const skipped = new WeakSet<Cue>();
  let installing = "",
    token = "",
    closed = false;
  let ready = !!mlx;
  const valid = () => !closed && app.detail === detail && db.dub;
  function cancelWindow() {
    request?.abort();
    request = undefined;
    from = until = -1;
    final = false;
  }
  function clear() {
    cancelWindow();
    if (preview && detail.lines === preview) {
      detail.lines = [];
      if (app.detail === detail) {
        app.loopIndex = -1;
        highlight();
        publish();
      }
    }
    preview = undefined;
  }
  async function ensureModel() {
    installing = "正在准备识别引擎…";
    try {
      const info = await client.fetchQuery(modelOptions);
      if (!valid()) return;
      if (!info.engine) throw Error("缺少本地识别引擎");
      if (!info.ready) {
        await api("installModel", {}, (id, stage) => {
          if (closed && !token) void api("cancel", { key: id }).catch(() => {});
          token = id;
          installing = stageLabel(stage);
        });
        void client.invalidateQueries({ queryKey: modelOptions.queryKey });
      }
      ready = true;
    } finally {
      token = installing = "";
    }
  }

  function update(
    time: number,
    seek: boolean,
    buffered: number,
    waitingForFirst: boolean,
  ) {
    if (
      app.task?.detail === detail ||
      app.loadingCaptions ||
      !app.source ||
      (detail.lines.length && detail.lines !== preview)
    ) {
      if (request || preview) clear();
      return "";
    }
    if (!ready) {
      if (!installing) void ensureModel().catch(fail);
      return installing;
    }
    const now = Math.max(0, time);
    if (seek && (now < from || now >= until)) {
      clear();
      translating?.abort();
      translating = undefined;
      buffered = 0;
      waitingForFirst = false;
    }
    if (from < 0) from = until = Math.floor(now);
    // A 15-second slice may contain only a couple of sentences. Keep
    // reading until we have ten, but don't chase silence indefinitely.
    const ahead = until - now;
    const lastSpeech = preview?.at(-1)?.end ?? now;
    const silence = until - Math.max(lastSpeech, now);
    if (
      request ||
      final ||
      buffered >= playbackBufferSize ||
      (ahead >= 30 && silence >= 30) ||
      ahead >= 150 ||
      (waitingForFirst && ahead > 5) ||
      (duration() && until >= duration())
    )
      return "";
    const start = until;
    const before = detail.lines;
    const controller = (request = new AbortController());
    api(
      "liveWindow",
      {
        key,
        start,
        url: app.source,
        audioURL: app.audioSource,
        model: mlx ? "mlx" : "qwen3-asr",
      },
      null,
      controller.signal,
    )
      .then(({ captions, seconds, final: end }) => {
        if (
          !valid() ||
          controller.signal.aborted ||
          before !== detail.lines ||
          app.task?.detail === detail
        )
          return;
        until = start + seconds;
        final = end || !seconds;
        const added = parseCaptions(captions)
          .filter((c) => c.t < seconds)
          .map((c) => ({
            ...c,
            t: start + c.t,
            end: Math.min(until, start + (c.end ?? seconds)),
          }));
        if (!added.length) return;
        preview = [...before, ...added];
        previewLines.add(preview);
        detail.lines = preview;
        highlight();
        publish();
      })
      .catch((err) => {
        if (!controller.signal.aborted) fail(err);
      })
      .finally(() => {
        if (request === controller) {
          request = undefined;
          if (valid()) wake();
        }
      });
    return "";
  }

  // Only translate upcoming lines. A seek can displace work immediately even
  // on a multi-hour video. Normal "translate transcript" remains independent.
  function translate(upcoming: Cue[], seek: boolean) {
    if (seek) {
      translating?.abort();
      translating = undefined;
    }
    const task = app.task;
    if (translating || (task?.queue && task.lines === detail.lines)) return;
    // Start the first sentence immediately. Subsequent local batches can
    // overlap speech generation while staying inside the ten-cue window.
    const limit = mlx || !upcoming[0]?.zh ? 1 : playbackBufferSize;
    const batch = upcoming
      .filter(
        (c) =>
          !c.zh && !skipped.has(c) && (mlx || supportsLocalCaption(c.text)),
      )
      .slice(0, limit);
    if (!batch.length) return;
    const controller = (translating = new AbortController());
    const { signal } = controller;
    const english = batch.filter((c) => needsEnglishTranslation(c.text));
    const texts = english.map((c) => c.text);
    const work = !texts.length
      ? Promise.resolve([])
      : mlx
        ? api("liveTranslate", { text: texts[0] }, null, signal).then((t) => [
            t,
          ])
        : localTranslate(texts, signal);
    work
      .then((values) => {
        if (!valid() || signal.aborted || !detail.lines.includes(batch[0]))
          return;
        if (values.length !== texts.length)
          throw Error("本地翻译未返回完整译文");
        for (const line of batch) {
          const i = english.indexOf(line);
          const value = i < 0 ? line.text : values[i].trim();
          if (!value || brokenTranslation(value)) skipped.add(line);
          else line.zh ||= value;
        }
        if (detail.lines !== preview) saver.schedule();
        publish();
      })
      .catch((err) => {
        if (!signal.aborted) fail(err);
      })
      .finally(() => {
        if (controller === translating) {
          translating = undefined;
          if (valid()) wake();
        }
      });
  }
  return {
    update,
    translate,
    dispose() {
      closed = true;
      saver.flush();
      clear();
      translating?.abort();
      if (token) void api("cancel", { key: token }).catch(() => {});
    },
  };
}
