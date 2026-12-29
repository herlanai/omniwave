import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { localTranslate } from "@/lib/local-translation";
import { parseCaptions } from "@/lib/captions";
import { app, db, saveDetail } from "@/lib/state";
import { startRollingTranslation } from "@/lib/rolling-translation";
import { bindPlayer, media, clockChanged } from "@/lib/player";
import {
  setOriginalVolume,
  startDubbing,
  voiceWindow,
  voiceSpeed,
} from "@/lib/dubbing";
import { runSubtitleTask, stopSubtitleTask } from "@/lib/subtitles";
import type { Detail } from "@/lib/types";

vi.mock("@/lib/local-translation", () => ({
  localTranslate: vi.fn(async (texts: string[]) =>
    texts.map((t) => "译：" + t),
  ),
}));
const calls: string[] = [];
let detail: Detail;
let speaker: HTMLAudioElement;
beforeEach(() => {
  calls.length = 0;
  vi.useFakeTimers();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    Object.defineProperty(this, "paused", { configurable: true, value: true });
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(
    async function (this: HTMLMediaElement) {
      Object.defineProperty(this, "paused", {
        configurable: true,
        value: false,
      });
    },
  );
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.stubGlobal(
    "Audio",
    class {
      constructor() {
        speaker = document.createElement("audio");
        Object.defineProperties(speaker, {
          duration: { value: 2 },
          readyState: { value: 4 },
        });
        return speaker;
      }
    },
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, options: RequestInit) => {
      calls.push(url);
      if (url === "/api/narrate") return new Response("audio");
      if (url === "/api/asrInfo")
        return Response.json({ engine: true, ready: true });
      if (url === "/api/liveTranslate") return Response.json("你好");
      if (url === "/api/liveWindow") {
        const req = JSON.parse(String(options.body));
        expect(req.base).toBeUndefined();
        expect(req.model).toBe("qwen3-asr");
        return Response.json({
          seconds: 15,
          final: false,
          captions: "1\n00:00:00,000 --> 00:00:03,000\nHello\n\n",
        });
      }
      if (url !== "/api/save") throw Error("Unexpected request: " + url);
      return Response.json(null);
    }),
  );
  let id = 0;
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = vi.fn(() => "blob:" + ++id);
      static revokeObjectURL = vi.fn();
    },
  );
  document.body.innerHTML =
    '<video id="media"></video><video id="picture"></video>';
  bindPlayer();
  Object.defineProperties(media, {
    paused: { value: false, configurable: true },
    readyState: { value: 4 },
  });
  detail = {
    lines: [
      { t: 0, end: 2, text: "hello", zh: "你好" },
      { t: 3, end: 6, text: "world", zh: "世界" },
    ],
    chat: [],
    guide: "",
    essay: "",
  };
  Object.assign(app, {
    current: { Title: "Sample", URL: "video" },
    detail,
    source: "url",
    loadingCaptions: false,
    playbackError: "",
    task: null,
    rolling: false,
  });
  Object.assign(db, {
    dub: true,
    mix: false,
    mlx: false,
    translator: "Google",
    engine: "cloud",
    autoZh: false,
  });
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  db.dub = false;
});
test("dubbing follows pause and seek, avoids duplicate narration, restores sound and cleans clips", async () => {
  const dispose = startDubbing(detail);
  await vi.advanceTimersByTimeAsync(250);
  expect(calls).toEqual(["/api/narrate", "/api/narrate"]);
  expect(media.muted).toBe(true);
  expect(speaker.paused).toBe(false);
  expect(speaker.playbackRate).toBe(1.2);
  expect(speaker.preservesPitch).toBe(true);
  expect(media.playbackRate).toBe(1);
  const first = speaker.src;
  media.pause();
  await vi.advanceTimersByTimeAsync(100);
  expect(speaker.paused).toBe(true);
  expect(media.muted).toBe(false);
  media.currentTime = 3.2;
  await media.play();
  await vi.advanceTimersByTimeAsync(100);
  expect(speaker.src).not.toBe(first);
  expect(speaker.paused).toBe(false);
  expect(media.muted).toBe(true);
  dispose();
  expect(media.muted).toBe(false);
  expect(speaker.paused).toBe(true);
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
});
test("automatic dubbing waits for source subtitles and uses only local ASR and translation", async () => {
  detail.lines = [];
  app.loadingCaptions = true;
  const dispose = startDubbing(detail);
  await vi.advanceTimersByTimeAsync(300);
  expect(calls).toEqual([]);
  app.loadingCaptions = false;
  await vi.advanceTimersByTimeAsync(450);
  // One cue per slice. Keep reading until all ten are ready, even paused.
  expect(calls.filter((c) => c === "/api/liveWindow")).toHaveLength(10);
  expect(calls).not.toContain("/api/translate");
  expect(detail.lines.filter((c) => c.zh)).toHaveLength(10);
  expect(calls.indexOf("/api/narrate")).toBeLessThan(
    calls.indexOf("/api/liveWindow", calls.indexOf("/api/liveWindow") + 1),
  );
  expect(detail.lines[0].zh).toBe("译：Hello");
  expect(media.muted).toBe(true);
  dispose();
});
test("dubbing speaks embedded Chinese and skips corrupt output without blocking later cues", async () => {
  detail.lines = parseCaptions(
    "00:00.000 --> 00:02.000\nHello\n你好\n\n00:02.000 --> 00:04.000\nNext\n\n00:04.000 --> 00:06.000\nLast",
  );
  vi.mocked(localTranslate).mockResolvedValueOnce(["坏���", "最后"]);
  const dispose = startDubbing(detail);
  await vi.advanceTimersByTimeAsync(500);
  expect(vi.mocked(localTranslate).mock.calls.map(([texts]) => texts)).toEqual([
    ["Next", "Last"],
  ]);
  const spoken = vi
    .mocked(fetch)
    .mock.calls.filter(([url]) => url === "/api/narrate")
    .map(([, opts]) => JSON.parse(String(opts?.body)).text);
  expect(spoken).toEqual(["你好", "最后"]);
  expect(detail.lines[1].zh).toBeUndefined();
  dispose();
});

