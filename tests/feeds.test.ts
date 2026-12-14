import { test, expect, vi, afterEach } from "vitest";
import { concurrent, openFeed, refresh, search } from "@/lib/library";
import { pairVideos } from "@/lib/video-feeds";
import { app, db, history } from "@/lib/state";
import { client } from "@/lib/api";
import type { Feed } from "@/lib/types";

const audio = {
  URL: "https://example.org/1.mp3",
  Title: "#014 视频模型迎来大降价，AI 助理明年必有一战",
  Date: "2026-12-14",
};
const video = {
  URL: "https://www.youtube.com/watch?v=oyZv19yxzek",
  Title: "EP014 视频模型迎来大降价，AI 助理明年必有一战",
  Date: "2026-12-13",
  YouTube: true,
};
const show = (): Feed => ({
  Title: "节目",
  URL: "https://example.org/rss",
  Episodes: [{ ...audio }],
});

afterEach(() => {
  db.feeds = [];
  client.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
test("only unique title and date matches attach a video and preserve the podcast key", () => {
  const f = show();
  expect(pairVideos(f, [{ ...video, Date: "2026-09-11" }])).toBe(false);
  expect(pairVideos(f, [video, { ...video, URL: "another" }])).toBe(false);
  expect(pairVideos(f, [video])).toBe(true);
  expect(f.Episodes[0]).toMatchObject({
    ...audio,
    Video: true,
    YouTubeURL: video.URL,
  });
});
test("a slow first feed does not delay the seventh, and concurrency stays bounded", async () => {
  const started: number[] = [];
  let release!: () => void;
  const slow = new Promise<void>((resolve) => {
    release = resolve;
  });
  let active = 0,
    max = 0;
  const done = concurrent([1, 2, 3, 4, 5, 6, 7, 8], async (n) => {
    started.push(n);
    max = Math.max(max, ++active);
    await (n === 1 ? slow : Promise.resolve());
    active--;
  });
  await vi.waitFor(() => expect(started).toContain(8));
  expect(max).toBe(6);
  release();
  await done;
});
test("fresh subscriptions skip automatic refresh, manual refresh keeps the cache on HTTP 304", async () => {
  const feed = { ...show(), checkedAt: Date.now(), ETag: '"rev1"' };
  db.feeds = [feed];
  const request = vi.fn(async (url: string, options: RequestInit) => {
    if (url === "/api/feed") {
      expect(JSON.parse(String(options.body)).ETag).toBe(feed.ETag);
      return Response.json({ Unchanged: true });
    }
    return Response.json(null);
  });
  vi.stubGlobal("fetch", request);
  await refresh();
  expect(request).not.toHaveBeenCalled();
  await refresh(true);
  expect(
    request.mock.calls.filter(([url]) => url === "/api/feed"),
  ).toHaveLength(1);
  expect(feed.Episodes).toEqual([audio]);
});
test("new RSS shows a preview and does not navigate back when the archive arrives", async () => {
  vi.useFakeTimers();
  const full = { ...show(), Episodes: [audio, { ...audio, URL: "older" }] };
  let calls = 0;
  vi.stubGlobal("fetch", async () => {
    calls++;
    if (calls === 1) return Response.json("token", { status: 202 });
    if (calls === 2)
      return Response.json({ key: "token", preview: show() }, { status: 202 });
    return Response.json(full);
  });
  const loading = openFeed(show().URL);
  await vi.advanceTimersByTimeAsync(160);
  expect(history.location.state.feed?.Episodes).toHaveLength(1);
  expect(app.importStatus).toBeNull();
  history.push("/recent");
  await vi.advanceTimersByTimeAsync(300);
  await loading;
  expect(history.location.pathname).toBe("/recent");
});
test("shared Xiaoyuzhou text resolves to the public podcast page", async () => {
  const url = "https://www.xiaoyuzhoufm.com/podcast/648b0b641c48983391a63f98";
  db.feeds = [{ ...show(), URL: url }];
  await search("分享给你 " + url + "?from=app 点击查看", "podcast");
  expect(history.location.state.feed?.URL).toBe(url);
});
