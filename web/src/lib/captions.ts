import type { Cue } from "./types";

// A failed decoder can return a plausible prefix followed by replacement
// characters or a long run of the same token. Never speak or cache it.
export function brokenTranslation(value: string) {
  return /[\uFFFD\u0000]|(\p{Script=Han})\1{11,}/u.test(value);
}

// Do not save unsupported scripts as Chinese and block a later online translation.
export function supportsLocalCaption(text: string) {
  return /^[\p{Script=Han}\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]+$/u.test(
    text,
  );
}

export function needsEnglishTranslation(text: string) {
  return /[a-z]/i.test(text) && !/\p{Script=Han}/u.test(text);
}

// Older imports flattened English and Chinese VTT rows into one sentence.
// Keep a leading name or number with the Chinese when it follows punctuation.
function bilingualPair(text: string) {
  const start = text.search(/[\p{Script=Han}，。！？、「『《“（]/u);
  if (start < 1 || /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text))
    return;
  const prefix = text.slice(0, start);
  const named = prefix.match(/[.!?,:;]\s+(?:[A-Z0-9][\w-]*\s*){1,2}$/);
  const cut = named ? named.index! + 1 : prefix.lastIndexOf(" ");
  if (cut < 1) return;
  const original = text.slice(0, cut).trim();
  const chinese = text.slice(cut).trim();
  if (
    !/[a-z]/i.test(original) ||
    !/[\p{Script=Han}、]/u.test(chinese) ||
    brokenTranslation(chinese)
  )
    return;
  return { original, chinese };
}

export function normalizeCaptions(lines: Cue[]) {
  const pairs = lines.map((line) => bilingualPair(line.text));
  // Mid-sentence boundaries are ambiguous in ordinary code-switched speech.
  const bilingual =
    lines.length >= 3 &&
    pairs.filter(
      (pair) => pair && /[a-z]{2,}\s+[a-z]|[.!?,;:]$/i.test(pair.original),
    ).length >=
      lines.length * 0.6;
  // Other cues in a damaged bilingual track may contain truncated double
  // translations without a replacement character. Prefer the embedded track.
  const damagedTrack =
    bilingual && lines.some((line) => line.zh && brokenTranslation(line.zh));
  let changed = false;
  for (const [i, line] of lines.entries()) {
    if (line.zh && brokenTranslation(line.zh)) {
      delete line.zh;
      changed = true;
    }
    const pair = pairs[i];
    if (!pair || (line.zh && !damagedTrack)) continue;
    if (!bilingual && !/[.!?,:;]$/.test(pair.original)) continue;
    line.text = pair.original;
    line.zh = pair.chinese;
    changed = true;
  }
  return changed;
}

