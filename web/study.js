let follow = true,
  live = -2;
function highlight() {
  if (!detail || !current) return;
  const t = media.currentTime - (detail.delay || 0);
  if (
    loopIndex >= 0 &&
    detail.lines[loopIndex] &&
    !media.paused &&
    t >= cueEnd(detail.lines, loopIndex)
  ) {
    media.currentTime = cueTime(loopIndex);
    return;
  }
  const idx = activeCue(detail.lines, t);
  if (live === idx) return;
  live = idx;
  drawVideoCaption(idx);
  if (page !== "episode" || tab !== "字幕") return;
  $(".cue.live")?.classList.remove("live");
  const el = $("#c" + idx);
  if (!el || el.hidden) return;
  el.classList.add("live");
  if (
    follow &&
    !media.paused &&
    (el.getBoundingClientRect().bottom >
      view.getBoundingClientRect().bottom - 40 ||
      el.getBoundingClientRect().top < view.getBoundingClientRect().top)
  )
    el.scrollIntoView({ block: "center", behavior: "smooth" });
}
function article(s) {
  return (
    '<div class="article">' +
    esc(s).replace(/\[?(\d{1,3}:\d{2}(?::\d{2})?)\]?/g, (_, t) =>
      btn("jump", "", t, seconds(t)),
    ) +
    "</div>"
  );
}
function study() {
  if (page !== "episode") return;
  const e = current,
    d = detail;
  let html = `<div class="row"><div class="grow"><small>${esc(e.show)}</small><h2 style="margin:5px 0">${esc(e.Title)}</h2></div>${btn("like", "Heart", "", "", db.liked[e.URL] ? "on" : "")}${btn("cache", db.offline[e.URL] ? "Trash2" : "Download")}${channelURL ? btn("channel", "Rss", "频道") : ""}</div><div class="row tab">${["字幕", "AI 导读", "精读", "问答", "笔记"].map((x, i) => btn("tab", ["Captions", "Sparkles", "BookOpen", "MessageCircle", "Library"][i], x, x, tab === x ? "active" : "")).join("")}</div>`;
  if (!d) {
    view.innerHTML = html + "<p>正在载入…</p>";
    return;
  }
  if (tab === "字幕") {
    html += '<input hidden id="file" type="file" accept=".srt,.vtt,.json">';
    if (!d.lines.length || showEngine || asrTask?.key === e.URL) {
      if (d.lines.length && !asrTask)
        html += btn("enginePanel", "ChevronLeft", "返回字幕");
      html += asrPanel();
    } else {
      html += `<div class="row wrap">${["双语", "原文", "中文"].map((x) => btn("mode", "", x, x, mode === x ? "active" : "")).join("")}<span class="grow"></span>${btn("follow", "", follow ? "跟随中" : "跟随播放")}${btn("translate", "Languages", "翻译")}${btn("enginePanel", "Mic", "重新转写")}${btn("import", "Plus", "导入")}</div>`;
      html += cueTools();
      html += d.lines
        .map(
          (l, i) =>
            `<div class="cue" id="c${i}"><time>${fmt(cueTime(i))}</time><button class="grow" data-a="jump" data-n="${cueTime(i)}">${mode !== "中文" || !l.zh ? esc(l.text) : ""}${mode !== "原文" && l.zh ? "<p>" + esc(l.zh) + "</p>" : ""}</button>${btn("loop", "RefreshCw", "", i, loopIndex === i ? "active" : "")}${btn("note", "BookOpen", "", i)}${btn("poster", "Image", "", i)}${btn("copyLine", "Copy", "", i)}</div>`,
        )
        .join("");
    }
  } else if (tab === "笔记") {
    html += notesPanel();
  } else if (tab === "问答") {
    html += `<div class="row">${btn("clear", "Plus", "新对话")}<span class="grow"></span>${btn("retry", "RefreshCw", "重新回答")}</div>`;
    html += d.chat
      .map(
        ([q, a], i) =>
          `<h3>${esc(q)}</h3>${article(a)}<div class="row">${btn("edit", "", "编辑重问", i)}${btn("copy", "Copy", "复制", i)}${btn("plain", "", "移除时间戳复制", i)}</div><hr>`,
      )
      .join("");
    html += `<textarea id="question" placeholder="这一集有哪些值得关注的观点？"></textarea>${btn("ask", "Sparkles", "提问", "", "primary")}`;
  } else {
    const field = tab === "精读" ? "essay" : "guide";
    html += `<div class="row">${btn("generate", "Sparkles", d[field] ? "重新生成" : "生成" + tab, field, "primary")}${d[field] ? btn("read", "Volume2", "朗读 / 停止", field) + btn("copy", "Copy", "复制", field) : ""}</div>${article(d[field] || "请先准备字幕，并在设置中配置模型。")}`;
  }
  view.innerHTML = html;
  if ($("#cueQuery")) {
    $("#cueQuery").oninput = filterCues;
    if (cueQuery) filterCues();
  }
  bindEngine();
  live = -2;
  highlight();
}
function ai(text) {
  return api("ai", { text, base: db.base, model: db.model });
}
async function translate(d, key) {
  for (let i = 0; i < d.lines.length; i += 12) {
    const part = d.lines.slice(i, i + 12).filter((x) => !x.zh);
    if (!part.length) continue;
    toast("翻译中 " + (i + 1) + " / " + d.lines.length);
    const input = part.map((x) => x.text).join("\n");
    const res =
      db.translator === "AI"
        ? await ai("逐行翻译成简体中文，每行对应一条，只输出译文：\n" + input)
        : await api("translate", { text: input });
    let arr = res.trim().split("\n").filter(Boolean);
    if (arr.length !== part.length) {
      if (db.translator === "AI") throw Error("模型返回行数错误，请重试");
      arr = [];
      for (const l of part) arr.push(await api("translate", { text: l.text }));
    }
    part.forEach((l, n) => (l.zh = arr[n]));
    await save(key, d);
  }
  toast("翻译完成");
}
async function studyAction(a, n) {
  const d = detail,
    e = current,
    key = e.URL;
  const copy = async (text) => {
    await navigator.clipboard.writeText(text);
    toast("已复制");
  };
  switch (a) {
    case "channel":
      return openFeed(channelURL);
    case "tab":
      tab = n;
      return study();
    case "mode":
      mode = n;
      return study();
    case "follow":
      follow = !follow;
      return study();
    case "jump":
      loopIndex = -1;
      $(".cue .active")?.classList.remove("active");
      media.currentTime = +n;
      return media.play();
    case "copyLine":
      return copy([d.lines[n].text, d.lines[n].zh].filter(Boolean).join("\n"));
    case "copy":
    case "plain": {
      const text = d[n] || d.chat[n][1];
      return copy(
        a === "plain" ? text.replace(/\[?\d+:\d{2}(:\d{2})?\]?/g, "") : text,
      );
    }
    case "poster":
      return poster(e, d.lines[n]);
    case "read":
      if (speechSynthesis.speaking) return speechSynthesis.cancel();
      return speechSynthesis.speak(new SpeechSynthesisUtterance(d[n]));
    case "clear":
      d.chat = [];
      save(key, d);
      return study();
    case "edit":
      $("#question").value = d.chat[n][0];
      return $("#question").focus();
    case "import": {
      const file = $("#file");
      file.onchange = async () => {
        try {
          if (!file.files.length) return;
          const lines = parseCaptions(await file.files[0].text());
          if (!lines.length) throw Error("未识别出时间轴");
          showEngine = false;
          loopIndex = -1;
          cueQuery = "";
          d.delay = 0;
          d.lines = lines;
          save(key, d);
          study();
        } catch (err) {
          report(err);
        }
      };
      return file.click();
    }
    case "cloud":
      return modal(
        "云端转写",
        `<p>将使用 ffmpeg 提取整集音频并发送到 ${esc(db.base)} 进行识别。服务商可能收取费用。</p>${btn("upload", "Mic", "发送音频并转写", "", "primary")}`,
      );
    case "enginePanel":
      showEngine = !showEngine;
      return study();
    case "stopASR":
      if (asrTask?.token) return api("cancel", { key: asrTask.token });
      return;
    case "upload":
      dialog.close();
      return runASR(true);
    case "asr":
      return runASR(false);
  }
  if (!d.lines.length) return toast("请先导入字幕或转写音频");
  if (a === "translate") {
    await translate(d, key);
    return study();
  }
  const transcript = d.lines
    .map((l) => "[" + fmt(l.t) + "] " + l.text)
    .join("\n");
  if (a === "generate") {
    toast("正在生成…");
    d[n] = await ai(
      (n === "guide"
        ? "用简体中文写一句话总结、时间线、核心观点、原话和推荐先听片段，每项带时间戳。"
        : "以中文撰写一篇结构清晰的精读长文，解释论证、背景、重要原话与启示，保留时间戳。") +
        "\n" +
        transcript,
    );
  } else if (a === "ask" || a === "retry") {
    const q = a === "ask" ? $("#question").value.trim() : d.chat.at(-1)?.[0];
    if (!q) return toast("请输入问题");
    toast("正在分析文字稿…");
    const answer = await ai(
      "文字稿：\n" +
        transcript +
        "\n对话：" +
        JSON.stringify(d.chat.slice(-4)) +
        "\n请用中文回答并引用原文时间戳：" +
        q,
    );
    if (a === "retry") d.chat.pop();
    d.chat.push([q, answer]);
  } else return;
  save(key, d);
  study();
  toast("已生成");
}
async function poster(e, l) {
  modal(
    "金句海报",
    `<div class="row"><select id="theme">${["晨曦", "奶油", "深海", "暮紫", "玫瑰"].map((x) => "<option>" + x + "</option>").join("")}</select><select id="font"><option>sans-serif</option><option>serif</option><option>monospace</option><option>楷体</option><option>宋体</option></select>${btn("savePoster", "Download", "保存 PNG")}</div><br><canvas width="900" height="1100"></canvas>`,
  );
  const c = $("canvas"),
    g = c.getContext("2d"),
    img = new Image();
  const u = new URL(e.Link || e.URL);
  if (e.YouTube) u.searchParams.set("t", Math.floor(l.t));
  else u.hash = "t=" + Math.floor(l.t);
  img.src = URL.createObjectURL(await api("qr", { url: String(u) }));
  await img.decode();
  URL.revokeObjectURL(img.src);
  function draw() {
    const i = $("#theme").selectedIndex;
    const sky = g.createLinearGradient(250, 0, 590, 1100);
    sky.addColorStop(0, "#244994");
    sky.addColorStop(0.63, "#446fc6");
    sky.addColorStop(0.82, "#82a7fc");
    sky.addColorStop(1, "#ffc89d");
    g.fillStyle = [sky, "#f7eccf", "#113763", "#472b66", "#872f46"][i];
    g.fillRect(0, 0, 900, 1100);
    g.fillStyle = i === 1 ? "#3a3326" : "white";
    g.font = "bold 32px sans-serif";
    g.fillText("OmniCast   /   " + fmt(l.t), 64, 90);
    g.font = "46px " + $("#font").value;
    let line = "",
      y = 215;
    for (let ch of l.zh || l.text) {
      if (g.measureText(line + ch).width > 760) {
        g.fillText(line, 64, y);
        y += 66;
        line = "";
        if (y > 820) {
          g.fillText("…", 64, y);
          break;
        }
      }
      line += ch;
    }
    g.fillText(line, 64, y);
    g.font = "28px sans-serif";
    g.fillText(e.Title, 64, 990, 580);
    g.drawImage(img, 685, 900, 160, 160);
  }
  $("#theme").onchange = $("#font").onchange = draw;
  draw();
}
