let modelInfo = { engine: false, ready: false },
  asrTask = null;
function engineChoice() {
  const engine = db.engine || "qwen3-asr";
  const options = [
    [
      "本机模型 · 音频不上传",
      [
        ["qwen3-asr", "Qwen3-ASR 0.6B（推荐）"],
        ["whisper", "Whisper · " + db.whisper],
      ],
    ],
    ["云端服务 · 需要配置接口", [["cloud", db.cloud || "whisper-1"]]],
  ];
  return `<label class="engine">识别引擎<select id="engine" aria-label="识别引擎">${options.map(([group, entries]) => `<optgroup label="${group}">${entries.map(([id, label]) => `<option value="${id}" ${id === engine ? "selected" : ""}>${esc(label)}</option>`).join("")}</optgroup>`).join("")}</select><small>${engine === "qwen3-asr" ? (modelInfo.ready ? "已就绪" : "960 MiB") : engine === "cloud" ? "云端" : "本地"}</small></label>`;
}
function asrPanel() {
  const engine = db.engine || "qwen3-asr",
    local = engine !== "cloud",
    qwen = engine === "qwen3-asr";
  const state = asrTask?.key === current.URL ? asrTask : null;
  const heading = state
    ? "正在生成字幕"
    : detail.lines.length
      ? "重新生成字幕"
      : "这集还没有字幕";
  const note = qwen
    ? !modelInfo.engine
      ? "请使用带有 CrispASR 的 macOS 安装包。"
      : modelInfo.ready
        ? "模型已下载。语音识别在本机完成，无需 API Key。"
        : "首次下载约 960 MiB。音频只在本机识别。"
    : local
      ? "使用本机的 Whisper 和 ffmpeg，模型可在设置中更换。"
      : "使用已配置的云端接口识别，发送音频前会再次确认。";
  const submit = qwen && !modelInfo.ready ? "下载模型并生成字幕" : "生成字幕";
  return `<div class="asr-panel">
 <div class="signal">${icons.AudioLines}<span>···</span>${icons.Captions}</div>
 <h2>${heading}</h2>
 ${
   state
     ? `<p role="status" id="asr-stage">${esc(state.status)}</p>${state.token ? btn("stopASR", "X", "取消任务") : ""}`
     : `<p>${note}</p>${engineChoice()}
 <label class="auto-translate"><input type="checkbox" id="autoZh" ${db.autoZh ? "checked" : ""}>生成后自动翻译为中文</label>
 <small>开启后，字幕文本将发送到${db.translator === "AI" ? esc(db.base) : " Google 翻译"}。</small>
 ${!source ? "<p>正在准备媒体…</p>" : qwen && !modelInfo.engine ? "" : btn(local ? "asr" : "cloud", qwen && !modelInfo.ready ? "Download" : "Mic", submit, "", "primary")}
 <div class="row">${btn("import", "Plus", "导入字幕")}${btn("settings", "Settings", "识别设置")}</div>`
 }
 </div>`;
}
function bindEngine() {
  const el = $("#engine");
  if (!el) return;
  el.onchange = () => {
    db.engine = el.value;
    save();
    study();
  };
  $("#autoZh").onchange = (e) => {
    db.autoZh = e.target.checked;
    save();
  };
}
function asrProgress(task, token, stage) {
  if (task !== asrTask) return;
  const first = !task.token;
  task.token = token;
  if (stage?.startsWith("model:"))
    task.status = "正在下载 Qwen3-ASR · " + stage.slice(6) + "%";
  else
    task.status =
      {
        audio: "正在准备音频…",
        convert: "正在提取音轨…",
        recognize: "正在识别语音，长节目需要一些时间…",
      }[stage] || "正在准备识别引擎…";
  if (current?.URL === task.key && page === "episode" && tab === "字幕") {
    if (first) study();
    const el = $("#asr-stage");
    if (el) el.textContent = task.status;
  }
}
async function runASR(cloud) {
  if (asrTask) return toast("已有转写任务正在进行");
  if (!source) return toast("媒体尚未准备好");
  const key = current.URL,
    d = detail,
    auto = db.autoZh;
  const model = cloud
    ? db.cloud || "whisper-1"
    : db.engine === "whisper"
      ? db.whisper
      : "qwen3-asr";
  const task = (asrTask = { key, status: "正在启动…" });
  study();
  try {
    const lines = parseCaptions(
      await api(
        "asr",
        { key, url: source, model, base: cloud ? db.base : "" },
        (token, stage) => asrProgress(task, token, stage),
      ),
    );
    if (!lines.length) throw Error("未识别到语音");
    if (current.URL === key) {
      loopIndex = -1;
      cueQuery = "";
    }
    d.delay = 0;
    d.lines = lines;
    await save(key, d);
    if (auto) {
      task.status = "正在翻译字幕…";
      task.token = null;
      study();
      try {
        await translate(d, key);
      } catch (e) {
        return toast("已保存原文字幕，翻译失败：" + e.message);
      }
    }
    toast("已生成 " + lines.length + " 条字幕");
  } finally {
    asrTask = null;
    modelInfo = await api("asrInfo");
    if (current?.URL === key) {
      if (detail && detail !== d) detail.lines = d.lines;
      showEngine = false;
      study();
    }
  }
}
let showEngine = false;