test("rolling translation skips bad results without looping or saving them", async () => {
  db.dub = false;
  db.translator = "local";
  app.rolling = true;
  detail.lines = [
    { t: 0, text: "Good" },
    { t: 1, text: "Bad" },
  ];
  vi.mocked(localTranslate).mockResolvedValueOnce(["好", "乱码���"]);
  const dispose = startRollingTranslation(detail);
  await vi.advanceTimersByTimeAsync(1500);
  expect(localTranslate).toHaveBeenCalledTimes(1);
  expect(detail.lines.map((c) => c.zh)).toEqual(["好", undefined]);
  dispose();
});

test("standalone local translation prefers the playhead and reuses existing Chinese", async () => {
  db.dub = false;
  db.translator = "local";
  detail.lines = Array.from({ length: 14 }, (_, i) => ({
    t: i,
    text: "line " + i,
  }));
  detail.lines.push(
    { t: 14, text: "line 8" },
    { t: 15, text: "already", zh: "已有译文" },
  );
  media.currentTime = 9;
  await runSubtitleTask(false);
  expect(vi.mocked(localTranslate).mock.calls[0][0][0]).toBe("line 8");
  expect(detail.lines[14].zh).toBe("译：line 8");
  expect(detail.lines[15].zh).toBe("已有译文");
  expect(calls.every((c) => c === "/api/save")).toBe(true);
});
test("during gaps the next clips are prepared without speaking early", () => {
  expect(voiceWindow(detail.lines, 2.2)).toEqual({
    index: -1,
    next: [detail.lines[1]],
  });
  expect(voiceWindow(detail.lines, 8).next).toEqual([]);
});
test("translated speech follows playback speed and only speeds up further to fit long cues", () => {
  expect(voiceSpeed(1, 2, 1)).toBe(1.2);
  expect(voiceSpeed(1, 2, 1.5)).toBeCloseTo(1.8);
  expect(voiceSpeed(3, 2, 1)).toBe(1.5);
  expect(voiceSpeed(4, 0.2, 2)).toBe(2.5);
});
test("mix ducks the original, respects volume changes and restores on exit", async () => {
  db.mix = true;
  media.volume = 0.7;
  const dispose = startDubbing(detail);
  await vi.advanceTimersByTimeAsync(300);
  expect(media.muted).toBe(false);
  expect(media.volume).toBeCloseTo(0.7 * 0.18);
  expect(speaker.volume).toBeCloseTo(0.7);
  expect(speaker.playbackRate).toBe(1.2);
  expect(media.playbackRate).toBe(1);
  setOriginalVolume(0.5);
  await vi.advanceTimersByTimeAsync(110);
  expect(speaker.volume).toBeCloseTo(0.5);
  expect(media.volume).toBeCloseTo(0.09);
  dispose();
  expect(media.volume).toBe(0.5);
});
test("seeking cancels stale windows and never saves a partial transcript", async () => {
  detail.lines = [];
  let resolve!: (r: Response) => void;
  let oldSignal: AbortSignal | undefined;
  const stub = vi.mocked(fetch);
  const previous = stub.getMockImplementation()!;
  stub.mockImplementation(async (url, init) => {
    if (url === "/api/liveWindow" && !oldSignal) {
      oldSignal = init?.signal ?? undefined;
      return new Promise<Response>((r) => {
        resolve = r;
      });
    }
    return previous(url, init);
  });
  media.currentTime = 100;
  const dispose = startDubbing(detail);
  await vi.advanceTimersByTimeAsync(200);
  media.currentTime = 720;
  await vi.advanceTimersByTimeAsync(400);
  expect(oldSignal?.aborted).toBe(true);
  resolve(
    Response.json({
      captions: "1\n00:00:01,000 --> 00:00:02,000\nStale",
      seconds: 15,
    }),
  );
  await vi.advanceTimersByTimeAsync(200);
  expect(detail.lines.map((l) => l.t)).toEqual(
    Array.from({ length: 10 }, (_, i) => 720 + i * 15),
  );
  await saveDetail("video", detail);
  const save = stub.mock.calls
    .slice()
    .reverse()
    .find(([url]) => url === "/api/save");
  expect(JSON.parse(String(save![1]?.body)).data.lines).toEqual([]);
  dispose();
  expect(detail.lines).toEqual([]);
});
test("MLX reuses source subtitles, translates nearby cues and sends narration locally", async () => {
  db.mlx = true;
  detail.lines = [{ t: 0, end: 3, text: "hello" }];
  const dispose = startDubbing(detail);
  await vi.advanceTimersByTimeAsync(400);
  expect(calls).toContain("/api/liveTranslate");
  expect(calls).not.toContain("/api/liveWindow");
  expect(localTranslate).not.toHaveBeenCalled();
  const req = vi
    .mocked(fetch)
    .mock.calls.find(([url]) => url === "/api/narrate");
  expect(JSON.parse(String(req![1]?.body))).toEqual({
    text: "你好",
    model: "mlx",
  });
  dispose();
});

