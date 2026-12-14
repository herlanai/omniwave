const $ = (s) => document.querySelector(s),
  view = $("#view"),
  media = $("#media"),
  dialog = $("dialog");
const esc = (x) =>
  String(x ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const actionTips = {
  loop: "单句循环",
  note: "摘录与笔记",
  finish: "切换已听完状态",
  enqueue: "下一集播放",
  copyLine: "复制字幕",
  poster: "金句海报",
  like: "收藏",
  play: "播放",
  dequeue: "移出队列",
};
const btn = (a, i, t = "", n = "", cls = "") =>
  `<button data-a="${a}" data-n="${n}" class="${cls}" title="${esc(tr(t) || actionTips[a] || i)}">${icons[i] || ""}${esc(tr(t))}</button>`;
const thumb = (u) =>
  /^https?:\/\//i.test(u)
    ? `<img class="thumb" src="${esc(u)}" loading="lazy" referrerpolicy="no-referrer">`
    : icons.Headphones;
const fmt = (x) =>
  [Math.floor(x / 60), Math.floor(x % 60)]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
let timer;
function toast(msg) {
  let t = $("#toast");
  t.textContent = tr(msg);
  t.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => (t.hidden = true), 4500);
}
async function api(op, q = {}, progress) {
  const r = await fetch("/api/" + op, {
    method: "POST",
    headers: { "X-Omnicast": "1", "Content-Type": "application/json" },
    body: JSON.stringify(q),
  });
  if (!r.ok) throw Error(await r.text());
  if (op === "qr") return r.blob();
  let data = await r.json();
  if (r.status === 202) {
    progress?.(data, r.headers.get("X-Stage"));
    await new Promise((f) => setTimeout(f, 350));
    return api("job", { key: data }, progress);
  }
  return data;
}
let writes = Promise.resolve();
function save(key = "library", data = db) {
  const copy = JSON.parse(JSON.stringify(data));
  return (writes = writes
    .then(() => api("save", { key, data: copy }))
    .catch((e) => toast("保存失败 " + e.message)));
}
const featured = [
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
];
const menu = [
  ["home", "Compass", "发现"],
  ["library", "Library", "全部单集"],
  ["recent", "Clock3", "最近播放"],
  ["fav", "Heart", "我的收藏"],
  ["offline", "Download", "离线下载"],
];
let db,
  page = "home",
  feed,
  items = [],
  results = [],
  current,
  queue = [],
  historyStack = [],
  offset = 0,
  positions = {},
  detail,
  tab = "字幕",
  mode = "双语",
  source = "",
  generation = 0,
  channelURL = "";
