let sleepEnd = false,
  deadline = 0,
  sleepTick = null,
  imports = [];
function setSleep(value) {
  clearInterval(sleepTick);
  sleepEnd = value === "end";
  deadline = Number(value) > 0 ? Date.now() + Number(value) * 60000 : 0;
  const timer = $("#timer");
  function tick() {
    if (deadline && Date.now() >= deadline) {
      media.pause();
      setSleep(0);
      toast("睡眠定时已结束");
      return;
    }
    const status = sleepEnd
      ? "本集结束"
      : deadline
        ? Math.ceil((deadline - Date.now()) / 60000) + " 分钟"
        : "";
    timer.title = status || "睡眠定时";
    timer.classList.toggle("active", !!status);
    if ($("#remaining")) $("#remaining").textContent = status || "未开启";
  }
  tick();
  if (deadline) sleepTick = setInterval(tick, 1000);
}
function queueIndex() {
  return queue.findIndex((x) => x.URL === current?.URL);
}
let queueStart = 0;
function showQueue() {
  const start = queueIndex() + 1;
  const count = queue.length - start;
  if (queueStart >= count) queueStart = Math.max(0, queueStart - 40);
  const page = queue.slice(start + queueStart, start + queueStart + 40);
  const rows = page
    .map((item, n) => {
      const i = n + start + queueStart;
      return `<div class="row queued"><button class="grow clip" data-a="playQueue" data-n="${i}">${esc(item.Title)}</button>${i > start ? btn("moveUp", "", "↑", i) : ""}${i < queue.length - 1 ? btn("moveDown", "", "↓", i) : ""}${btn("dequeue", "X", "", i)}</div>`;
    })
    .join("");
  modal(
    "播放队列",
    `<h3>${esc(current?.Title || "尚未播放")}</h3><div class="row"><span class="grow">接下来 · ${count}</span>${queueStart ? btn("earlier", "ChevronLeft") : ""}${count > queueStart + 40 ? btn("later", "ChevronRight") : ""}${count ? btn("emptyQueue", "Trash2", "清空待播") : ""}</div>${rows || "<p>从单集列表点击队列图标添加下一集。</p>"}`,
  );
}
function moveItem(i, delta) {
  const to = i + delta;
  if (
    i > queueIndex() &&
    to > queueIndex() &&
    to < queue.length &&
    i < queue.length
  ) {
    const [e] = queue.splice(i, 1);
    queue.splice(to, 0, e);
  }
  showQueue();
}
function outlineXML(feeds) {
  const encode = (x) =>
    String(x).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0"><head><title>OmniCast</title></head><body>\n' +
    feeds
      .map(
        (f) =>
          `<outline type="rss" text="${encode(f.Title)}" xmlUrl="${encode(f.URL)}"/>`,
      )
      .join("\n") +
    "\n</body></opml>"
  );
}
function parseList(raw) {
  let list = [];
  if (/^\s*</.test(raw)) {
    const xml = new DOMParser().parseFromString(raw, "application/xml");
    if (xml.querySelector("parsererror")) throw Error("OPML 文件格式错误");
    list = [...xml.querySelectorAll("outline")].map((el) => [
      el.getAttribute("text") || el.getAttribute("title"),
      el.getAttribute("xmlUrl") || el.getAttribute("xmlurl"),
    ]);
  } else if (/^\s*[\[{]/.test(raw)) {
    const data = JSON.parse(raw);
    list = (data.subscriptions || data).map((x) => [
      x.name || x.channelName,
      x.url || (x.id ? "https://www.youtube.com/channel/" + x.id : ""),
    ]);
  } else {
    for (const line of raw.split(/\r?\n/)) {
      const url = line.match(/https?:\/\/[^\s",]+/i)?.[0];
      if (url) list.push([line.split(",")[2]?.replace(/^"|"$/g, ""), url]);
    }
  }
  const unique = new Map();
  for (const [title, url] of list) {
    if (!/^https?:\/\//i.test(url)) continue;
    try {
      const u = new URL(url);
      if (!u.username && !u.password)
        unique.set(u.href, { title: title || url, url: u.href });
    } catch {}
  }
  return [...unique.values()];
}
function manage() {
  modal(
    "订阅迁移",
    `<p>从其他播客应用导入 OPML、YouTube 订阅 CSV、NewPipe JSON 或每行一个网址的文本。</p><input type="file" id="importList" accept=".opml,.xml,.csv,.json,.txt"><div id="review"></div>${db.feeds.length ? btn("writeFeeds", "Download", "导出订阅 OPML") : ""}`,
  );
  $("#importList").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      if (file.size > 5 * 1024 * 1024) throw Error("请选择 5 MB 以内的文件");
      const known = new Set(db.feeds.map((f) => f.URL));
      imports = parseList(await file.text()).filter((x) => !known.has(x.url));
      $("#review").innerHTML = imports.length
        ? `<div class="row">${btn("selectImports", "", "全选 / 取消")}${btn("subscribeMany", "Plus", "订阅选中节目", "", "primary")}</div><div class="checks">${imports.map((x, i) => `<label><input type="checkbox" value="${i}"><span class="clip" title="${esc(x.url)}">${esc(x.title)}</span></label>`).join("")}</div>`
        : "<p>没有可新增的订阅</p>";
    } catch (err) {
      $("#review").textContent = err.message;
    }
  };
}
async function subscribeMany() {
  const review = $("#review");
  const list = [...review.querySelectorAll("input:checked")].map(
    (el) => imports[+el.value],
  );
  if (!list.length) return;
  const failed = [];
  let added = 0;
  $("#importList").disabled = true;
  for (const [i, item] of list.entries()) {
    if (!dialog.open || !review.isConnected) break;
    review.textContent = `正在导入 ${i + 1} / ${list.length} · ${item.title}`;
    try {
      const f = await api("feed", { url: item.url });
      delete f.Stream;
      if (db.feeds.some((x) => x.URL === f.URL)) continue;
      db.feeds.push(f);
      added++;
      await save();
      nav();
    } catch {
      failed.push(item.title);
    }
  }
  if (page === "library") render();
  if (review.isConnected) {
    if (db.feeds.length && !dialog.querySelector("[data-a=writeFeeds]"))
      dialog.insertAdjacentHTML(
        "beforeend",
        btn("writeFeeds", "Download", "导出订阅 OPML"),
      );
    $("#importList").disabled = false;
    review.textContent = `已新增 ${added} 个节目${failed.length ? "，失败：" + failed.join("、") : ""}`;
  }
}
const playerActions = {
  timer: () =>
    modal(
      "睡眠定时",
      `<p id="remaining">${esc($("#timer").title === "睡眠定时" ? "未开启" : $("#timer").title)}</p><div class="row wrap">${[15, 30, 45, 60].map((x) => btn("sleep", "", x + " 分钟", x)).join("")}${btn("sleep", "", "本集结束", "end")}${btn("sleep", "", "关闭", 0)}</div>`,
    ),
  sleep: (n) => {
    setSleep(n);
    dialog.close();
  },
  playlist: () => {
    queueStart = 0;
    showQueue();
  },
  enqueue: (n) => {
    const e = items[n];
    if (!current) return play(e, [e]);
    if (e.URL === current.URL) return toast("这集正在播放");

    queue = queue.filter((x) => x.URL !== e.URL);
    queue.splice(queueIndex() + 1, 0, e);
    toast("已设为下一集");
  },
  playQueue: (n) => {
    dialog.close();
    return play(queue[n], queue);
  },
  earlier: () => {
    queueStart -= 40;
    showQueue();
  },
  later: () => {
    queueStart += 40;
    showQueue();
  },
  dequeue: (n) => {
    if (+n > queueIndex()) queue.splice(+n, 1);
    showQueue();
  },
  moveUp: (n) => moveItem(+n, -1),
  moveDown: (n) => moveItem(+n, 1),
  emptyQueue: () => {
    queue.splice(queueIndex() + 1);
    queueStart = 0;
    showQueue();
  },
  manage,
  writeFeeds: () => exportText("OmniCast", "opml", outlineXML(db.feeds)),
  selectImports: () => {
    const boxes = [...document.querySelectorAll("#review input")],
      all = boxes.every((x) => x.checked);
    boxes.forEach((x) => (x.checked = !all));
  },
  subscribeMany,
};