test("live capture fills sparse slices early and stops at the end of the track", async () => {
  detail.lines = [];
  media.currentTime = 10;
  Object.defineProperty(media, "duration", { value: 36, configurable: true });
  const dispose = startDubbing(detail);
  const windows = () =>
    vi
      .mocked(fetch)
      .mock.calls.filter(([url]) => url === "/api/liveWindow")
      .map(([, q]) => JSON.parse(String(q!.body)).start);
  await vi.advanceTimersByTimeAsync(1000);
  expect(windows()).toEqual([10, 25]);
  media.currentTime = 14;
  await vi.advanceTimersByTimeAsync(700);
  expect(windows()).toEqual([10, 25]);
  media.currentTime = 34;
  await vi.advanceTimersByTimeAsync(700);
  expect(windows()).toEqual([10, 25]);
  detail.lines = [{ t: 1, text: "Imported", zh: "导入" }];
  await vi.advanceTimersByTimeAsync(150);
  dispose();
  expect(detail.lines[0].text).toBe("Imported");
});
test("applying a different voice regenerates the buffered speech without recognizing again", async () => {
  db.voices = { light: "Tingting", mlx: "Vivian" };
  const dispose = startDubbing(detail);
  try {
    await vi.advanceTimersByTimeAsync(200);
    const first = speaker.src;
    db.voices.light = "zh_TW:Meijia";
    await vi.advanceTimersByTimeAsync(200);
    const requests = vi
      .mocked(fetch)
      .mock.calls.filter(([url]) => url === "/api/narrate")
      .map(([, opts]) => JSON.parse(String(opts!.body)).voice);
    expect(requests).toEqual([
      "Tingting",
      "Tingting",
      "zh_TW:Meijia",
      "zh_TW:Meijia",
    ]);
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
    expect(speaker.src).not.toBe(first);
    expect(calls).not.toContain("/api/liveWindow");
  } finally {
    dispose();
    delete db.voices;
  }
});