function nav() {
  $("#nav").innerHTML = menu
    .map(([a, i, t]) => btn(a, i, t, "", page === a ? "active" : ""))
    .join("");
  $("#subs").innerHTML = db.feeds
    .map(
      (f, n) =>
        `<button data-a="sub" data-n="${n}" class="${page === "feed" && feed.URL === f.URL ? "active" : ""}">${thumb(f.Image)}<span class="clip">${esc(f.Title)}</span></button>`,
    )
    .join("");
}
function go(p, f) {
  historyStack.push([page, feed, results, offset, libraryTerm, libraryFilter]);
  libraryTerm = libraryFilter = "";
  offset = 0;
  page = p;
  if (f) feed = f;
  view.scrollTop = 0;
  render();
}
function cards(list) {
  return (
    '<div class="grid">' +
    list
      .map(
        ([name, author, url, bg, fg, art, img], i) =>
          `<button class="card" data-a="open" data-n="${i}">${img ? `<img class="cover" loading="lazy" src="${esc(img)}">` : `<div class="artwork" style="background:${bg};color:${fg}">${esc(art)}</div>`}<h3 class="clip">${esc(name)}</h3><small class="clip" style="max-width:100%">${esc(author)}</small></button>`,
      )
      .join("") +
    "</div>"
  );
}
const highlights = [
  [0, "通过《纽约时报》的每日播客，听懂全球新闻。"],
  [5, "跟随 Gimlet，听一家公司从零起步的故事。"],
  [4, "每周与两位科技记者一起解读硅谷的新变化。"],
  [3, "从日常生活里的小问题，听懂背后的经济学。"],
];
let slide = 0;
function hero() {
  const [index, description] = highlights[slide];
  const [title, author] = featured[index];
  return `<div class="hero">
 <small>${tr("今日精选")} <span> / </span> ${esc(author)}</small>
 <h1>${esc(index === 5 ? "StartUp" : title)}</h1>
 <p>${tr(description)}</p>
 ${btn("open", "CirclePlay", "浏览单集", index)}
 <div class="slides">${highlights.map(([id], i) => `<button data-a="slide" data-n="${i}" aria-label="${esc(featured[id][0])}" aria-pressed="${slide === i}"></button>`).join("")}</div>
 <div class="arrows">${btn("slide", "ChevronLeft", "", (slide + highlights.length - 1) % highlights.length)}${btn("slide", "ChevronRight", "", (slide + 1) % highlights.length)}</div>
 </div>`;
}
function rows() {
  return (
    items
      .slice(offset, offset + 60)
      .map((e, j) => {
        const i = j + offset;
        return `<div class="row item"><button class="grow" data-a="play" data-n="${i}">${thumb(e.Image)}<span class="clip ${current?.URL === e.URL ? "on" : ""}">${esc(e.Title)}<small class="clip">${esc([e.show, e.Date, e.Duration, stats.finished[e.URL] ? "已听完" : positions[e.URL] ? "已听 " + fmt(positions[e.URL]) : ""].filter(Boolean).join(" · "))}</small></span></button>${btn("finish", "Check", "", i, stats.finished[e.URL] ? "active" : "")}${btn("enqueue", "ListMusic", "", i)}${btn("like", "Heart", "", i, db.liked[e.URL] ? "on" : "")}${btn("cache", db.offline[e.URL] ? "Trash2" : "Download", "", i)}${btn("play", "CirclePlay", "", i)}</div>`;
      })
      .join("") ||
    `<div class="empty">${tr("暂无单集")}${btn("home", "Compass", "去发现播客")}</div>`
  );
}
function render() {
  nav();
  if (page === "home") {
    view.innerHTML =
      "<h1>" +
      tr("发现") +
      "</h1>" +
      hero() +
      continuePlaying() +
      "<h2>" +
      tr("精选播客") +
      "</h2>" +
      cards(featured);
    return;
  }
  if (page === "results") {
    view.innerHTML =
      "<h1>" +
      tr("搜索结果") +
      "</h1>" +
      (results.length
        ? cards(results)
        : "<p>没有找到节目，试试其他关键词。</p>");
    return;
  }
  if (page === "episode") {
    study();
    return;
  }
  let head = "";
  if (page === "feed") {
    items = feed.Episodes.map((e) => ({ ...e, show: feed.Title }));
    head = `<div class="row">${thumb(feed.Image)}<div class="grow"><h1>${esc(feed.Title)}</h1><p>${items.length} 集</p></div></div><div class="row wrap">${btn("play", "Play", "播放全部", 0, "primary")}${db.feeds.some((f) => f.URL === feed.URL) ? btn("unsubscribe", "Check", "取消订阅") : btn("subscribe", "Plus", "订阅节目")}</div>`;
  } else {
    items =
      page === "library"
        ? db.feeds
            .flatMap((f) => f.Episodes.map((e) => ({ ...e, show: f.Title })))
            .sort((a, b) => b.Date.localeCompare(a.Date))
        : page === "recent"
          ? db.recent
          : page === "fav"
            ? Object.values(db.liked)
            : Object.values(db.offline).map((v) => v.episode);
    head = "<h1>" + tr(menu.find((m) => m[0] === page)[2]) + "</h1>";
  }
  items = filtered(items);
  if (offset >= items.length)
    offset = Math.max(0, Math.floor((items.length - 1) / 60) * 60);

  const pager =
    items.length <= 60
      ? ""
      : `<div class="row wrap">${offset ? btn("page", "ChevronLeft", "", offset - 60) : ""} ${1 + offset / 60} / ${Math.ceil(items.length / 60)} ${offset + 60 < items.length ? btn("page", "ChevronRight", "", offset + 60) : ""}</div>`;
  view.innerHTML =
    head +
    (page === "offline" ? btn("localFile", "Plus", "导入本地音视频") : "") +
    filterBar() +
    pager +
    rows() +
    pager;
  bindFilter();
}
let importID = 0,
  retryURL = "";
