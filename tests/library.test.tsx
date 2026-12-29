import { beforeEach, afterEach, test, expect, vi } from "vitest";
import {
  act,
  render,
  waitFor,
  screen,
  fireEvent,
  cleanup,
} from "@testing-library/react";
import { RouterProvider } from "@tanstack/react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { router } from "@/router";
import { app, db, history, initialize, save, saveDetail } from "@/lib/state";
import { Discovery } from "@/pages/discovery";
import { EpisodeBadges } from "@/components/episode-badges";
import { client } from "@/lib/api";
import { Dock, Footer } from "@/components/player";
import {
  play,
  bindPlayer,
  enqueue,
  media,
  picture,
  syncPicture,
} from "@/lib/player";
import {
  filtered,
  openFeed,
  refresh,
  subscribe,
  unsubscribe,
} from "@/lib/library";
import { parseList, outlineXML } from "@/lib/subscriptions";
import { techFeed, techShows } from "@/lib/catalog";
import type { Library } from "@/lib/types";

const episodes = Array.from({ length: 61 }, (_, i) => ({
  Title: "Test-" + (i + 1),
  URL: "url" + i,
  Video: true,
  Date: "2026-02-01",
}));
beforeEach(() => {
  let library: Library | undefined;
  db.feeds = techShows.map(techFeed);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, opts: RequestInit) => {
      const q = JSON.parse(String(opts.body));
      if (url === "/api/load")
        return Response.json((q.key === "library" && library) || null);
      if (url === "/api/save" && q.key === "library") library = q.data;
      if (url === "/api/captionStatus")
        return Response.json(
          Object.fromEntries(
            q.keys.map((key: string) => [key, key === "saved"]),
          ),
        );
      if (url === "/api/youtube")
        return Response.json({
          URL: "https://media.example/test",
          Caption: "https://captions.example/en.vtt",
        });
      if (url === "/api/captions")
        return Response.json(
          "WEBVTT\n\n00:00.000 --> 00:03.000\nFrom the feed\n",
        );
      if (url === "/api/feed")
        return Response.json({
          URL: q.url,
          Title: "AI Engineer",
          Episodes: episodes,
        });
      return Response.json(null);
    }),
  );
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
test("episode badges batch local checks, recognize feed captions and update after saving", async () => {
  const audio = { Title: "Audio", URL: "new" };
  render(
    <QueryClientProvider client={client}>
      <EpisodeBadges episode={audio} />
      <EpisodeBadges episode={{ ...audio, URL: "saved", YouTube: true }} />
      <EpisodeBadges
        episode={{
          ...audio,
          URL: "rss",
          Caption: "https://example.org/cc.vtt",
          YouTubeURL: "https://youtu.be/abcdefghijk",
        }}
      />
    </QueryClientProvider>,
  );
  await screen.findByText("暂无字幕");
  expect(screen.getAllByText("视频")).toHaveLength(2);
  expect(screen.getByText("音频")).toBeTruthy();
  expect(screen.getAllByText("有字幕")).toHaveLength(2);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(
    "/api/captionStatus",
    expect.objectContaining({
      body: JSON.stringify({ keys: ["new", "saved"] }),
    }),
  );
  await saveDetail(audio.URL, {
    lines: [{ t: 0, text: "Hello" }],
    chat: [],
    guide: "",
    essay: "",
  });
  await waitFor(() => expect(screen.getAllByText("有字幕")).toHaveLength(3));
});

test("downloaded audio keeps its own badge and video filter despite a matched online video", async () => {
  const episode = {
    Title: "Podcast",
    URL: "podcast.mp3",
    Video: true,
    YouTubeURL: "https://youtu.be/abcdefghijk",
  };
  db.offline[episode.URL] = { id: "fixture", episode, video: false };
  try {
    render(
      <QueryClientProvider client={client}>
        <EpisodeBadges episode={episode} offline />
      </QueryClientProvider>,
    );
    await screen.findByText("暂无字幕");
    expect(screen.getByText("音频")).toBeTruthy();
    expect(filtered([episode], "video", "", true)).toHaveLength(0);
    expect(filtered([episode], "video")).toHaveLength(1);
  } finally {
    delete db.offline[episode.URL];
  }
});