function transcript(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    t: i * 2,
    end: i * 2 + 2,
    text: "line " + i,
  }));
}
test("a prepared first cue plays while the other nine are still translating", async () => {
  detail.lines = transcript(80);
  let complete!: (v: string[]) => void;
  vi.mocked(localTranslate)
    .mockResolvedValueOnce(["第一句"])
    .mockImplementationOnce(
      () =>
        new Promise((r) => {
          complete = r;
        }),
    );
  const dispose = startDubbing(detail);
  await vi.advanceTimersByTimeAsync(100);
  expect(speaker.paused).toBe(false);
  expect(detail.lines.filter((c) => c.zh)).toHaveLength(1);
  expect(calls.filter((c) => c === "/api/narrate")).toHaveLength(1);
  complete(["二", "三", "四", "五", "六", "七", "八", "九", "十"]);
  await vi.advanceTimersByTimeAsync(100);
  expect(detail.lines.filter((c) => c.zh)).toHaveLength(10);
  expect(calls.filter((c) => c === "/api/narrate")).toHaveLength(10);
  media.pause();
  await vi.advanceTimersByTimeAsync(4000);
  expect(detail.lines[10].zh).toBeUndefined();
  expect(calls.filter((c) => c === "/api/save")).toHaveLength(1);
  media.currentTime = 2.01;
  await media.play();
  clockChanged();
  await vi.advanceTimersByTimeAsync(100);
  expect(detail.lines[10].zh).toBe("译：line 10");
  expect(detail.lines[11].zh).toBeUndefined();
  expect(calls.filter((c) => c === "/api/narrate")).toHaveLength(11);
  dispose();
});
test("MLX starts at the current cue and ignores a late translation after seeking", async () => {
  detail.lines = transcript(100);
  db.mlx = true;
  media.currentTime = 22;
  let resolve!: (r: Response) => void;
  let signal: AbortSignal | undefined;
  const stub = vi.mocked(fetch);
  const old = stub.getMockImplementation()!;
  stub.mockImplementation(async (url, opts) => {
    if (url === "/api/liveTranslate") {
      if (!signal) {
        signal = opts?.signal ?? undefined;
        return new Promise<Response>((r) => {
          resolve = r;
        });
      }
      return Response.json("译：" + JSON.parse(String(opts?.body)).text);
    }
    return old(url, opts);
  });
  const dispose = startDubbing(detail);
  media.currentTime = 120;
  clockChanged();
  await vi.advanceTimersByTimeAsync(100);
  expect(signal?.aborted).toBe(true);
  resolve(Response.json("过期"));
  await vi.advanceTimersByTimeAsync(100);
  expect(detail.lines.filter((c) => c.zh).map((c) => c.t)).toEqual(
    detail.lines.slice(60, 70).map((c) => c.t),
  );
  expect(calls.filter((c) => c === "/api/narrate")).toHaveLength(10);
  dispose();
});
test("subtitle-only playback follows the playhead, reuses existing translations and stops on cleanup", async () => {
  app.rolling = true;
  db.dub = false;
  db.translator = "local";
  detail.lines = transcript(100);
  detail.lines[20].zh = "已有译文";
  media.currentTime = 40;
  const dispose = startRollingTranslation(detail);
  await vi.advanceTimersByTimeAsync(100);
  expect(detail.lines[20].zh).toBe("已有译文");
  expect(detail.lines.filter((c) => c.zh)).toEqual(detail.lines.slice(20, 30));
  expect(calls).not.toContain("/api/narrate");
  media.currentTime = 43;
  clockChanged();
  await vi.advanceTimersByTimeAsync(100);
  expect(detail.lines[30].zh).toBe("译：line 30");
  expect(detail.lines[31].zh).toBeUndefined();
  media.currentTime = 198;
  clockChanged();
  await vi.advanceTimersByTimeAsync(100);
  expect(detail.lines[99].zh).toBe("译：line 99");
  dispose();
  media.currentTime = 0;
  clockChanged();
  await vi.advanceTimersByTimeAsync(100);
  expect(detail.lines[0].zh).toBeUndefined();
});
test("silence is bounded instead of transcribing an entire quiet recording", async () => {
  detail.lines = [];
  const stub = vi.mocked(fetch);
  const old = stub.getMockImplementation()!;
  const starts: number[] = [];
  stub.mockImplementation(async (url, opts) => {
    if (url === "/api/liveWindow") {
      starts.push(JSON.parse(String(opts?.body)).start);
      return Response.json({ captions: "", seconds: 15, final: false });
    }
    return old(url, opts);
  });
  const dispose = startDubbing(detail);
  await vi.advanceTimersByTimeAsync(5000);
  expect(starts).toEqual([0, 15]);
  expect(calls).not.toContain("/api/narrate");
  dispose();
});

