let loopIndex = -1,
  cueQuery = "";
const defaultStyle = {
  original: "#ffffff",
  translation: "#ffda99",
  size: 16,
  opacity: 68,
  visible: true,
};
function drawVideoCaption(index) {
  const box = $("#videoCaption");
  const style = db.captionStyle || defaultStyle;
  const line = detail?.lines[index];
  if (!line || !style.visible || $("#dock").hidden) {
    box.replaceChildren();
    return;
  }
  box.style.fontSize = style.size + "px";
  box.style.background = "rgba(0,0,0," + style.opacity / 100 + ")";
  box.replaceChildren();
  const add = (text, color) => {
    const span = document.createElement("span");
    span.textContent = text;
    span.style.color = color;
    box.append(span);
  };
  if (mode !== "中文" || !line.zh) add(line.text, style.original);
  if (mode !== "原文" && line.zh) add(line.zh, style.translation);
}
function stylePanel() {
  const s = db.captionStyle || defaultStyle;
  modal(
    "字幕显示与校时",
    `<p>时间偏移只应用于本集，正值让字幕稍后出现。</p>
 <label>时间偏移（秒）<input type="number" id="delay" step=".1" min="-600" max="600" value="${detail.delay || 0}"></label>
 <div class="row palette"><label>原文<input type="color" id="original" value="${s.original}"></label><label>译文<input type="color" id="translation" value="${s.translation}"></label>
 <label><input type="checkbox" id="visible" ${s.visible ? "checked" : ""}> 视频内字幕</label></div>
 <label>视频字号<input type="range" id="size" min="12" max="32" value="${s.size}"></label>
 <label>背景不透明度<input id="opacity" type="range" min="0" max="100" value="${s.opacity}"></label>
 <div class="sample"><div><span>Listen closely.</span><br><span>仔细听。</span></div></div><div class="row wrap">${btn("styleSave", "Check", "保存", "", "primary")}${btn("styleReset", "RotateCcw", "恢复默认")}</div>`,
  );
  dialog.querySelectorAll("input").forEach((el) => (el.oninput = previewStyle));
  previewStyle();
}
function readStyle() {
  return {
    size: +$("#size").value,
    opacity: +$("#opacity").value,
    visible: $("#visible").checked,
    original: $("#original").value,
    translation: $("#translation").value,
  };
}
function previewStyle() {
  const s = readStyle();
  $(".sample div").style.background = "rgba(0,0,0," + s.opacity / 100 + ")";
  $(".sample div").style.fontSize = s.size + "px";
  $(".sample span").style.color = s.original;
  $(".sample span:last-child").style.color = s.translation;
}
async function exportText(title, key, text) {
  const name = await api("export", { url: title, key, text });
  dialog.close();
  toast("已保存至下载文件夹 · " + name);
}
function exportPanel() {
  modal(
    "导出字幕",
    `<div class="row"><select id="outFmt">${["srt", "vtt", "ass", "txt", "json"].map((f) => `<option value="${f}">${f.toUpperCase()}</option>`).join("")}</select><select id="outLang">${["双语", "原文", "中文"].map((l) => `<option value="${l}" ${mode === l ? "selected" : ""}>${tr(l)}</option>`).join("")}</select></div>
 <pre id="preview"></pre><p>导出到下载文件夹。仅导出中文时会跳过尚未翻译的句子。</p>${btn("writeCaptions", "Download", "导出", "", "primary")}`,
  );
  function preview() {
    const text = exportCaptions(
      detail.lines.slice(0, 5),
      $("#outFmt").value,
      $("#outLang").value,
      detail.delay,
    );
    $("#preview").textContent =
      text.split("[Events]\n").at(-1) || "前五句暂无译文";
  }
  $("#outFmt").onchange = $("#outLang").onchange = preview;
  preview();
}
function cueTools() {
  return `<div class="row wrap cue-tools"><input class="grow" type="search" id="cueQuery" placeholder="搜索原文或译文" value="${esc(cueQuery)}"><small id="matches"></small>${btn("style", "Captions", "显示与校时")}${btn("export", "Download", "导出字幕")}</div>`;
}
function filterCues() {
  if (!$("#cueQuery")) return;
  cueQuery = $("#cueQuery").value;
  const term = cueQuery.trim().toLocaleLowerCase();
  let count = 0;
  document.querySelectorAll(".cue").forEach((el, i) => {
    const l = detail.lines[i];
    el.hidden =
      !!term &&
      ![l.text, l.zh || ""].some((v) => v.toLocaleLowerCase().includes(term));
    if (!el.hidden) count++;
  });
  $("#matches").textContent = term ? count + " 条" : "";
}
function notesPanel() {
  const notes = detail.notes || [];
  return (
    `<div class="row wrap">${btn("note", "Plus", "记下当前位置", -1, "primary")}${notes.length ? btn("exportNotes", "Download", "导出笔记") : ""}</div>` +
    (notes
      .map(
        (note, n) =>
          `<div class="note"><div class="row">${btn("jump", "Play", fmt(note.t), note.t)}<span class="grow"></span>${btn("editNote", "", "编辑", n)}${btn("removeNote", "Trash2", "", n)}</div><p>${esc(note.quote)}</p>${esc(note.text)}</div>`,
      )
      .join("") ||
      '<p class="empty">在字幕旁点笔记图标，可摘录原句并记录想法。</p>')
  );
}
function noteEditor(i, edit = false) {
  const line = detail.lines[i];
  const note = edit
    ? detail.notes[i]
    : {
        t: line ? cueTime(i) : media.currentTime,
        quote: line ? captionText(line, "双语") : "",
        text: "",
      };
  modal(
    "时间戳笔记",
    `<p>${fmt(note.t)}　${esc(note.quote)}</p><textarea rows="5" autofocus id="memo" placeholder="写下你的想法…">${esc(note.text)}</textarea>${btn("saveNote", "Check", "保存", "", "primary")}`,
  );
  const d = detail,
    key = current.URL;
  $("#memo").oninput = () => $("#memo").setCustomValidity("");
  dialog.querySelector('[data-a="saveNote"]').onclick = (event) => {
    event.stopPropagation();
    const text = $("#memo").value.trim();
    if (!text && !note.quote) {
      $("#memo").setCustomValidity("请输入笔记");
      $("#memo").reportValidity();
      return;
    }
    d.notes ??= [];
    if (edit) d.notes[i] = { ...note, text };
    else d.notes.push({ ...note, text });
    d.notes.sort((a, b) => a.t - b.t);
    save(key, d);
    dialog.close();
    study();
    toast("笔记已保存");
  };
}
function cueTime(i) {
  return Math.max(0, detail.lines[i].t + (detail.delay || 0));
}
const learningActions = {
  style: stylePanel,
  styleReset: () => {
    for (const [k, v] of Object.entries(defaultStyle)) {
      if (k === "visible") $("#visible").checked = v;
      else $("#" + k).value = v;
    }
    $("#delay").value = 0;
    previewStyle();
  },
  styleSave: () => {
    if (!$("#delay").reportValidity()) return;
    detail.delay = +$("#delay").value;
    db.captionStyle = readStyle();
    save();
    save(current.URL, detail);
    dialog.close();
    study();
  },
  export: exportPanel,
  writeCaptions: () => {
    const format = $("#outFmt").value;
    const data = exportCaptions(
      detail.lines,
      format,
      $("#outLang").value,
      detail.delay,
    );
    if (!data) {
      $("#preview").textContent = "没有可导出的译文，请先翻译或选择原文。";
      return;
    }
    return exportText(current.Title, format, data);
  },
  loop: (n) => {
    loopIndex = loopIndex === +n ? -1 : +n;
    study();
    if (loopIndex >= 0) {
      media.currentTime = cueTime(loopIndex);
      return media.play();
    }
  },
  note: (n) => noteEditor(+n),
  editNote: (n) => noteEditor(+n, true),
  removeNote: (n) => {
    modal("删除这条笔记？", btn("confirmRemoveNote", "Trash2", "确认删除", n));
  },
  confirmRemoveNote: (n) => {
    detail.notes.splice(+n, 1);
    save(current.URL, detail);
    dialog.close();
    study();
  },
  exportNotes: () =>
    exportText(
      current.Title + "-笔记",
      "md",
      "# " +
        current.Title +
        "\n\n" +
        detail.notes
          .map(
            (l) =>
              "## " +
              fmt(l.t) +
              "\n\n> " +
              l.quote.replace(/\n/g, "\n> ") +
              "\n\n" +
              l.text,
          )
          .join("\n\n"),
    ),
  savePoster: () =>
    exportText(current.Title, "png", $("canvas").toDataURL().split(",")[1]),
  videoSize: () => $("#dock").classList.toggle("wide"),
  hideVideo: () => {
    $("#dock").hidden = true;
    $("#showVideo").hidden = false;
  },
  showVideo: () => {
    $("#dock").hidden = false;
    $("#showVideo").hidden = true;
    drawVideoCaption(live);
  },
};