async function openFeed(url) {
  const id = ++importID;
  const yt =
    /^(@|https?:\/\/(?:(?:www|m|music)\.)?(?:youtube\.com|youtu\.be)\/)/i.test(
      url,
    );
  const status = $("#importStatus");
  status.hidden = false;
  status.innerHTML = `<span class="spinner"></span><span class="grow">${yt ? "正在解析 YouTube 链接…" : "正在读取节目…"}</span>${btn("dismiss", "X")}`;
  let f;
  try {
    f = await api("feed", { url });
  } catch (err) {
    if (id !== importID) return;
    retryURL = url;
    status.innerHTML = `<span class="grow">${esc(err.message)}</span>${btn("retryImport", "RefreshCw", "重试")}${yt ? btn("settings", "Settings", "设置") : ""}${btn("dismiss", "X")}`;
    return;
  }
  if (id !== importID) return;
  status.hidden = true;
  if (f.Stream) {
    const item = { ...f.Episodes[0], show: f.Title };
    return play(item, [item], f.Stream);
  }
  go("feed", f);
}
async function search(q) {
  if (!q) return;
  if (/^(@|https?:\/\/)/i.test(q)) return openFeed(q);
  if ($("#searchKind").value === "yt") {
    toast("正在查找 YouTube 频道…");
    const channels = await api("channelSearch", { text: q });
    go("results");
    results = channels.map((f) => [
      f.Title,
      "YouTube",
      f.URL,
      "#233d77",
      "#fff",
      f.Title,
    ]);
    render();
    $("#toast").hidden = true;
    return;
  }
  toast("正在搜索…");
  const list = JSON.parse(await api("search", { text: q })).results.filter(
    (x) => x.feedUrl,
  );
  go("results");
  results = list.map((x) => [
    x.collectionName,
    x.artistName,
    x.feedUrl,
    null,
    null,
    null,
    x.artworkUrl600,
  ]);
  render();
  $("#toast").hidden = true;
}
let refreshing = false;
async function refresh(manual = false) {
  if (refreshing) return;
  refreshing = true;
  let failed = 0;
  try {
    for (let f of [...db.feeds]) {
      try {
        const updated = await api("feed", { url: f.URL });
        if (!db.feeds.includes(f)) continue;
        const seen = new Set(updated.Episodes.map((e) => e.URL));
        updated.Episodes.push(...f.Episodes.filter((e) => !seen.has(e.URL)));
        delete updated.Stream;
        Object.assign(f, updated);
        save();
      } catch {
        failed++;
      }
    }
    if (["library", "feed"].includes(page)) render();
    else nav();
    if (manual) toast(failed ? failed + " 个订阅更新失败" : "订阅已更新");
  } finally {
    refreshing = false;
  }
}
function modal(title, body) {
  dialog.innerHTML = `<div class="row"><h2 class="grow">${tr(title)}</h2>${btn("close", "X")}</div><br>${body}`;
  dialog.showModal();
}
async function settings() {
  const tools = await api("tools");
  modelInfo = await api("asrInfo");
  let bytes = Object.values(await api("storage")).reduce((a, b) => a + b, 0);
  modal(
    "设置",
    `${tr("界面语言")} <select id="lang"><option>简体中文</option><option>繁體中文</option><option>English</option><option>日本語</option></select><br><br><div class="tool-status"><strong>Qwen3-ASR 0.6B · 本地推荐</strong><p>${!modelInfo.engine ? "缺少 CrispASR 引擎" : modelInfo.ready ? "已就绪 · 960 MiB" : "引擎已就绪 · 在字幕页首次使用时下载 960 MiB 模型"}</p>${modelInfo.engine ? btn("modelManager", "Mic", "管理模型") : ""}</div><label>OpenAI 兼容接口<input id="base" value="${esc(db.base)}"></label><label>${tr("模型")}<input id="model" value="${esc(db.model)}"></label><label>API Key<input id="secret" type="password" placeholder="留空保留系统钥匙串中的密钥"></label><label>${tr("本地 Whisper 模型")}<input id="whisper" value="${esc(db.whisper)}"></label><label>${tr("云端转写模型")}<input id="cloud" value="${esc(db.cloud || "whisper-1")}"></label>${tr("字幕翻译")} <select id="translator"><option>Google</option><option>AI</option></select><p>翻译及 AI 功能会把文本发送给对应服务。仅 Whisper 需要本机安装 whisper 和 ffmpeg。</p><div class="tool-status"><strong>YouTube · yt-dlp</strong><p>${tools.Source ? esc(tools.Source) + " · " + (tools.Node ? "Node.js 可用" : "未检测到 Node.js，部分视频可能不可用") : "未检测到解析器。可使用内置解析器的 macOS 应用，或在终端执行 brew install yt-dlp。"}</p></div><p>离线媒体占用 ${(bytes / 1048576).toFixed(1)} MB，可在离线下载逐集删除。</p><div class="row">${btn("apply", "Check", "保存", "", "primary")}${btn("forget", "Trash2", "删除当前接口密钥")}</div>`,
  );
  $("#translator").value = db.translator;
  $("#lang").selectedIndex = db.lang || 0;
}
function now() {
  $("#now").innerHTML = current
    ? thumb(current.Image) +
      `<span class="clip">${esc(current.Title)}<small class="clip">${esc(current.show)}</small></span>`
    : icons.Headphones + tr("尚未播放");
  $("#toggle").innerHTML = media.paused ? icons.Play : icons.Pause;
}
async function play(e, list, stream) {
  if (!e) return toast("没有更多单集");
  if (e.URL.startsWith("local:") && !db.offline[e.URL])
    return toast("请重新导入这个本地文件");
  if (dialog.open) dialog.close();
  const seq = ++generation;
  progress();
  media.pause();
  media.removeAttribute("src");
  media.load();
  $("#dock").hidden = true;
  $("#showVideo").hidden = true;
  $("#videoCaption").replaceChildren();
  live = -2;
  loopIndex = -1;
  cueQuery = "";
  showEngine = false;
  current = e;
  queue = list.slice();
  tab = "字幕";
  channelURL = "";
  detail = null;
  source = "";
  db.recent = [e, ...db.recent.filter((x) => x.URL !== e.URL)].slice(0, 100);
  save();
  now();
  go("episode");
  const d = (await api("load", { key: e.URL })) || {
    lines: [],
    chat: [],
    guide: "",
    essay: "",
  };
  if (seq !== generation) return;
  detail = d;
  study();
  let resolved = db.offline[e.URL]
    ? { URL: "/api/media/" + db.offline[e.URL].id, Caption: e.Caption }
    : e.YouTube
      ? stream || (await api("youtube", { url: e.URL }))
      : e;
  if (seq !== generation) return;
  if (e.YouTube) channelURL = resolved.Link;
  source = resolved.URL;
  if (!/^(https?:\/\/|\/api\/media\/)/i.test(source))
    throw Error("无效的媒体地址");
  media.src = source;
  media.playbackRate = Number($("#speed").value);
  media.onloadedmetadata = () => {
    $("#dock").hidden = !media.videoWidth;
    drawVideoCaption(live);
    media.currentTime = positions[e.URL] || 0;
  };
  media.play().catch((err) => {
    if (seq !== generation) return;
    if (err.name === "NotAllowedError")
      return toast("请点击底部播放按钮开始收听");
    toast("媒体加载失败，请重试或下载后收听");
  });
  study();
  if (!d.lines.length && resolved.Caption) {
    let lines;
    try {
      lines = parseCaptions(await api("captions", { url: resolved.Caption }));
    } catch {
      if (seq === generation) toast("字幕暂时无法读取，仍可播放或导入字幕");
      return;
    }
    if (lines.length && !d.lines.length) {
      d.lines = lines;
      save(e.URL, d);
      if (seq === generation) study();
    }
  }
}
function step(n) {
  return play(queue[queue.findIndex((x) => x.URL === current?.URL) + n], queue);
}
let lastSaved = 0;
function progress() {
  if (current && media.readyState && Number.isFinite(media.currentTime)) {
    positions[current.URL] = media.ended ? 0 : media.currentTime;
    save("progress", positions);
    save("stats", stats);
  }
}
media.ontimeupdate = () => {
  trackListen();
  $("#pos").textContent = fmt(media.currentTime);
  $("#total").textContent = fmt(media.duration || 0);
  $("#seek").value = (100 * media.currentTime) / media.duration || 0;
  if (Date.now() - lastSaved > 10000) {
    lastSaved = Date.now();
    progress();
  }
  highlight();
};
media.onpause = () => {
  now();
  progress();
};
media.onplay = () => {
  lastTick = performance.now();
  now();
};
media.onended = () => {
  stats.finished[current.URL] = Date.now();
  save("stats", stats);
  positions[current.URL] = 0;
  save("progress", positions);
  if (sleepEnd) {
    setSleep(0);
    return;
  }
  if (loopIndex >= 0 && detail?.lines[loopIndex]) {
    media.currentTime = cueTime(loopIndex);
    media.play().catch(report);
    return;
  }
  step(1).catch(report);
};
$("#seek").oninput = (e) => {
  if (isFinite(media.duration))
    media.currentTime = (media.duration * e.target.value) / 100;
};
$("#volume").oninput = (e) => (media.volume = e.target.value);
$("#speed").innerHTML = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3]
  .map(
    (x) => `<option value="${x}" ${x === 1 ? "selected" : ""}>${x}×</option>`,
  )
  .join("");