test("Mili uses the selected offline voice for Chinese playback without the system narrator", async () => {
  const messages: unknown[] = [];
  const terminate = vi.fn();
  vi.stubGlobal(
    "Worker",
    class {
      terminate = terminate;
      onmessage!: (event: unknown) => void;
      postMessage(data: { id: number }) {
        messages.push(data);
        Promise.resolve().then(() =>
          this.onmessage({
            data: { id: data.id, audio: new ArrayBuffer(1024) },
          }),
        );
      }
    },
  );
  db.mili = true;
  db.voices = { mili: "luchuan" };
  detail.lines = [{ t: 0, end: 5, text: "Hello", zh: "你好" }];
  const dispose = startDubbing(detail);
  try {
    await vi.advanceTimersByTimeAsync(400);
    expect(messages).toEqual([
      expect.objectContaining({ text: "你好", voice: "luchuan" }),
    ]);
    expect(calls).not.toContain("/api/narrate");
    expect(speaker.paused).toBe(false);
  } finally {
    dispose();
    delete db.mili;
    delete db.voices;
    await vi.advanceTimersByTimeAsync(61000);
  }
  expect(terminate).toHaveBeenCalled();
});

test("429 keeps rolling English subtitles running locally across seeks until Retry-After expires", async () => {
  app.rolling = true;
  db.dub = false;
  db.translator = "Google";
  detail.lines = transcript(100);
  const online = vi
    .fn()
    .mockResolvedValueOnce(
      new Response("Too Many Requests", {
        status: 429,
        headers: { "Retry-After": "90" },
      }),
    )
    .mockImplementation(async (_url, opts) =>
      Response.json(
        JSON.parse(opts.body)
          .text.split("\n")
          .map((s: string) => "在线" + s)
          .join("\n"),
      ),
    );
  const original = fetch;
  vi.stubGlobal("fetch", (url: string, opts: RequestInit) =>
    url === "/api/translate" ? online(url, opts) : original(url, opts),
  );
  const dispose = startRollingTranslation(detail);
  try {
    await vi.advanceTimersByTimeAsync(100);
    expect(app.rolling).toBe(true);
    expect(detail.lines[0].zh).toBe("译：line 0");
    await vi.advanceTimersByTimeAsync(65000);
    media.currentTime = 40;
    clockChanged();
    await vi.advanceTimersByTimeAsync(100);
    expect(detail.lines[20].zh).toBe("译：line 20");
    expect(online).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(26000);
    media.currentTime = 80;
    clockChanged();
    await vi.advanceTimersByTimeAsync(100);
    expect(detail.lines[40].zh).toBe("在线line 40");
    expect(online).toHaveBeenCalledTimes(2);
    expect(db.translator).toBe("Google");
  } finally {
    dispose();
    app.rolling = false;
  }
});

test("canceling a rate-limited AI translation ignores late local results and resumes offline", async () => {
  db.dub = false;
  db.translator = "AI";
  detail.lines = transcript(30);
  detail.lines[1].zh = "已有译文";
  detail.lines[2].text = "こんにちは";
  const original = fetch;
  const ai = vi.fn(async () => new Response("", { status: 429 }));
  vi.stubGlobal("fetch", (url: string, opts: RequestInit) =>
    url === "/api/translateAI" ? ai() : original(url, opts),
  );
  vi.mocked(localTranslate).mockImplementationOnce(async (texts) => {
    stopSubtitleTask();
    return texts.map(() => "过期");
  });
  await runSubtitleTask(false);
  expect(detail.lines.filter((c) => c.zh).map((c) => c.zh)).toEqual([
    "已有译文",
  ]);
  expect(localTranslate).toHaveBeenCalledTimes(1);

  await runSubtitleTask(false);
  expect(ai).toHaveBeenCalledTimes(1);
  expect(calls).not.toContain("/api/translate");
  expect(db.translator).toBe("AI");
  expect(detail.lines[0].zh).toBe("译：line 0");
  expect(detail.lines[1].zh).toBe("已有译文");
  expect(detail.lines[2].zh).toBeUndefined();
  expect(detail.lines[29].zh).toBe("译：line 29");
});
