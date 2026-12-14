import { channelFeed, channels, podcasts, techShows } from "./catalog";
import type { Feed, Episode } from "./types";
import { fetchFeed } from "./api";

// Public channel uploads for first launch. Live subscription data takes precedence.
const picks = [
  [
    channels.next,
    "Next Token",
    "oyZv19yxzek",
    "2026-12-14",
    "EP014 视频模型迎来大降价，AI 助理明年必有一战",
  ],
  [
    channels.crossing,
    "十字路口 Crossing",
    "LbZrm7Xe9oo",
    "2026-12-13",
    "OpenAI 与 Anthropic 罕见联手预警之后，AI 安全是一门好生意吗？",
  ],
  [
    channels.priors,
    "No Priors",
    "K-7ml6dpVJo",
    "2026-12-12",
    "How Devin Hit $1.3B in 2 Years: Cognition CEO Scott Wu on Agentic AI",
  ],
  [
    channels.zhang,
    "张小珺Jùn",
    "97336cNvnwQ",
    "2026-12-11",
    "齐俊元谈二次创业、赛车与 Personal Agent 的兴起",
  ],
  [
    channels.lex,
    "Lex Fridman",
    "69lmLakvDdE",
    "2026-12-01",
    "Threat of Superintelligent AI and the Future of Human Civilization | Lex Fridman Podcast #506",
  ],
  [
    channels.chapters,
    "42章经",
    "OIY1CvduM4o",
    "2026-11-14",
    "复盘 2C 和 2B Agent 发展脉络｜对谈 Afk.surf 创始人嘉琛",
  ],
] as const;
export const starterVideos = picks.map(([channel, show, id, Date, Title]) => {
  const URL = "https://www.youtube.com/watch?v=" + id;
  const episode: Episode = {
    Title,
    show,
    Date,
    URL,
    Link: URL,
    YouTube: true,
    Video: true,
    Image: "https://i.ytimg.com/vi/" + id + "/mqdefault.jpg",
  };
  return { episode, channel, url: channelFeed(channel) };
});

