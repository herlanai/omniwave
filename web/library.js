let stats = { days: {}, finished: {} },
  lastTick = 0,
  libraryFilter = "",
  libraryTerm = "";
function trackListen() {
  const now = performance.now();
  if (
    lastTick &&
    current &&
    !media.paused &&
    !media.seeking &&
    media.readyState >= 2
  ) {
    const date = new Date().toLocaleDateString("sv-SE");
    stats.days[date] =
      (stats.days[date] || 0) + Math.min(now - lastTick, 2000) / 1000;
  }
  lastTick = now;
}
function listenStats() {
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = new Date();
    day.setDate(day.getDate() - 6 + i);
    const key = day.toLocaleDateString("sv-SE");
    return { key, value: stats.days[key] || 0 };
  });
  const max = Math.max(...days.map((x) => x.value), 1);
  const total = Object.values(stats.days).reduce((a, b) => a + b, 0);
  modal(
    "收听统计",
    `<p>累计收听 ${Math.floor(total / 60)} 分钟 · 已听完 ${Object.keys(stats.finished).length} 集</p><div class="week">${days.map((d) => `<div><small>${fmt(d.value)}</small><div style="height:${Math.max(2, Math.round((100 * d.value) / max))}px"></div><small>${d.key.slice(5)}</small></div>`).join("")}</div><p>近 7 天实际播放时长，按本机日期统计。仅含启用此功能后的记录。</p>`,
  );
}
function filtered(list) {
  const term = libraryTerm.trim().toLowerCase();
  return list.filter(
    (e) =>
      (!term ||
        [e.show, e.Title, e.Date].join(" ").toLowerCase().includes(term)) &&
      (!libraryFilter ||
        (libraryFilter === "finished"
          ? stats.finished[e.URL]
          : libraryFilter === "playing"
            ? positions[e.URL] && !stats.finished[e.URL]
            : !stats.finished[e.URL])),
  );
}
function filterBar() {
  return `<form id="librarySearch"><i>${icons.Search}</i><input type="search" id="libraryTerm" placeholder="在此列表搜索节目、单集或日期" value="${esc(libraryTerm)}"><select id="libraryFilter" aria-label="收听状态"><option value="">全部状态</option><option value="new">未听完</option><option value="playing">收听中</option><option value="finished">已听完</option></select>${btn("filter", "", "搜索")}</form>`;
}
function bindFilter() {
  $("#libraryFilter").value = libraryFilter;
  $("#libraryFilter").onchange = libraryActions.filter;
  $("#librarySearch").onsubmit = (e) => {
    e.preventDefault();
    libraryActions.filter();
  };
  $("#libraryTerm").oninput = (e) => {
    if (!e.target.value) libraryActions.filter();
  };
}
function continuePlaying() {
  const item = db.recent.find(
    (e) => positions[e.URL] > 0 && !stats.finished[e.URL],
  );
  if (!item) return "";
  const idx = db.recent.indexOf(item);
  return `<button class="resume" data-a="resume" data-n="${idx}">${thumb(item.Image)}<span class="grow clip"><small>继续收听 · ${fmt(positions[item.URL])}</small><span class="clip">${esc(item.Title)}</span></span>${icons.CirclePlay}</button>`;
}
function manageModel() {
  modal(
    "本地模型",
    `<h3>Qwen3-ASR 0.6B · Q8</h3><p>${modelInfo.ready ? "模型已就绪，可离线使用。移除模型不会删除已生成的字幕。" : "首次从 Hugging Face 或镜像下载并校验约 960 MiB。"} </p><p id="modelStage"></p>${modelInfo.ready ? btn("deleteModel", "Trash2", "移除本地模型") : btn("installModel", "Download", "下载模型", "", "primary")}`,
  );
}
function importLocal() {
  dialog.close();
  const input = $("#localFile");
  input.value = "";
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    try {
      toast("正在复制到离线下载…");
      const r = await fetch(
        "/api/import?name=" + encodeURIComponent(file.name),
        { method: "POST", headers: { "X-Omnicast": "1" }, body: file },
      );
      if (!r.ok) throw Error(await r.text());
      const { id, key } = await r.json();
      const episode = {
        URL: key,
        Title: file.name,
        show: "本地音视频",
        Date: new Date(file.lastModified).toISOString().slice(0, 10),
      };
      db.offline[key] = { id, episode };
      await save();
      $("#toast").hidden = true;
      await play(episode, [episode]);
    } catch (err) {
      report(err);
    }
  };
  input.click();
}
const libraryActions = {
  localFile: importLocal,
  stats: listenStats,
  filter: () => {
    libraryTerm = $("#libraryTerm").value;
    libraryFilter = $("#libraryFilter").value;
    offset = 0;
    render();
  },
  resume: (n) => play(db.recent[n], [db.recent[n]]),
  finish: (n) => {
    const url = items[n].URL;
    if (stats.finished[url]) delete stats.finished[url];
    else {
      stats.finished[url] = Date.now();
      positions[url] = 0;
      save("progress", positions);
    }
    save("stats", stats);
    render();
  },
  modelManager: manageModel,
  installModel: async () => {
    const stage = $("#modelStage");
    try {
      await api("installModel", {}, (_, s) => {
        stage.textContent = s?.startsWith("model:")
          ? "下载进度 " + s.slice(6) + "%"
          : "正在连接…";
      });
      modelInfo = await api("asrInfo");
      if (stage.isConnected) manageModel();
      study();
    } catch (e) {
      stage.textContent = e.message;
    }
  },
  deleteModel: () =>
    modal(
      "确认移除本地模型？",
      btn("confirmModel", "Trash2", "移除 960 MiB 模型"),
    ),
  confirmModel: async () => {
    if (asrTask) {
      dialog.close();
      return toast("转写中，请稍后重试");
    }
    await api("deleteModel");
    modelInfo = await api("asrInfo");
    dialog.close();
    study();
    toast("已移除模型");
  },
};