export function seconds(t: unknown) {
  return String(t)
    .replace(",", ".")
    .split(":")
    .reduce((v, x) => v * 60 + Number(x), 0);
}
export function parseCaptions(text: string) {
  const clean = (s: unknown) =>
    String(s || "")
      .replace(/<[^>]*>/g, "")
      .replace(/&amp;/g, "&")
      .replace(/&nbsp;/g, " ")
      .replace(/&#39;/g, "'")
      .trim();
  const lines: Cue[] = [];
  function add(t: unknown, end: unknown, raw: unknown, zh?: unknown) {
    const line: Cue = { t: seconds(t), text: clean(raw) };
    if (!isFinite(line.t) || line.t < 0 || !line.text) return;
    if (seconds(end) > line.t) line.end = seconds(end);
    if (zh) line.zh = clean(zh);
    lines.push(line);
  }
  if (/^\s*(?:\{|\[\s*[\]{])/.test(text)) {
    const json = JSON.parse(text);
    for (const x of json.segments || json)
      add(
        x.startTime ?? x.start ?? x.t,
        x.endTime ?? x.end,
        x.body || x.text,
        x.zh,
      );
  } else {
    let prev = "";
    // Single-slice CrispASR jobs can return console cues instead of SRT.
    const normalized = text
      .replace(/\r/g, "")
      .replace(
        /^[ \t]*\[(\d+:\d+:\d+[.,]\d+)\s*-->\s*(\d+:\d+:\d+[.,]\d+)\][ \t]*(.*)$/gm,
        "$1 --> $2\n$3\n",
      );
    for (const block of normalized.split(/\n\s*\n/)) {
      const m = block.match(
        /(\d+:\d+(?::\d+)?[.,]\d+)\s*-->\s*(\d+:\d+(?::\d+)?[.,]\d+)[^\n]*\n([\s\S]+)/,
      );
      if (!m) continue;
      const parts = m[3].split("\n").map(clean).filter(Boolean);
      if (parts.length > 1 && parts[0] === prev) parts.shift();
      if (parts.length) {
        prev = parts.at(-1)!;
        const split = parts.findIndex((part) => /\p{Script=Han}/u.test(part));
        if (
          split > 0 &&
          /[a-z]/i.test(parts[0]) &&
          !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(parts[split])
        ) {
          add(
            m[1],
            m[2],
            parts.slice(0, split).join(" "),
            parts.slice(split).join(" "),
          );
        } else add(m[1], m[2], parts.join(" "));
      }
    }
  }
  normalizeCaptions(lines);
  return lines.sort((a, b) => a.t - b.t);
}
export function cueEnd(lines: Cue[], i: number) {
  const line = lines[i];
  return line.end ?? lines[i + 1]?.t ?? line.t + 5;
}
function firstAfter(lines: Cue[], t: number) {
  let left = 0,
    right = lines.length;
  while (left < right) {
    const mid = (left + right) >> 1;
    if (lines[mid].t <= t) left = mid + 1;
    else right = mid;
  }
  return left;
}
export function activeCue(lines: Cue[], t: number) {
  const left = firstAfter(lines, t);
  return left && t < cueEnd(lines, left - 1) ? left - 1 : -1;
}

// Include the current cue, or the next unplayed cue in a gap.
export const playbackBufferSize = 10;
export function playbackWindow(lines: Cue[], t: number) {
  const after = firstAfter(lines, t);
  const index = after && t < cueEnd(lines, after - 1) ? after - 1 : -1;
  const start = index < 0 ? after : index;
  return { index, next: lines.slice(start, start + playbackBufferSize) };
}
export function stamp(t: number, format: string) {
  const units = format === "ass" ? 100 : 1000;
  const ticks = Math.max(0, Math.round(t * units)),
    s = Math.floor(ticks / units);
  return (
    [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
      .map((x, i) => String(x).padStart(format === "ass" && !i ? 1 : 2, "0"))
      .join(":") +
    (format === "srt" ? "," : ".") +
    String(ticks % units).padStart(units === 100 ? 2 : 3, "0")
  );
}
export function captionText(l: Cue, lang: string) {
  if (lang === "原文") return l.text;
  if (lang === "中文") return l.zh || "";
  return [l.text, l.zh].filter(Boolean).join("\n");
}
export function exportCaptions(
  lines: Cue[],
  format: string,
  lang: string,
  offset = 0,
) {
  const parts: unknown[] = [];
  lines.forEach((l, i) => {
    const text = captionText(l, lang);
    if (!text) return;
    const start = Math.max(0, l.t + offset),
      end = Math.max(start + 0.01, cueEnd(lines, i) + offset);
    const from = stamp(start, format),
      to = stamp(end, format);
    if (format === "txt") parts.push(text);
    else if (format === "json")
      parts.push({
        start,
        end,
        text: lang === "中文" ? l.zh : l.text,
        zh: lang === "双语" ? l.zh : undefined,
      });
    else if (format === "ass")
      parts.push(
        "Dialogue: 0," +
          from +
          "," +
          to +
          ",Default,,0,0,0,," +
          text.replace(/[{}]/g, "").replace(/\n/g, "\\N"),
      );
    else
      parts.push(
        (format === "srt" ? parts.length + 1 + "\n" : "") +
          from +
          " --> " +
          to +
          "\n" +
          text
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;"),
      );
  });
  if (!parts.length) return "";
  if (format === "json") return JSON.stringify(parts, null, 2);
  if (format === "ass")
    return (
      "[Script Info]\nScriptType: v4.00+\nPlayResX: 1280\nPlayResY: 720\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,36,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,0,2,30,30,30,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n" +
      parts.join("\n") +
      "\n"
    );
  return (format === "vtt" ? "WEBVTT\n\n" : "") + parts.join("\n\n") + "\n";
}