const normalize = (title: string) =>
  title
    .toLowerCase()
    .replace(/^(?:【十字路口】|(?:ep|#)?\s*\d+[.、\s–-]+)/i, "")
    .replace(/【视频播客】$/, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
export function pairVideos(feed: Feed, videos: Episode[]) {
  let changed = false;
  for (const e of feed.Episodes.slice(0, 60)) {
    if (e.Video || e.YouTube || !e.Date) continue;
    const title = normalize(e.Title);
    if (title.length < 8) continue;
    const matches = videos.filter((v) => {
      if (
        !v.YouTube ||
        !v.Date ||
        !(Math.abs(Date.parse(e.Date!) - Date.parse(v.Date)) <= 10 * 86400000)
      )
        return false;
      const other = normalize(v.Title);
      if (title === other) return true;
      const shorter = title.length < other.length ? title : other;
      return (
        shorter.length >= 16 &&
        shorter.length >= Math.max(title.length, other.length) * 0.6 &&
        title.includes(shorter) &&
        other.includes(shorter)
      );
    });
    if (matches.length !== 1) continue;
    const match = matches[0];
    // Keep the podcast URL as the library key for bookmarks, transcripts and offline audio.
    e.YouTubeURL = match.URL;
    e.Video = true;
    e.Image = match.Image || e.Image;
    changed = true;
  }
  return changed;
}
export function videoSource(url: string) {
  if (url === "https://proxy.wavpub.com/nexttoken.xml") return channels.next;
  return podcasts.find((p) => p[2] === url)?.[3];
}
export async function videoList(url: string) {
  const channel = videoSource(url);
  if (!channel) return [];
  const src = channelFeed(channel);
  return (await fetchFeed(src, undefined, undefined, 10 * 60_000)).Episodes;
}
export function recommendedShows(feeds: Feed[]) {
  const known = new Set(feeds.map((f) => f.URL));
  for (const feed of feeds) {
    const id = videoSource(feed.URL);
    if (id) known.add(channelFeed(id));
  }
  return [
    ...podcasts.map(([name, topic, url, id]) => ({
      name,
      topic,
      url,
      channel: channelFeed(id),
    })),
    ...[
      [
        "晚点聊 LateTalk",
        "科技商业访谈",
        "https://feeds.fireside.fm/latetalk/rss",
      ],
      ["Acquired", "公司发展史", "https://feeds.transistor.fm/acquired"],
      ["半拿铁", "商业沉浮录", "https://proxy.wavpub.com/caffebreve.xml"],
      [
        "乱翻书",
        "互联网与商业",
        "https://www.xiaoyuzhoufm.com/podcast/61358d971c5d56efe5bcb5d2",
      ],
    ].map(([name, topic, url]) => ({ name, topic, url, channel: url })),
    ...techShows.map(([name, , url, topic]) => ({
      name,
      topic,
      url,
      channel: url,
    })),
  ].filter(
    (s, i, a) =>
      !known.has(s.url) &&
      !known.has(s.channel) &&
      a.findIndex((x) => x.channel === s.channel) === i,
  );
}

const showCovers: Record<string, string> = {
  "https://feeds.fireside.fm/latetalk/rss":
    "https://is1-ssl.mzstatic.com/image/thumb/Podcasts211/v4/79/f3/66/79f366d3-dfb2-4c6e-ade6-e95e18261c4f/mza_6811336372335437524.jpg/200x200bb.jpg",
  "https://www.xiaoyuzhoufm.com/podcast/626b46ea9cbbf0451cf5a962":
    "https://is1-ssl.mzstatic.com/image/thumb/Podcasts221/v4/e6/74/44/e674449c-c2ac-50c4-0099-7e37c330e6c5/mza_16442776193352459849.png/200x200bb.jpg",
  "https://www.xiaoyuzhoufm.com/podcast/648b0b641c48983391a63f98":
    "https://is1-ssl.mzstatic.com/image/thumb/Podcasts126/v4/33/6c/3f/336c3fea-4e5a-9524-6b7d-92c1080a6db9/mza_9247514814536235437.png/200x200bb.jpg",
  "https://feeds.megaphone.fm/nopriors":
    "https://is1-ssl.mzstatic.com/image/thumb/Podcasts221/v4/8f/46/88/8f4688ec-087f-28a1-7f6d-0d401d2e8a00/mza_14043856542292072583.jpg/200x200bb.jpg",
  "https://lexfridman.com/feed/podcast/":
    "https://is1-ssl.mzstatic.com/image/thumb/Podcasts211/v4/ea/42/d7/ea42d7b1-8d4e-dd97-da5d-c508756550ca/mza_16782152345430036863.jpg/200x200bb.jpg",
  "https://www.xiaoyuzhoufm.com/podcast/60502e253c92d4f62c2a9577":
    "https://is1-ssl.mzstatic.com/image/thumb/Podcasts211/v4/d8/14/eb/d814eb12-0a75-e0b4-33a1-c6a2dae2b516/mza_4023160414676912809.png/200x200bb.jpg",
  "https://www.xiaoyuzhoufm.com/podcast/6a9956fafbb9512fc83ddbb5":
    "https://is1-ssl.mzstatic.com/image/thumb/Podcasts221/v4/7f/96/2f/7f962f8c-f940-70aa-6809-13effe8eeb86/mza_13507554992585956275.png/200x200bb.jpg",
  "https://proxy.wavpub.com/caffebreve.xml":
    "https://is1-ssl.mzstatic.com/image/thumb/Podcasts112/v4/95/33/4d/95334de1-1492-1ab0-aa7b-8f246bf89bde/mza_10728614257690800956.jpeg/200x200bb.jpg",
  "https://feeds.transistor.fm/acquired":
    "https://is1-ssl.mzstatic.com/image/thumb/Podcasts211/v4/a8/e1/de/a8e1deff-9f88-4e55-a541-b0dc793c0cdc/mza_11539673419613154037.jpg/200x200bb.jpg",
};
export function showCover(url: string) {
  const podcast = podcasts.find((p) => channelFeed(p[3]) === url);
  return showCovers[podcast?.[2] ?? url];
}