test("Discover and pasted legacy links open the same cached Radiolab episodes offline", async () => {
  const old = "https://feeds.wnyc.org/radiolab";
  const current = "https://feeds.simplecast.com/EmVW7VGp";
  db.feeds = [
    {
      Title: "Radiolab",
      URL: old,
      ETag: "stale",
      LastModified: "stale",
      checkedAt: Date.now(),
      Episodes: [{ Title: "Cached episode", URL: "https://example.org/1.mp3" }],
    },
    techFeed(techShows[0]),
  ];
  await save();
  await initialize();
  expect(db.feeds[0].URL).toBe(current);
  expect(db.feeds[0].ETag).toBeUndefined();
  expect(db.feeds[0].LastModified).toBeUndefined();
  expect(db.feeds[0].checkedAt).toBeUndefined();
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(Error("offline")));
  const previous = app.importStatus;
  try {
    render(<Discovery />);
    expect(screen.getByText("可直接浏览")).toBeTruthy();
    fireEvent.click(screen.getByText("Cached episode"));
    expect(history.location.state.feed?.URL).toBe(current);
    history.push("/discover");
    fireEvent.click(document.querySelector(".grid [data-n='1']")!);
    expect(history.location.state.feed?.Episodes[0].Title).toBe(
      "Cached episode",
    );
    history.push("/discover");
    await act(() => openFeed(old));
    expect(history.location.state.feed?.URL).toBe(current);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    app.importStatus = previous;
    history.push("/");
  }
});

