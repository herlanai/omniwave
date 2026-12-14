import { test } from "vitest";
import assert from "node:assert/strict";
import {
  seconds,
  parseCaptions,
  stamp,
  activeCue,
  exportCaptions,
} from "@/lib/captions";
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
