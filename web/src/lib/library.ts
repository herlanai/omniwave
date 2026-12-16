import { api, client, fetchFeed, resolveVideo } from "./api";
import {
  app,
  db,
  go,
  history,
  message,
  positions,
  publish,
  save,
  stats,
  toast,
  close,
} from "./state";
import { isVideo } from "./episode-status";
import { play } from "./player";
import { youtubeVideoID } from "./youtube";
import type { Episode, Feed } from "./types";
import { currentFeedURL, podcasts, type Card } from "./catalog";
import { pairVideos, videoList, videoSource } from "./video-feeds";

export const feedErrors = new Map<string, string>();
const pending = new Map<Feed, Promise<void>>();
export function loading(f: Feed) {
  return pending.has(f);
}

export async function concurrent<T>(
  list: T[],
  run: (item: T) => Promise<void>,
) {
  let index = 0;
  async function worker() {
    while (index < list.length) await run(list[index++]);
  }
  await Promise.all(Array.from({ length: Math.min(6, list.length) }, worker));
}

let dirty = false,
  persistTimer: number;
function persist() {
  clearTimeout(persistTimer);
  if (!dirty) return;
  dirty = false;
  return save();
}
function scheduleSave() {
  if (!dirty) persistTimer = window.setTimeout(persist, 400);
  dirty = true;
}

function merge(f: Feed, updated: Feed) {
  const previous = new Map(f.Episodes.map((e) => [e.URL, e]));
  const episodes = updated.Episodes.map((e) => {
    const old = previous.get(e.URL);
    previous.delete(e.URL);
    if (old?.YouTubeURL && !e.Video)
      return {
        ...e,
        Video: true,
        YouTubeURL: old.YouTubeURL,
        Image: old.Image,
      };
    return { ...e };
  });
  Object.assign(f, {
    ...updated,
    Stream: undefined,
    ETag: updated.ETag,
    LastModified: updated.LastModified,
    Episodes: [...episodes, ...previous.values()],
  });
}

function enrich(feed: Feed) {
  if (!videoSource(feed.URL)) return;
  void videoList(feed.URL)
    .then((videos) => {
      if (!pairVideos(feed, videos)) return;
      if (db.feeds.includes(feed)) scheduleSave();
      publish();
    })
    .catch(() => {
      /* The original podcast remains playable if YouTube is unavailable. */
    });
}

