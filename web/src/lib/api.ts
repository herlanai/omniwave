import { QueryClient, queryOptions } from "@tanstack/react-query";
import type { Episode, Feed, ModelInfo, VoiceChoices } from "./types";
interface Responses {
  feed: Feed | { Unchanged: true };
  youtube: Episode;
  captions: string;
  captionStatus: Record<string, boolean>;
  asr: string;
  liveWindow: { captions: string; seconds: number; final: boolean };
  liveTranslate: string;
  liveInfo: { ready: boolean; uv: boolean };
  installLive: null;
  asrInfo: ModelInfo;
  tools: { Node: boolean; Source: string };
  storage: Record<string, number>;
  qr: Blob;
  voices: Record<
    keyof VoiceChoices,
    { id: string; label: string; group: string }[]
  >;
  narrate: Blob;
  search: string;
  channelSearch: Feed[];
  installModel: null;
  deleteModel: null;
  secret: null;
  ai: string;
  download: string;
  remove: null;
  save: null;
  cancel: boolean;
  translate: string;
  translateAI: string;
  export: string;
  openYouTube: null;
  load: unknown;
}
type Request = {
  key?: string;
  keys?: string[];
  ETag?: string;
  LastModified?: string;
  url?: string;
  audioURL?: string;
  start?: number;
  base?: string;
  secret?: string;
  model?: string;
  voice?: string;
  text?: string;
  data?: unknown;
};
type Progress = (
  token: string,
  stage: string | null,
  partial?: string,
  preview?: Feed,
) => void;
export class TranslationLimit extends Error {
  constructor(readonly retryAfter: string | null) {
    super("在线翻译暂时限流");
  }
}
export async function api<K extends keyof Responses>(
  operation: K,
  q: Request = {},
  progress?: Progress | null,
  signal?: AbortSignal,
): Promise<Responses[K]> {
  let op: string = operation;
  while (true) {
    const r = await fetch("/api/" + op, {
      method: "POST",
      headers: { "X-OmniWave": "1", "Content-Type": "application/json" },
      body: JSON.stringify(q),
      signal,
    });
    if (r.status === 429 && (op === "translate" || op === "translateAI"))
      throw new TranslationLimit(r.headers.get("Retry-After"));
    if (!r.ok) throw Error(await r.text());
    if (operation === "qr" || operation === "narrate")
      return (await r.blob()) as Responses[K];
    const data = await r.json();
    if (r.status !== 202) return data;
    const token = data.key ?? data;
    progress?.(token, r.headers.get("X-Stage"), data.partial, data.preview);
    await new Promise((resolve) =>
      setTimeout(
        resolve,
        operation === "feed" && op === "feed"
          ? 120
          : operation === "feed"
            ? 220
            : 350,
      ),
    );
    op = "job";
    q = { key: token };
  }
}
export function load<T>(key: string) {
  return api("load", { key }) as Promise<T | null>;
}
export const client = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
      networkMode: "always",
    },
    mutations: { networkMode: "always" },
  },
});
export const modelOptions = queryOptions({
  queryKey: ["asrInfo"],
  queryFn: () => api("asrInfo"),
  staleTime: 15_000,
});
export function fetchFeed(
  url: string,
  cached?: Feed,
  preview?: (feed: Feed) => void,
  staleTime = 60_000,
) {
  return client.fetchQuery({
    queryKey: ["feed", url],
    staleTime,
    queryFn: async (): Promise<Feed> => {
      const data = await api(
        "feed",
        { url, ETag: cached?.ETag, LastModified: cached?.LastModified },
        (_token, _stage, _partial, first) => {
          if (first) preview?.(first);
        },
      );
      if ("Unchanged" in data) {
        if (!cached) throw Error("缺少本地订阅缓存");
        return cached;
      }
      return data;
    },
  });
}
export const resolveVideo = (url: string) =>
  client.fetchQuery({
    queryKey: ["youtube", url],
    queryFn: () => api("youtube", { url }),
    staleTime: 60_000,
  });
