import { beforeEach, afterEach, test, expect, vi } from "vitest";
import { app, positions } from "@/lib/state";
import {
  closeYouTube,
  createFrame,
  embedYouTube,
  youtubeVideoID,
  youtubeSession,
} from "@/lib/youtube";
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(null)),
  );
  app.current = { Title: "Talk", URL: "episode" };
  positions.episode = 42;
  document.body.innerHTML =
    '<div id="dock"><video id="media"></video><video id="picture"></video><div id="host"></div></div>';
  createFrame(document.getElementById("host")!);
});
afterEach(() => {
  closeYouTube();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
function player() {
  const error = vi.fn(),
    ended = vi.fn();
  embedYouTube("abcdefghijk", error, vi.fn(), ended);
  const frame = document.querySelector("iframe")!;
  function emit(
    event: string,
    info?: unknown,
    override: MessageEventInit = {},
  ) {
    window.dispatchEvent(
      new MessageEvent("message", {
        source: frame.contentWindow,
        origin: "https://www.youtube.com",
        data: JSON.stringify({ event, info }),
        ...override,
      }),
    );
  }
  return { emit, error, frame, ended };
}
test("official iframe uses app origin and ignores foreign messages", () => {
  const { emit, error, frame } = player();
  const url = new URL(frame.src);
  expect(url.origin).toBe("https://www.youtube.com");
  expect(url.pathname).toBe("/embed/abcdefghijk");
  expect(url.searchParams.get("origin")).toBe(location.origin);
  expect(url.searchParams.get("start")).toBe("42");
  expect(url.searchParams.get("controls")).toBe("0");
  expect(url.searchParams.get("fs")).toBe("0");
  expect(url.searchParams.get("iv_load_policy")).toBe("3");
  expect(url.searchParams.get("rel")).toBe("0");
  emit("onError", 153, { origin: "https://example.org" });
  emit("onError", 153, { source: window });
  emit("onReady");
  vi.advanceTimersByTime(23000);
  emit("infoDelivery", { playerState: 1, currentTime: 58 });
  expect(positions.episode).toBe(58);
  closeYouTube();
  emit("onError", 101);
  expect(error).not.toHaveBeenCalled();
  expect(frame.isConnected).toBe(false);
});
test("unavailable or stalled embeds fall back, closing cancels", () => {
  const first = player();
  first.emit("onReady");
  first.emit("onError", 101);
  expect(first.error).toHaveBeenCalledWith(expect.stringContaining("101"));
  closeYouTube();
  const second = player();
  vi.advanceTimersByTime(23000);
  expect(second.error).toHaveBeenCalledWith(expect.stringContaining("超时"));
  closeYouTube();
  const third = player();
  closeYouTube();
  vi.advanceTimersByTime(23000);
  expect(third.error).not.toHaveBeenCalled();
});
test("check origin before extracting a video ID", () => {
  expect(youtubeVideoID("https://youtu.be/abcdefghijk?t=23")).toBe(
    "abcdefghijk",
  );
  expect(
    youtubeVideoID("https://youtube.com.example.com/watch?v=abcdefghijk"),
  ).toBeUndefined();
});
test("narration silences the iframe without losing the listener's volume", () => {
  const { emit, frame } = player();
  const sent = vi
    .spyOn(frame.contentWindow!, "postMessage")
    .mockImplementation(() => {});
  emit("onReady");
  emit("infoDelivery", { volume: 62, muted: false, playerState: 1 });
  const session = youtubeSession!;
  session.setNarrating(true);
  emit("infoDelivery", { volume: 0 });
  expect(session.volume).toBe(0.62);
  session.setVolume(0.43);
  emit("onStateChange", 3);
  expect(session.buffering).toBe(true);
  session.setNarrating(true, 0.18);
  emit("infoDelivery", { volume: 8 });
  expect(session.volume).toBe(0.43);
  session.setVolume(0.5);
  session.setNarrating(false);
  const levels = sent.mock.calls
    .map(([data]) => JSON.parse(String(data)))
    .filter((c) => c.func === "setVolume")
    .map((c) => c.args[0]);
  expect(levels).toEqual([0, 8, 9, 50]);
});

test("paused iframe seeks update the clock and a new session starts without stale duration", () => {
  const { emit } = player();
  emit("onReady");
  emit("infoDelivery", { duration: 3600, playerState: 2, currentTime: 90 });
  expect(youtubeSession?.duration).toBe(3600);
  expect(youtubeSession?.playing).toBe(false);
  emit("infoDelivery", { currentTime: 120 });
  expect(positions.episode).toBe(120);
  emit("infoDelivery", {
    duration: 88,
    currentTime: 81,
    videoData: { video_id: "different" },
  });
  expect(youtubeSession?.time).toBe(120);
  expect(youtubeSession?.duration).toBe(3600);
  youtubeSession?.seek(4000, false);
  expect(youtubeSession?.time).toBe(3600);
  youtubeSession?.seek(-15, false);
  expect(youtubeSession?.time).toBe(0);
  closeYouTube();
  player();
  expect(youtubeSession?.duration).toBe(0);
});
