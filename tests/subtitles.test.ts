import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { app, db } from "@/lib/state";
import { runASR, runSubtitleTask, stopSubtitleTask } from "@/lib/subtitles";
import { api } from "@/lib/api";
import type { Cue, Detail } from "@/lib/types";
import { bindPlayer, media } from "@/lib/player";
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  api: vi.fn(),
}));
type Operation = (
  q: { text: string; audioURL?: string },
  progress: (key: string, stage: string, partial: string) => void,
) => unknown;
function player(ops: Record<string, Operation>, lines: Cue[] = []) {
  const writes: [string, Detail][] = [];
  Object.assign(app, {
    current: { URL: "episode", Title: "test" },
    detail: { lines, chat: [], guide: "", essay: "" },
    source: "video",
    audioSource: "small",
  });
  Object.assign(db, { autoZh: true, translator: "Google" });
  document.body.innerHTML = '<video id="media"></video>';
  bindPlayer();
  vi.mocked(api).mockImplementation(async (op, q, progress) => {
    if (op === "save") writes.push([q!.key!, q!.data as Detail]);
    return await ops[op]?.(
      { text: q?.text || "", audioURL: q?.audioURL },
      progress!,
    );
  });
  return { writes, media, db, runASR, runSubtitleTask, stopSubtitleTask };
}
const lines = (n: number): Cue[] =>
  Array.from({ length: n }, (_, i) => ({ t: i, text: "line " + i }));
const zh = ({ text }: { text: string }) =>
  text
    .split("\n")
    .map((x) => "译" + x)
    .join("\n");

test("large transcripts prioritize playback, bound concurrency and reuse work", async () => {
  const calls: string[] = [];
  let active = 0,
    peak = 0;
  const cues = lines(240);
  cues.push(
    { t: 240, text: "line 10" },
    { t: 241, text: "ignore", zh: "已译" },
  );
  const p = player(
    {
      async translate(q) {
        calls.push(q.text);
        peak = Math.max(++active, peak);
        await new Promise((r) => setImmediate(r));
        active--;
        return zh(q);
      },
    },
    cues,
  );
  p.media.currentTime = 78;
  await p.runSubtitleTask(false);
  assert.match(calls[0], /^line 72\n/);
  assert.equal(calls.length, 10);
  assert.equal(peak, 3);
  assert.ok(p.writes.length < 5);
  assert.ok(cues.every((l) => l.zh === "译" + l.text || l.zh === "已译"));
});

test("mismatched responses split only the affected batch and keep timing", async () => {
  const cues = lines(10);
  let calls = 0;
  const p = player(
    {
      translate(q) {
        return ++calls === 1 ? "merged" : zh(q);
      },
    },
    cues,
  );
  await p.runSubtitleTask(false);
  assert.equal(calls, 3);
  assert.ok(cues.every((l) => l.zh === "译" + l.text));
});

const first = "1\n00:00:00,000 --> 00:00:02,000\nOpening\n\n";
const final = first + "2\n00:00:02,000 --> 00:00:04,000\nClosing\n\n";
test("first translation precedes ASR completion, without duplicated lines or cross-episode writes", async () => {
  const next = { lines: [] };
  const p = player({
    async asr(q, progress) {
      assert.equal(q.audioURL, "small");
      progress("token", "recognize:50", first);
      await new Promise((r) => setImmediate(r));
      assert.equal(app.detail!.lines[0].zh, "译Opening");
      app.detail = { ...next, chat: [], guide: "", essay: "" };
      app.current = { URL: "next", Title: "next" };
      return final;
    },
    translate: zh,
  });
  await p.runASR(false);
  assert.deepEqual(next.lines, []);
  const [key, d] = p.writes.at(-1)!;
  assert.equal(key, "episode");
  assert.deepEqual(
    d.lines.map((x) => x.zh),
    ["译Opening", "译Closing"],
  );
});

test("cancel suppresses late translations and preserves original captions during regeneration", async () => {
  const cues = lines(1);
  const p = player(
    {
      async asr(q, progress) {
        progress("token", "recognize:50", first);
        await p.stopSubtitleTask();
        return final;
      },
      async translate(q) {
        await new Promise((r) => setImmediate(r));
        return zh(q);
      },
    },
    cues,
  );
  await p.runASR(false);
  assert.deepEqual(app.detail!.lines, lines(1));
  assert.equal(p.writes.length, 0);
});

test("AI never falls back to Google or sends more batches after cancellation", async () => {
  const cues = lines(42);
  let count = 0;
  const p = player(
    {
      translate() {
        assert.fail("external request");
      },
      async translateAI() {
        count++;
        await p.stopSubtitleTask();
        return "ignored";
      },
    },
    cues,
  );
  p.db.translator = "AI";
  await p.runSubtitleTask(false);
  assert.equal(count, 1);
  assert.deepEqual(cues, lines(42));
});

test("translation failure does not interrupt ASR or lose the final transcript", async () => {
  const p = player({
    async asr(q, progress) {
      progress("token", "recognize:50", first);
      await new Promise((r) => setImmediate(r));
      return final;
    },
    translate() {
      throw Error("rate limit");
    },
  });
  await p.runASR(false);
  assert.equal(p.writes.at(-1)![1].lines.length, 2);
  assert.equal(app.detail!.lines[1].text, "Closing");
});
