import { useSyncExternalStore, type ReactNode } from "react";
import { createMemoryHistory } from "@tanstack/react-router";
import { rememberCaptions } from "./episode-status";
import { api, load } from "./api";
import { currentFeedURL, techFeed, techShows, type Card } from "./catalog";
import type {
  Detail,
  Episode,
  Feed,
  Library,
  Stats,
  SubtitleTask,
} from "./types";

export const history = createMemoryHistory({ initialEntries: ["/"] });
type Page =
  | "/"
  | "/discover"
  | "/library"
  | "/recent"
  | "/fav"
  | "/offline"
  | "/feed"
  | "/episode"
  | "/results";
declare module "@tanstack/react-router" {
  interface HistoryState {
    feed?: Feed;
    results?: Card[];
    term?: string;
    filter?: string;
    offset?: number;
  }
}
export function go(path: Page, extra: { feed?: Feed; results?: Card[] } = {}) {
  history.push(path, extra);
}
export const db: Library = {
  feeds: techShows.map(techFeed),
  recent: [],
  liked: {},
  offline: {},
  base: "https://api.openai.com/v1",
  model: "gpt-4o-mini",
  whisper: "base",
  translator: "local",
};
export const stats: Stats = { days: {}, finished: {} };
export const positions: Record<string, number> = {};
export const app = {
  current: null as Episode | null,
  detail: null as Detail | null,
  queue: [] as Episode[],
  task: null as SubtitleTask | null,
  source: "",
  audioSource: "",
  loadingCaptions: false,
  rolling: false,
  dubStatus: "",
  liveInstall: { pending: false, token: "", message: "" },
  channelURL: "",
  playbackError: "",
  tab: "字幕",
  mode: "双语",
  loopIndex: -1,
  follow: true,
  showEngine: false,
  toast: "",
  dialog: null as { title: string; content: ReactNode; id: number } | null,
  importStatus: null as {
    url: string;
    message: string;
    error?: boolean;
    youtube: boolean;
  } | null,
  slide: 0,
  timer: "",
  live: -1,
  playing: false,
};
// A desktop session outlives each route. Media callbacks and background jobs
// publish revisions without copying the whole library on each cue.
let revision = 0;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function publish() {
  revision++;
  listeners.forEach((fn) => fn());
}
export function useSession() {
  useSyncExternalStore(subscribe, () => revision);
  return app;
}
export const message = (e: unknown) =>
  e instanceof Error ? e.message : String(e);
export function report(e: unknown) {
  toast(message(e));
}
let timer: number;
export function toast(text: string) {
  app.toast = text;
  publish();
  clearTimeout(timer);
  if (text)
    timer = window.setTimeout(() => {
      app.toast = "";
      publish();
    }, 4500);
}
let modalID = 0;
export function modal(title: string, content: ReactNode) {
  app.dialog = { title, content, id: ++modalID };
  publish();
}
export function close() {
  app.dialog = null;
  publish();
}
export function fmt(x: number) {
  return [Math.floor(x / 60), Math.floor(x % 60)]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
export const previewLines = new WeakSet<Detail["lines"]>();
let writes = Promise.resolve();
export function save(key = "library", data: unknown = db) {
  return enqueueSave(key, data);
}
function enqueueSave(key: string, data: unknown, afterWrite?: () => void) {
  const detail = data as Detail | undefined;
  const snapshot = structuredClone(
    detail && previewLines.has(detail.lines) ? { ...detail, lines: [] } : data,
  );
  return (writes = writes
    .then(async () => {
      await api("save", { key, data: snapshot });
      afterWrite?.();
    })
    .catch((e) => toast("保存失败 " + message(e))));
}
export function saveDetail(key: string, detail: Detail) {
  const available =
    !previewLines.has(detail.lines) &&
    detail.lines.some((line) => line.text.trim());
  return enqueueSave(key, detail, () => rememberCaptions(key, available));
}
export async function initialize() {
  const [library, progress, listening] = await Promise.all([
    load<Library>("library"),
    load<typeof positions>("progress"),
    load<Stats>("stats"),
  ]);
  Object.assign(db, library);
  // Older versions saved Google even when the user never opened Settings.
  // Keep explicitly configured AI and any later opt-in to Google.
  db.translator =
    library?.translator === "AI" ||
    (library?.translator === "Google" && library.translatorChosen)
      ? library.translator
      : "local";
  for (const feed of db.feeds) {
    const url = currentFeedURL(feed.URL);
    if (url === feed.URL) continue;
    // If both addresses were subscribed, let updateFeed merge their archives.
    if (!db.feeds.some((other) => other.URL === url)) feed.URL = url;
    delete feed.ETag;
    delete feed.LastModified;
    delete feed.checkedAt;
  }
  Object.assign(positions, progress);
  Object.assign(stats, listening);
  if (!library) await save();
  return true;
}
