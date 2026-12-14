import type { Feed } from "./types";
export type Subscription = { title: string; url: string };
export function outlineXML(feeds: Pick<Feed, "Title" | "URL">[]) {
  const encode = (x: string) =>
    String(x).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0"><head><title>OmniWave</title></head><body>\n' +
    feeds
      .map(
        (f) =>
          `<outline type="rss" text="${encode(f.Title)}" xmlUrl="${encode(f.URL)}"/>`,
      )
      .join("\n") +
    "\n</body></opml>"
  );
}
export function parseList(raw: string) {
  let list: [string | null | undefined, string | null][] = [];
  if (/^\s*</.test(raw)) {
    const xml = new DOMParser().parseFromString(raw, "application/xml");
    if (xml.querySelector("parsererror")) throw Error("OPML 文件格式错误");
    list = [...xml.querySelectorAll("outline")].map((el) => [
      el.getAttribute("text") || el.getAttribute("title"),
      el.getAttribute("xmlUrl") || el.getAttribute("xmlurl"),
    ]);
  } else if (/^\s*[\[{]/.test(raw)) {
    const data = JSON.parse(raw);
    list = (data.subscriptions || data).map(
      (x: {
        name?: string;
        channelName?: string;
        url?: string;
        id?: string;
      }) => [
        x.name || x.channelName,
        x.url || (x.id ? "https://www.youtube.com/channel/" + x.id : ""),
      ],
    );
  } else {
    for (const line of raw.split(/\r?\n/)) {
      const url = line.match(/https?:\/\/[^\s",]+/i)?.[0];
      if (url) list.push([line.split(",")[2]?.replace(/^"|"$/g, ""), url]);
    }
  }
  const unique = new Map<string, Subscription>();
  for (const [title, url] of list) {
    if (!url || !/^https?:\/\//i.test(url)) continue;
    try {
      const u = new URL(url);
      if (!u.username && !u.password)
        unique.set(u.href, { title: title || url, url: u.href });
    } catch {}
  }
  return [...unique.values()];
}