test("new libraries get default shows only once, even after unsubscribing", async () => {
  await initialize();
  await refresh();
  expect(db.feeds).toHaveLength(8);
  expect(db.feeds[0].Episodes[0].Video).toBe(true);
  for (const f of db.feeds) unsubscribe(f.URL);
  await save();
  db.feeds = techShows.map(techFeed);
  await initialize();
  expect(db.feeds).toHaveLength(0);
  subscribe(techFeed(techShows[0]), false);
  subscribe(techFeed(techShows[0]), false);
  await refresh();
  expect(db.feeds).toHaveLength(1);
});
test("selected video filter and split tracks stay in sync", () => {
  expect(
    filtered(
      [
        { ...episodes[0], Video: false, YouTube: true },
        episodes[0],
        { ...episodes[0], Video: false },
      ],
      "video",
    ),
  ).toHaveLength(2);
  document.body.innerHTML =
    '<div id="dock"><video id="media"></video><video id="picture"></video></div>';
  bindPlayer();
  for (const el of [media, picture])
    Object.defineProperties(el, {
      readyState: { value: 4 },
      paused: { value: el === picture, writable: true },
    });
  const play = vi.spyOn(picture, "play").mockResolvedValue(),
    pause = vi.spyOn(picture, "pause").mockImplementation(() => {});
  media.currentTime = 42;
  media.playbackRate = 1.5;
  syncPicture();
  expect(picture.currentTime).toBe(42);
  expect(picture.playbackRate).toBe(1.5);
  expect(play).toHaveBeenCalled();
  Object.defineProperty(media, "paused", { value: true });
  syncPicture();
  expect(pause).toHaveBeenCalled();
  document.body.replaceChildren();
});
test("router renders discovery, filters, page two and keeps absolute playback index", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("推荐节目")).toBeTruthy();
  let time = 27;
  const clock = vi
    .spyOn(media, "currentTime", "get")
    .mockImplementation(() => (time += 0.001));
  fireEvent.timeUpdate(media);
  expect(document.querySelector("#pos")?.textContent).toBe("00:27");
  clock.mockRestore();
  fireEvent.click(document.querySelector('[data-a="discover"]')!);
  expect(await screen.findByText("科技精选")).toBeTruthy();
  expect(screen.getAllByText("The Daily").length).toBeGreaterThan(0);
  await waitFor(() => expect(db.feeds[0].Episodes.length).toBe(61));
  fireEvent.click(document.querySelector("#subs button")!);
  await waitFor(() =>
    expect(document.querySelectorAll(".item")).toHaveLength(60),
  );
  expect(document.querySelector("#view")!.textContent).toContain("Test-60");
  expect(document.querySelectorAll(".item .video-label")).toHaveLength(60);
  await waitFor(() => expect(screen.getAllByText("暂无字幕")).toHaveLength(60));
  expect(document.querySelector("#view")!.textContent).not.toContain("Test-61");
  fireEvent.click(document.querySelector('[data-a="page"]')!);
  await waitFor(() =>
    expect(
      document.querySelector('.item [data-a="play"][data-n="60"]')?.textContent,
    ).toContain("Test-61"),
  );
  fireEvent.change(document.querySelector("#libraryFilter")!, {
    target: { value: "finished" },
  });
  await waitFor(() =>
    expect(document.querySelectorAll(".item")).toHaveLength(0),
  );
});
test("list import deduplicates channels and ignores credentials", () => {
  const items = parseList(
    "channel,url,title\nx,https://www.youtube.com/@test,Name\ny,https://www.youtube.com/@test,Name\nz,https://a:b@example.com/,Secret",
  );
  expect(items).toEqual([
    { title: "Name", url: "https://www.youtube.com/@test" },
  ]);
  expect(
    parseList(
      '{"subscriptions":[{"url":"https://www.youtube.com/@test","name":"Name"}]}',
    ),
  ).toEqual(items);
  expect(
    outlineXML([{ Title: 'x"y', URL: "https://example.com/?x=1&y=2" }]),
  ).toMatch(/x&#34;y.*x=1&#38;y=2/);
});
test("enqueue keeps current item first and deduplicates", () => {
  app.current = episodes[0];
  app.queue = episodes.slice(0, 3);
  enqueue(episodes[2]);
  expect(app.queue.map((e) => e.URL)).toEqual(["url0", "url2", "url1"]);
});

test("embedded playback loads a returned VTT and retains its iframe across routes", async () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(document.querySelector("#query")).toBeTruthy());
  fireEvent.change(document.querySelector("#query")!, {
    target: { value: "https://youtu.be/abcdefghijk" },
  });
  fireEvent.submit(document.querySelector("#search")!);
  await waitFor(() =>
    expect(document.querySelector(".cue")?.textContent).toContain(
      "From the feed",
    ),
  );
  const frame = document.querySelector<HTMLIFrameElement>("#youtubeFrame");
  expect(frame?.hidden).toBe(false);
  const slider = screen.getByRole("slider", {
    name: "播放进度",
  }) as HTMLInputElement;
  const send = vi
    .spyOn(frame!.contentWindow!, "postMessage")
    .mockImplementation(() => {});
  function deliver(event: string, info?: unknown) {
    fireEvent(
      window,
      new MessageEvent("message", {
        source: frame!.contentWindow,
        origin: "https://www.youtube.com",
        data: JSON.stringify({ event, info }),
      }),
    );
  }
  const commands = () =>
    send.mock.calls.map(([data]) => JSON.parse(String(data)));
  const expand = document.querySelector('#dock [data-a="videoSize"]')!;
  const footerExpand = document.querySelector('footer [data-a="videoSize"]')!;
  expect(document.querySelectorAll("#dock .videoButtons button")).toHaveLength(
    1,
  );
  const speed = screen.getByRole("combobox", {
    name: "倍速",
  }) as HTMLSelectElement;
  const volume = screen.getByRole("slider", {
    name: "音量",
  }) as HTMLInputElement;
  expect(volume.disabled).toBe(true);
  deliver("onReady");
  deliver("initialDelivery", {
    duration: 3722,
    playerState: 1,
    currentTime: 1162,
    availablePlaybackRates: [0.5, 1, 1.5, 2],
    volume: 65,
    muted: false,
  });
  expect(volume.disabled).toBe(false);
  expect(volume.valueAsNumber).toBe(0.65);
  expect(speed.options).toHaveLength(4);
  fireEvent.change(speed, { target: { value: "1.5" } });
  expect(commands().at(-1)).toMatchObject({
    func: "setPlaybackRate",
    args: [1.5],
  });
  deliver("onPlaybackRateChange", 1.5);
  expect(speed.value).toBe("1.5");
  fireEvent.click(screen.getByTitle("静音"));
  expect(commands().at(-1).func).toBe("mute");
  expect(volume.valueAsNumber).toBe(0);
  fireEvent.input(volume, { target: { value: "0.42" } });
  expect(commands().slice(-2)).toMatchObject([
    { func: "setVolume", args: [42] },
    { func: "unMute" },
  ]);
  fireEvent.click(expand);
  expect(document.querySelector("#dock.wide")).toBeTruthy();
  fireEvent.click(footerExpand);
  expect(document.querySelector("#dock.wide")).toBeNull();
  fireEvent.click(footerExpand);
  expect(document.querySelector("#dock.wide")).toBeTruthy();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(document.querySelector("#dock.wide")).toBeNull();
  expect(document.querySelector("#total")?.textContent).toBe("1:02:02");
  expect(document.querySelector("#pos")?.textContent).toBe("19:22");
  expect(slider.valueAsNumber).toBeCloseTo((1162 / 3722) * 100, 2);
  fireEvent.click(document.querySelector("#toggle")!);
  expect(commands().at(-1).func).toBe("pauseVideo");
  deliver("onStateChange", 2);
  send.mockClear();
  fireEvent.input(slider, { target: { value: "25" } });
  expect(commands()).toEqual([
    expect.objectContaining({ func: "seekTo", args: [930.5, true] }),
  ]);
  expect(document.querySelector("#pos")?.textContent).toBe("15:30");
  fireEvent.click(document.querySelector('[data-a="fwd"]')!);
  expect(commands().at(-1).args).toEqual([945.5, true]);
  fireEvent.keyDown(slider, { key: "ArrowLeft", code: "ArrowLeft" });
  expect(commands().at(-1).args).toEqual([930.5, true]);
  fireEvent.click(document.querySelector("#toggle")!);
  expect(commands().at(-1).func).toBe("playVideo");
  fireEvent.click(document.querySelector('[data-a="home"]')!);
  await screen.findByText("推荐节目");
  expect(document.querySelector("#youtubeFrame")).toBe(frame);
  deliver("infoDelivery", { currentTime: 952, playerState: 1 });
  expect(document.querySelector("#pos")?.textContent).toBe("15:52");
  fireEvent.click(screen.getByTitle("关闭 YouTube 播放器"));
  expect(frame?.isConnected).toBe(false);
  expect(document.querySelector("#dock .videoButtons")).toBeTruthy();
  expect(document.querySelector(".youtube-tools")).toBeNull();
});

