import { api } from "./api";
import {
  activeCue,
  brokenTranslation,
  needsEnglishTranslation,
} from "./captions";
import { db, saveDetail } from "./state";
import { localTranslate } from "./local-translation";
import type { Detail, SubtitleTask } from "./types";
type Entry = { text: string; indices: number[]; t: number; zh?: string };
// One queue per episode. Feed it either an existing transcript or newly
// recognized lines. Requests always use the service selected at task start.
export function translationQueue(
  task: Pick<SubtitleTask, "lines" | "controller" | "translationError">,
  onUpdate: (indices: number[]) => void,
  playhead: () => number,
  localLimit = 4,
) {
  const { base, model, translator } = db;
  const local = db.dub || translator === "local";
  const aiMode = !local && translator === "AI";
  const pending: Entry[][] = [],
    seen = new Map<string, Entry>(),
    running = new Set<Promise<void>>();
  const signal = task.controller.signal;
  let stopped = false;

  function add(start: number) {
    if (signal.aborted || stopped) return;
    let batch: Entry[] = [],
      size = 0;
    const updated: number[] = [];
    for (let i = start; i < task.lines.length; i++) {
      const line = task.lines[i];
      if (line.zh) continue;
      const text = line.text.replace(/\s+/g, " ").trim();
      if (local && !needsEnglishTranslation(text)) {
        line.zh = text;
        updated.push(i);
        continue;
      }
      const existing = seen.get(text);
      if (existing) {
        if (existing.zh) {
          line.zh = existing.zh;
          updated.push(i);
        } else existing.indices.push(i);
        continue;
      }
      // Bound the encoded URL for Google and the prompt size for AI.
      const cost = aiMode ? text.length : encodeURIComponent(text).length + 3;
      if (
        batch.length &&
        (batch.length >= (local ? localLimit : aiMode ? 12 : 24) ||
          size + cost > (aiMode ? 1600 : 4800))
      ) {
        pending.push(batch);
        batch = [];
        size = 0;
      }
      const entry = { text, indices: [i], t: line.t };
      seen.set(text, entry);
      batch.push(entry);
      size += cost;
    }
    if (batch.length) pending.push(batch);
    if (updated.length) onUpdate(updated);
    pump();
  }

  async function send(batch: Entry[]) {
    const text = batch.map((x) => x.text).join("\n");
    if (local) {
      const results = await localTranslate(
        batch.map((x) => x.text),
        signal,
      );
      if (signal.aborted) return;
      if (results.length !== batch.length)
        throw Error("本地翻译未返回完整译文");
      apply(batch, results);
      return;
    }
    const result = aiMode
      ? await api(
          "translateAI",
          {
            base,
            model,
            text: "逐行翻译成简体中文，每行对应一条，只输出译文：\n" + text,
          },
          null,
          signal,
        )
      : await api("translate", { text }, null, signal);
    if (signal.aborted) return;
    const translations = result
      .trim()
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean);
    if (batch.length === 1 && result.trim())
      translations.splice(0, translations.length, result.trim());
    if (translations.length !== batch.length) {
      // Never attach a merged translation to the wrong timecode.
      if (batch.length === 1) throw Error("翻译服务返回空内容");
      const mid = Math.ceil(batch.length / 2);
      pending.unshift(batch.slice(0, mid), batch.slice(mid));
      return;
    }
    apply(batch, translations);
  }

  function apply(batch: Entry[], translations: string[]) {
    const updated: number[] = [];
    batch.forEach((entry, i) => {
      if (!translations[i] || brokenTranslation(translations[i])) return;
      entry.zh = translations[i];
      for (const n of entry.indices) {
        task.lines[n].zh = entry.zh;
        updated.push(n);
      }
    });
    onUpdate(updated);
  }

  function pump() {
    while (
      pending.length &&
      running.size < (local || aiMode ? 1 : 3) &&
      !signal.aborted &&
      !stopped
    ) {
      const time = playhead();
      const now = task.lines[activeCue(task.lines, time)]?.t ?? time;
      let i = pending.findIndex((batch) => batch.at(-1)!.t >= now);
      if (i < 0) i = 0;
      const [batch] = pending.splice(i, 1);
      const job = send(batch)
        .catch((err) => {
          stopped = true;
          if (!signal.aborted) task.translationError = err;
        })
        .finally(() => {
          running.delete(job);
          pump();
        });
      running.add(job);
    }
  }

  return {
    add,
    async finish() {
      while (running.size) await Promise.all(running);
    },
  };
}

// Coalesce updates during the initial fill instead of cloning a long
// transcript and writing it to disk once per model response.
export function translationSaver(key: string, detail: Detail) {
  let original: Detail["lines"];
  let timer: number | undefined;
  function flush() {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    if (detail.lines === original) void saveDetail(key, detail);
  }
  return {
    schedule() {
      original = detail.lines;
      if (timer === undefined) timer = window.setTimeout(flush, 1200);
    },
    flush,
  };
}
