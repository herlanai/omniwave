export const channelFeed = (id: string) =>
  "https://www.youtube.com/feeds/videos.xml?channel_id=" + id;
export const xyzFeed = (id: string) =>
  "https://www.xiaoyuzhoufm.com/podcast/" + id;
export const channels = {
  next: "UC_9pr_usdNG29RauPFwIFQw",
  zhang: "UC3Sv1JuKpbOx3csUO8FAo5g",
  priors: "UCSI7h9hydQ40K5MJHnCrQvw",
  lex: "UCSHZKyawb77ixDdsGog4iWA",
  crossing: "UCqoy3g7ZH24j2mLOq_nbKrQ",
  chapters: "UCirUGhuiz6m85eKO8n3Picw",
};
export const podcasts = [
  [
    "Next Token",
    "词元之外",
    xyzFeed("6a9956fafbb9512fc83ddbb5"),
    channels.next,
  ],
  [
    "张小珺Jùn",
    "商业访谈录",
    xyzFeed("626b46ea9cbbf0451cf5a962"),
    channels.zhang,
  ],
  [
    "42章经",
    "科技创业",
    xyzFeed("648b0b641c48983391a63f98"),
    channels.chapters,
  ],
  [
    "十字路口 Crossing",
    "科技与商业",
    xyzFeed("60502e253c92d4f62c2a9577"),
    channels.crossing,
  ],
  [
    "Lex Fridman Podcast",
    "Lex Fridman",
    "https://lexfridman.com/feed/podcast/",
    channels.lex,
  ],
  [
    "No Priors",
    "Sarah Guo & Elad Gil",
    "https://feeds.megaphone.fm/nopriors",
    channels.priors,
  ],
] as const;
export const techShows = [
  [
    "AI Engineer",
    "AIE",
    "https://www.youtube.com/feeds/videos.xml?channel_id=UCLKPca3kwwd-B59HNr-_lvA",
    "AI 工程大会",
    true,
  ],
  [
    "This Week in Tech",
    "TWiT",
    "https://feeds.twit.tv/twit_video_hd.xml",
    "科技周报",
    true,
  ],
  [
    "Latent Space",
    "LS",
    "https://api.substack.com/feed/podcast/1084089.rss",
    "AI 开发者访谈",
    false,
  ],
  [
    "硅谷101",
    "101",
    "https://feeds.fireside.fm/sv101/rss",
    "科技与商业",
    false,
  ],
  ["Next Token", "NT", podcasts[0][2], "词元之外", false],
  ["No Priors", "NP", channelFeed(channels.priors), "AI 创业访谈", true],
  ["张小珺Jùn", "珺", channelFeed(channels.zhang), "商业访谈录", true],
  ["Lex Fridman", "Lex", channelFeed(channels.lex), "科技与科学", true],
] as const;
export const featured = [
  [
    "The Daily",
    "The New York Times",
    "https://feeds.simplecast.com/54nAGcIl",
    "#d4e4ff",
    "#162f54",
    "The\nDaily",
  ],
  [
    "TED Talks Daily",
    "TED",
    "https://feeds.acast.com/public/shows/tedtalksdaily",
    "#a3473f",
    "#fff7ef",
    "TED\nTalks\nDaily",
  ],
  [
    "Lex Fridman Podcast",
    "Lex Fridman",
    "https://lexfridman.com/feed/podcast/",
    "#172653",
    "#fbf9ed",
    "LEX\nFRIDMAN",
  ],
  [
    "Planet Money",
    "NPR",
    "https://feeds.npr.org/510289/podcast.xml",
    "#ffcb9e",
    "#312951",
    "PLANET\nMONEY",
  ],
  [
    "Hard Fork",
    "The New York Times",
    "https://feeds.simplecast.com/6HKOhNgS",
    "#b9cafa",
    "#312858",
    "Hard\nFork",
  ],
  [
    "StartUp Podcast",
    "Gimlet",
    "https://feeds.megaphone.fm/startup",
    "#2650a4",
    "#fff",
    "StartUp",
  ],
  [
    "Science Friday",
    "Science Friday",
    "https://feeds.simplecast.com/rG2SxYqY",
    "#f9b09a",
    "#561f33",
    "SCIENCE\nFRIDAY",
  ],
  [
    "This American Life",
    "Ira Glass",
    "https://www.thisamericanlife.org/podcast/rss.xml",
    "#92baff",
    "#13255b",
    "This\nAmerican\nLife",
  ],
  [
    "Radiolab",
    "WNYC Studios",
    "https://feeds.wnyc.org/radiolab",
    "#67466e",
    "#fff0c8",
    "Radio\nlab",
  ],
  [
    "Fresh Air",
    "NPR",
    "https://feeds.npr.org/381444908/podcast.xml",
    "#ffcaa0",
    "#55244a",
    "FRESH\nAIR",
  ],
] as const;
export const menu = [
  ["home", "House", "首页"],
  ["discover", "Compass", "发现"],
  ["library", "Library", "全部单集"],
  ["recent", "Clock3", "最近播放"],
  ["fav", "Heart", "我的收藏"],
  ["offline", "Download", "离线下载"],
] as const;
export const highlights = [
  [0, "通过《纽约时报》的每日播客，听懂全球新闻。"],
  [5, "跟随 Gimlet，听一家公司从零起步的故事。"],
  [4, "每周与两位科技记者一起解读硅谷的新变化。"],
  [3, "从日常生活里的小问题，听懂背后的经济学。"],
] as const;
export type Card = readonly [
  string,
  string,
  string,
  string?,
  string?,
  string?,
  string?,
];
export function techFeed([Title, , URL]: (typeof techShows)[number]) {
  return { Title, URL, Episodes: [] };
}