export function updateFeed(f: Feed) {
  if (!db.feeds.includes(f)) return openFeed(f.URL);
  if (pending.has(f)) return pending.get(f)!;
  const original = f;
  const url = f.URL;
  const task = fetchFeed(
    url,
    f,
    (first) => {
      if (!db.feeds.includes(f)) return;
      merge(f, first);
      publish();
    },
    0,
  )
    .then((updated) => {
      if (!db.feeds.includes(f)) return;
      if (updated !== f) {
        const existing = db.feeds.find((x) => x !== f && x.URL === updated.URL);
        if (existing) {
          merge(existing, f);
          merge(existing, updated);
          db.feeds = db.feeds.filter((x) => x !== f);
          f = existing;
        } else merge(f, updated);
      }
      f.checkedAt = Date.now();
      feedErrors.delete(url);
      feedErrors.delete(f.URL);
      scheduleSave();
      enrich(f);
    })
    .catch((err) => {
      if (db.feeds.includes(f)) feedErrors.set(f.URL, message(err));
    })
    .finally(() => {
      pending.delete(original);
      publish();
    });
  pending.set(f, task);
  publish();
  return task;
}
let refreshing = false;
export async function refresh(manual = false) {
  if (refreshing) {
    if (manual) toast("正在更新订阅…");
    return;
  }
  refreshing = true;
  const feeds = db.feeds
    .filter(
      (f) =>
        manual ||
        !f.Episodes.length ||
        !f.checkedAt ||
        Date.now() - f.checkedAt > 10 * 60_000 ||
        f.checkedAt > Date.now(),
    )
    .sort((a, b) => Number(!!a.Episodes.length) - Number(!!b.Episodes.length));
  try {
    await concurrent(feeds, updateFeed);
    await persist();
    const failed = db.feeds.filter((f) => feedErrors.has(f.URL)).length;
    if (manual) toast(failed ? failed + " 个订阅更新失败" : "订阅已更新");
  } finally {
    refreshing = false;
  }
}
export function subscribe(feed: Feed, first = true) {
  if (db.feeds.some((f) => f.URL === feed.URL)) return;
  if (first) db.feeds.unshift(feed);
  else db.feeds.push(feed);
  if (first) save();
  else scheduleSave();
  publish();
  if (!feed.Episodes.length) void updateFeed(feed);
  else enrich(feed);
}
export function unsubscribe(url: string) {
  db.feeds = db.feeds.filter((f) => f.URL !== url);
  save();
  publish();
}
export async function openFeed(url: string) {
  url = currentFeedURL(url.trim());
  const existing = db.feeds.find((f) => f.URL === url);
  if (existing) {
    app.importStatus = null;
    publish();
    go("/feed", { feed: existing });
    if (!existing.Episodes.length) void updateFeed(existing);
    return;
  }
  const youtube =
    /^(@|https?:\/\/(?:(?:www|m|music)\.)?(?:youtube\.com|youtu\.be)\/)/i.test(
      url,
    );
  const id = youtube && youtubeVideoID(url);
  if (id) {
    app.importStatus = null;
    const link = "https://www.youtube.com/watch?v=" + id;
    const item = {
      URL: link,
      Link: link,
      Title: "YouTube · " + id,
      show: "YouTube",
      Video: true,
      YouTube: true,
      Image: "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg",
    };
    return play(item, [item]);
  }
  const status = (app.importStatus = {
    url,
    youtube,
    message: youtube ? "正在解析 YouTube 链接…" : "正在读取节目…",
  });
  publish();
  let preview: Feed | undefined;
  try {
    const f = structuredClone(
      await fetchFeed(url, undefined, (first) => {
        if (app.importStatus !== status) return;
        preview = first;
        app.importStatus = null;
        go("/feed", { feed: first });
        publish();
      }),
    );
    if (preview) {
      const subscribed = db.feeds.find((x) => x.URL === f.URL);
      const target = subscribed ?? preview;
      merge(target, f);
      target.checkedAt = Date.now();
      if (subscribed) scheduleSave();
      if (
        history.location.pathname === "/feed" &&
        history.location.state.feed?.URL === f.URL
      ) {
        history.replace("/feed", { ...history.location.state, feed: target });
      }
      enrich(target);
      publish();
      return;
    }
    if (app.importStatus !== status) return;
    app.importStatus = null;
    publish();
    if (f.Stream) {
      const item = { ...f.Episodes[0], show: f.Title };
      return play(item, [item], f.Stream);
    }
    const target = db.feeds.find((x) => x.URL === f.URL) ?? f;
    if (target !== f) {
      merge(target, f);
      scheduleSave();
    }
    go("/feed", { feed: target });
    enrich(target);
  } catch (e) {
    if (preview && history.location.state.feed?.URL === preview.URL)
      toast("已显示部分单集，完整列表加载失败");
    if (app.importStatus === status) {
      app.importStatus = { ...status, error: true, message: message(e) };
      publish();
    }
  }
}
type SearchResult = {
  collectionId?: number;
  feedUrl: string;
  collectionName: string;
  artistName: string;
  artworkUrl600?: string;
};
export async function search(q: string, kind: string) {
  if (!q) return;
  const share = q.match(
    /(?:https?:\/\/)?(?:[\w-]+\.)*xiaoyuzhoufm\.com\/(?:podcast|episode)\/[a-f0-9]{24}/i,
  )?.[0];
  if (share)
    return openFeed(share.startsWith("http") ? share : "https://" + share);
  if (/^(@|https?:\/\/)/i.test(q)) return openFeed(q);
  toast(kind === "yt" ? "正在查找 YouTube 频道…" : "正在搜索…");
  const results = await client.fetchQuery({
    queryKey: ["search", kind, q],
    staleTime: 60_000,
    queryFn: async (): Promise<Card[]> => {
      if (kind === "yt")
        return (await api("channelSearch", { text: q })).map((f) => [
          f.Title,
          "YouTube",
          f.URL,
          "#233d77",
          "#fff",
          f.Title,
        ]);
      const normalized = (text: string) =>
        text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
      const term = normalized(q);
      const local = podcasts.filter(
        ([name, topic]) => term && normalized(name + topic).includes(term),
      );
      const matches: Card[] = local.map(([name, topic, url]) => [
        name,
        topic,
        url,
        "#dce8ff",
        "#244478",
        name,
      ]);
      if (local.some(([name]) => normalized(name) === term)) return matches;
      let list: SearchResult[];
      try {
        list = JSON.parse(await api("search", { text: q })).results;
      } catch (e) {
        if (matches.length) return matches;
        throw e;
      }
      return [
        ...matches,
        ...list
          .filter(
            (x) =>
              x.feedUrl &&
              !local.some(([name]) =>
                normalized(x.collectionName).startsWith(normalized(name)),
              ),
          )
          .map((x): Card => [
            x.collectionName,
            x.artistName,
            x.collectionId &&
            /^https?:\/\/feed\.xyzfm\.space\//i.test(x.feedUrl)
              ? "https://podcasts.apple.com/cn/podcast/id" + x.collectionId
              : x.feedUrl,
            undefined,
            undefined,
            undefined,
            x.artworkUrl600,
          ]),
      ];
    },
  });
  toast("");
  go("/results", { results });
}
export function filtered(
  list: Episode[],
  filter = "",
  query = "",
  offline = false,
) {
  const term = query.trim().toLowerCase();
  return list.filter(
    (e) =>
      (!term ||
        [e.show, e.Title, e.Date].join(" ").toLowerCase().includes(term)) &&
      (!filter ||
        (filter === "video"
          ? isVideo(e, offline ? db.offline[e.URL] : undefined)
          : filter === "finished"
            ? stats.finished[e.URL]
            : filter === "playing"
              ? positions[e.URL] && !stats.finished[e.URL]
              : !stats.finished[e.URL])),
  );
}
export function toggleFinished(url: string) {
  if (stats.finished[url]) delete stats.finished[url];
  else {
    stats.finished[url] = Date.now();
    positions[url] = 0;
    save("progress", positions);
  }
  save("stats", stats);
  publish();
}
export function like(e: Episode) {
  if (db.liked[e.URL]) delete db.liked[e.URL];
  else db.liked[e.URL] = e;
  save();
  publish();
}
export function pickLocal() {
  close();
  const input = document.querySelector<HTMLInputElement>("#localFile")!;
  input.value = "";
  input.click();
}
export async function importLocal(file: File) {
  toast("正在复制到离线下载…");
  const r = await fetch("/api/import?name=" + encodeURIComponent(file.name), {
    method: "POST",
    headers: { "X-OmniWave": "1" },
    body: file,
  });
  if (!r.ok) throw Error(await r.text());
  const { id, key } = await r.json();
  const episode = {
    URL: key,
    Title: file.name,
    Video:
      file.type.startsWith("video/") ||
      /\.(mp4|webm|m4v|mov)$/i.test(file.name),
    show: "本地音视频",
    Date: new Date(file.lastModified).toISOString().slice(0, 10),
  };
  db.offline[key] = { id, episode };
  await save();
  toast("");
  await play(episode, [episode]);
}
export async function cache(e: Episode) {
  if (db.offline[e.URL]) {
    if (db.offline[e.URL].videoID)
      await api("remove", { key: "video:" + e.URL });
    await api("remove", { key: e.URL });
    delete db.offline[e.URL];
    if (e.URL.startsWith("local:")) {
      db.recent = db.recent.filter((x) => x.URL !== e.URL);
      delete db.liked[e.URL];
      app.queue = app.queue.filter(
        (x) => x.URL !== e.URL || e.URL === app.current?.URL,
      );
    }
  } else {
    if (e.URL.startsWith("local:")) return pickLocal();
    toast("正在下载 " + e.Title);
    const stream = e.YouTube ? await resolveVideo(e.URL) : e;
    const id = await api("download", { key: e.URL, url: stream.URL });
    let videoID;
    if (stream.VideoURL)
      try {
        videoID = await api("download", {
          key: "video:" + e.URL,
          url: stream.VideoURL,
        });
      } catch (err) {
        await api("remove", { key: e.URL });
        throw err;
      }
    db.offline[e.URL] = {
      id,
      videoID,
      episode: e,
      video: !e.YouTubeURL && !!(stream.Video || stream.VideoURL),
    };
    toast("下载完成");
  }
  save();
  publish();
}
