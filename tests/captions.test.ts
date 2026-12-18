import { test } from "vitest";
import assert from "node:assert/strict";
import {
  seconds,
  parseCaptions,
  normalizeCaptions,
  stamp,
  activeCue,
  exportCaptions,
} from "@/lib/captions";

test("preserve bilingual VTT, SRT and inline captions without translating them again", () => {
  for (const separator of ["\n", " "]) {
    const raw =
      "WEBVTT\n\n00:16.646 --> 00:18.166\nMy big interest right now," +
      separator +
      "我現在最感興趣的，";
    const lines = [
      {
        t: 16.646,
        end: 18.166,
        text: "My big interest right now,",
        zh: "我現在最感興趣的，",
      },
    ];
    assert.deepEqual(parseCaptions(raw), lines);
    assert.deepEqual(
      parseCaptions(exportCaptions(lines, "srt", "双语")),
      lines,
    );
  }
});

test("repair flattened bilingual caches once and drop broken English translations only", () => {
  const lines = [
    {
      t: 0,
      text: "My big interest right now, 我現在最感興趣的，",
      zh: "我现在的兴趣�".repeat(10),
    },
    { t: 1, text: "I think you would 我想你會的", zh: "我想你会的 我" },
    { t: 2, text: "It works. AI 可以工作。" },
    { t: 3, text: "Hello", zh: "你好" },
    { t: 4, text: "Retry", zh: "久".repeat(50) },
  ];
  assert.equal(normalizeCaptions(lines), true);
  assert.deepEqual(lines, [
    { t: 0, text: "My big interest right now,", zh: "我現在最感興趣的，" },
    { t: 1, text: "I think you would", zh: "我想你會的" },
    { t: 2, text: "It works.", zh: "AI 可以工作。" },
    { t: 3, text: "Hello", zh: "你好" },
    { t: 4, text: "Retry" },
  ]);
  assert.equal(normalizeCaptions(lines), false);
});

test("ordinary mixed speech and explicit translations survive normalization", () => {
  const lines = [
    { t: 0, text: "AI 技术发展很快" },
    { t: 1, text: "这是 OpenAI 的介绍" },
    { t: 2, text: "Let's learn 中文 today" },
    { t: 3, text: "Example. 例子", zh: "已有译文" },
  ];
  assert.deepEqual(parseCaptions(JSON.stringify(lines)), lines);
});
test("SRT timecode and markup", () => {
  assert.deepEqual(
    parseCaptions("1\r\n01:02:03,500 --> 01:02:04,100\r\n<i>Hello</i>"),
    [{ t: 3723.5, end: 3724.1, text: "Hello" }],
  );
  assert.equal(seconds("62:03"), 3723);
});
test("YouTube rolling lines", () => {
  assert.deepEqual(
    parseCaptions(
      "WEBVTT\n\n00:00.000 --> 00:02.000\nHi\n\n00:02.000 --> 00:03.000\nHi\nthere",
    ),
    [
      { t: 0, end: 2, text: "Hi" },
      { t: 2, end: 3, text: "there" },
    ],
  );
});
test("Podcast JSON and Whisper", () => {
  assert.deepEqual(
    parseCaptions(
      '{"segments":[{"startTime":3,"body":"B"},{"start":1,"text":"A"}]}',
    ),
    [
      { t: 1, text: "A" },
      { t: 3, text: "B" },
    ],
  );
});

test("repeat lines survive import and the overlay clears in silent gaps", () => {
  const lines = parseCaptions(
    "1\n00:00:00,000 --> 00:00:01,000\nYes\n\n2\n00:00:02,000 --> 00:00:03,000\nYes",
  );
  assert.equal(lines.length, 2);
  assert.deepEqual(
    [-0.1, 0, 1, 1.9, 2, 3].map((t) => activeCue(lines, t)),
    [-1, 0, -1, -1, 1, -1],
  );
});
test("all subtitle exports respect language and per-episode timing", () => {
  const lines = [
    { t: 1.25, end: 3, text: "Hello", zh: "你好" },
    { t: 5, end: 7, text: "World" },
  ];
  assert.equal(stamp(3599.9999, "vtt"), "01:00:00.000");
  assert.match(
    exportCaptions(lines, "srt", "双语", 0.25),
    /00:00:01,500 --> 00:00:03,250\nHello\n你好/,
  );
  assert.equal(exportCaptions(lines, "txt", "中文"), "你好\n");
  assert.equal(exportCaptions(lines, "txt", "原文"), "Hello\n\nWorld\n");
  assert.match(
    exportCaptions(lines, "ass", "双语"),
    /Dialogue: 0,0:00:01.25,0:00:03.00,.*Hello\\N你好/,
  );
  assert.equal(parseCaptions(exportCaptions(lines, "vtt", "原文", -2))[0].t, 0);
  assert.deepEqual(parseCaptions(exportCaptions(lines, "json", "双语")), lines);
});

test("single-slice CrispASR console cues retain their times", () => {
  assert.deepEqual(
    parseCaptions(
      "[00:00:00.000 --> 00:00:02.480]  Welcome.\n[00:00:02.480 --> 00:00:06.480]  Second line.\n",
    ),
    [
      { t: 0, end: 2.48, text: "Welcome." },
      { t: 2.48, end: 6.48, text: "Second line." },
    ],
  );
});