$("#speed").onchange = (e) => {
  db.rate = Number(e.target.value);
  media.playbackRate = db.rate;
  save();
};
async function cache(e) {
  if (db.offline[e.URL]) {
    await api("remove", { key: e.URL });
    delete db.offline[e.URL];
    if (e.URL.startsWith("local:")) {
      db.recent = db.recent.filter((x) => x.URL !== e.URL);
      delete db.liked[e.URL];
      queue = queue.filter((x) => x.URL !== e.URL || e.URL === current?.URL);
    }
  } else {
    if (e.URL.startsWith("local:")) return importLocal();
    toast("正在下载 " + e.Title);
    const url = e.YouTube ? (await api("youtube", { url: e.URL })).URL : e.URL;
    const id = await api("download", { key: e.URL, url });
    db.offline[e.URL] = { id, episode: e };
    toast("下载完成");
  }
  save();
  render();
}
function report(e) {
  toast(e.message || String(e));
}
async function act(a, n) {
  if (Object.hasOwn(libraryActions, a)) return libraryActions[a](n);
  if (Object.hasOwn(learningActions, a)) return learningActions[a](n);
  if (Object.hasOwn(playerActions, a)) return playerActions[a](n);
  if (menu.some((m) => m[0] === a)) return go(a);
  const e = n === "" ? current : items[n];
  switch (a) {
    case "dismiss":
      importID++;
      $("#importStatus").hidden = true;
      return;
    case "retryImport":
      return openFeed(retryURL);
    case "close":
      return dialog.close();
    case "page":
      offset = Number(n);
      view.scrollTop = 0;
      return render();
    case "back":
      if (!historyStack.length) return go("home");
      [page, feed, results, offset, libraryTerm, libraryFilter] =
        historyStack.pop();
      return render();
    case "sub":
      return go("feed", db.feeds[n]);
    case "slide":
      slide = Number(n);
      $(".hero").outerHTML = hero();
      return;
    case "open":
      return openFeed((page === "results" ? results : featured)[n][2]);
    case "add":
      modal(
        "添加订阅",
        `<p>输入播客名称、RSS、Apple Podcasts、小宇宙、YouTube 链接或 @频道名。</p><input id="link" autofocus placeholder="https://…"><div class="row wrap">${btn("find", "Search", "查找节目", "", "primary")}${btn("manage", "Library", "订阅迁移")}${btn("localFile", "Headphones", "本地音视频")}</div>`,
      );
      return;
    case "find": {
      let v = $("#link").value.trim();
      dialog.close();
      return search(v);
    }
    case "subscribe":
      if (!db.feeds.some((f) => f.URL === feed.URL)) db.feeds.unshift(feed);
      save();
      return render();
    case "unsubscribe":
      db.feeds = db.feeds.filter((f) => f.URL !== feed.URL);
      save();
      return render();
    case "refresh":
      return refresh(true);
    case "settings":
      return settings();
    case "forget":
      dialog.close();
      await api("secret", { base: db.base });
      return toast("密钥已删除");
    case "apply": {
      const base = $("#base").value.trim().replace(/\/+$/, "");
      const secret = $("#secret").value;
      if (!/^https?:\/\//i.test(base)) return $("#base").focus();
      Object.assign(db, {
        base,
        model: $("#model").value.trim(),
        cloud: $("#cloud").value.trim(),
        whisper: $("#whisper").value.trim(),
        translator: $("#translator").value,
        lang: $("#lang").selectedIndex,
      });
      dialog.close();
      save();
      localize();
      now();
      render();
      if (secret) await api("secret", { base, secret });
      return toast("设置已保存");
    }
    case "like":
      if (db.liked[e.URL]) delete db.liked[e.URL];
      else db.liked[e.URL] = e;
      save();
      return render();
    case "cache":
      if (db.offline[e.URL]) {
        modal(
          "移除离线副本？",
          `<p>${esc(e.Title)}</p><p>保留字幕、笔记和原始文件。</p>${btn("removeCopy", "Trash2", "确认移除")}`,
        );
        dialog.querySelector("[data-a=removeCopy]").onclick = (ev) => {
          ev.stopPropagation();
          dialog.close();
          cache(e).catch(report);
        };
        return;
      }
      return cache(e);
    case "play":
      return play(e, items);
    case "episode":
      return current ? go("episode") : go("home");
    case "toggle":
      if (!source) return current ? play(current, queue) : go("library");
      return media.paused ? media.play() : media.pause();
    case "prev":
      return step(-1);
    case "next":
      return step(1);
    case "rew":
      media.currentTime = Math.max(0, media.currentTime - 15);
      return;
    case "fwd":
      media.currentTime += 15;
      return;
    default:
      return studyAction(a, n);
  }
}
document.onclick = (event) => {
  let b = event.target.closest("button[data-a]");
  if (b && !b.disabled) {
    b.disabled = true;
    act(b.dataset.a, b.dataset.n ?? "")
      .catch(report)
      .finally(() => (b.disabled = false));
  }
};
document.onkeydown = (e) => {
  if (e.key === "Enter" && e.target.id === "link") act("find").catch(report);
  if (
    dialog.open ||
    /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) ||
    e.metaKey ||
    e.ctrlKey ||
    e.altKey
  )
    return;
  if (current && ["ArrowLeft", "ArrowRight"].includes(e.code)) {
    e.preventDefault();
    act(e.code === "ArrowLeft" ? "rew" : "fwd").catch(report);
    return;
  }
  if (e.code === "Space" && e.target === document.body) {
    e.preventDefault();
    act("toggle").catch(report);
  }
};
$("#search").onsubmit = (e) => {
  e.preventDefault();
  search($("#query").value.trim()).catch(report);
};
document
  .querySelectorAll("[data-i]")
  .forEach((el) => el.insertAdjacentHTML("afterbegin", icons[el.dataset.i]));
async function init() {
  stats = (await api("load", { key: "stats" })) || { days: {}, finished: {} };
  positions = (await api("load", { key: "progress" })) || {};
  db = (await api("load", { key: "library" })) || {
    feeds: [],
    recent: [],
    liked: {},
    offline: {},

    base: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    whisper: "base",
    translator: "Google",
  };
  modelInfo = await api("asrInfo");
  $("#speed").value = db.rate || 1;
  localize();
  now();
  render();
  refresh();
  setInterval(() => refresh(), 3600000);
}
init().catch(report);
