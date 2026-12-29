import { api, TranslationLimit } from "./api";
import {
  activeCue,
  brokenTranslation,
  needsEnglishTranslation,
  supportsLocalCaption,
} from "./captions";
import { db, saveDetail, toast } from "./state";
import { localTranslate } from "./local-translation";
import type { Detail, SubtitleTask } from "./types";
type Entry = { text: string; indices: number[]; t: number; zh?: string };
// Rolling playback creates a new queue on every refill. Keep cooldowns across
// refills, seeks and episode changes, but never change the saved preference.
const cooldowns = new Map<string, number>();
function cooldownMs(value: string | null) {
  const delay =
    value && /^\d+$/.test(value)
      ? Number(value) * 1000
      : Date.parse(value ?? "") - Date.now();
  return Number.isFinite(delay) && delay > 0 ? delay : 60000;
}
// One queue per episode. Feed it either an existing transcript or newly
// recognized lines. Only local processing is permitted during a provider cooldown.
export function translationQueue(
  task: Pick<SubtitleTask, "lines" | "controller" | "translationError">,
  onUpdate: (indices: number[]) => void,
  playhead: () => number,
  localLimit = 4,
) {
  const { base, model, translator } = db;
  const local = db.dub || (translator !== "Google" && translator !== "AI");
  const aiMode = !local && translator === "AI";
  const provider = aiMode ? "AI:" + base : "Google";
  const pending: Entry[][] = [];
  const seen = new Map<string, Entry>();
  let running: Promise<void> | undefined;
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

  async function offline(batch: Entry[]) {
    // A rate-limited online batch can be larger than the local model's batch.
    for (let i = 0; i < batch.length; i += localLimit) {
      if (signal.aborted) return;
      const part = batch
        .slice(i, i + localLimit)
        .filter((entry) => supportsLocalCaption(entry.text));
      if (!part.length) continue;
      const english = part.filter((entry) =>
        needsEnglishTranslation(entry.text),
      );
      const values = english.length
        ? await localTranslate(
            english.map((entry) => entry.text),
            signal,
          )
        : [];
      if (signal.aborted) return;
      if (values.length !== english.length)
        throw Error("本地翻译未返回完整译文");
      let index = 0;
      apply(
        part,
        part.map((entry) =>
          needsEnglishTranslation(entry.text) ? values[index++] : entry.text,
        ),
      );
    }
  }

  async function send(batch: Entry[]) {
    if (local || (cooldowns.get(provider) ?? 0) > Date.now())
      return offline(batch);
    const text = batch.map((x) => x.text).join("\n");
    let result: string;
    try {
      result = aiMode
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
    } catch (err) {
      if (!(err instanceof TranslationLimit) || signal.aborted) throw err;
      cooldowns.set(provider, Date.now() + cooldownMs(err.retryAfter));
      toast((aiMode ? "AI" : "Google") + " 翻译暂时限流，已切换到本地英译中");
      return offline(batch);
    }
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
    if (!pending.length || running || signal.aborted || stopped) return;
    const time = playhead();
    const now = task.lines[activeCue(task.lines, time)]?.t ?? time;
    const i = pending.findIndex((batch) => batch.at(-1)!.t >= now);
    const [batch] = pending.splice(Math.max(0, i), 1);
    running = send(batch)
      .catch((err) => {
        stopped = true;
        if (!signal.aborted) task.translationError = err;
      })
      .finally(() => {
        running = undefined;
        pump();
      });
  }

  return {
    add,
    async finish() {
      while (running) await running;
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