test("the footer offers 1.2× between 1× and 1.25× and keeps paused video at the same position when switching to direct playback", async () => {
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  const start = vi
    .spyOn(HTMLMediaElement.prototype, "play")
    .mockResolvedValue();
  render(
    <>
      <Dock />
      <Footer />
    </>,
  );
  const speed = screen.getByLabelText("倍速") as HTMLSelectElement;
  expect(Array.from(speed.options, (o) => o.text).join(" ")).toContain(
    "1× 1.2× 1.25×",
  );
  fireEvent.change(speed, { target: { value: "1.2" } });
  expect(media.playbackRate).toBe(1.2);
  expect(db.rate).toBe(1.2);
  const ep = {
    Title: "Talk",
    URL: "https://youtu.be/12345678901",
    YouTube: true,
  };
  const stream = {
    Title: "Talk",
    URL: "https://media.example/test.mp4",
    Video: true,
  };
  await act(() => play(ep, [ep], stream));
  const frame = document.querySelector<HTMLIFrameElement>("#youtubeFrame")!;
  const send = vi
    .spyOn(frame.contentWindow!, "postMessage")
    .mockImplementation(() => {});
  function deliver(event: string, info?: unknown) {
    fireEvent(
      window,
      new MessageEvent("message", {
        source: frame.contentWindow,
        origin: "https://www.youtube.com",
        data: JSON.stringify({ event, info }),
      }),
    );
  }
  deliver("onReady");
  deliver("initialDelivery", {
    availablePlaybackRates: [1, 1.2, 1.25],
    currentTime: 72,
    playerState: 2,
  });
  expect(JSON.parse(String(send.mock.calls.at(-1)?.[0]))).toMatchObject({
    func: "setPlaybackRate",
    args: [1.2],
  });
  expect(Array.from(speed.options, (o) => o.text)).toEqual([
    "1×",
    "1.2×",
    "1.25×",
  ]);
  deliver("infoDelivery", { availablePlaybackRates: [1, 1.25] });
  expect(Array.from(speed.options, (o) => o.text)).toEqual([
    "1×",
    "1.2× · 直连",
    "1.25×",
  ]);
  fireEvent.change(speed, { target: { value: "1.2" } });
  expect(frame.isConnected).toBe(false);
  expect(media.src).toBe(stream.URL);
  expect(media.playbackRate).toBe(1.2);
  fireEvent.loadedMetadata(media);
  expect(media.currentTime).toBe(72);
  expect(start).not.toHaveBeenCalled();
});

test("English subtitles default to offline and only migrate the old implicit Google preference", async () => {
  const old = {
    translator: db.translator,
    translatorChosen: db.translatorChosen,
  };
  try {
    await initialize();
    expect(db.translator).toBe("local");
    for (const [translator, translatorChosen, expected] of [
      ["Google", undefined, "local"],
      ["Google", true, "Google"],
      ["AI", undefined, "AI"],
      ["local", true, "local"],
      ["unknown", true, "local"],
    ] as const) {
      await save("library", { ...db, translator, translatorChosen });
      await initialize();
      expect(db.translator).toBe(expected);
    }
  } finally {
    Object.assign(db, old);
  }
});
