import { isValidElement, useLayoutEffect, useRef, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Action } from "./controls";
import { VoicePicker, type VoiceDraft } from "./voice-picker";
import { Input } from "./ui/input";
import {
  app,
  db,
  close,
  modal,
  fmt,
  message,
  report,
  publish,
  save,
  stats,
  toast,
  useSession,
} from "@/lib/state";
import { api, client, fetchFeed, modelOptions } from "@/lib/api";
import { outlineXML, parseList, type Subscription } from "@/lib/subscriptions";
import { tr } from "@/lib/locale";
import {
  defaultVoiceRate,
  playLanguage,
  playbackLanguages,
} from "@/lib/dubbing";
import { concurrent, pickLocal, search, subscribe } from "@/lib/library";
export function DialogHost() {
  const { dialog } = useSession();
  const custom =
    isValidElement(dialog?.content) && dialog.content.type === Settings;
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    if (dialog) {
      if (!el.open) el.showModal();
    } else if (el.open) el.close();
  }, [dialog]);
  return (
    <dialog
      ref={ref}
      id="dialog"
      className={custom ? "settings-dialog" : undefined}
      aria-labelledby="dialog-title"
      onCancel={close}
    >
      {dialog && (
        <div key={dialog.id} style={{ display: "contents" }}>
          {!custom && (
            <>
              <div className="row">
                <h2 className="grow" id="dialog-title">
                  {tr(dialog.title)}
                </h2>
                <Action action="close" icon="X" title="关闭" run={close} />
              </div>
              <br />
            </>
          )}
          {dialog.content}
        </div>
      )}
    </dialog>
  );
}
export async function exportText(url: string, key: string, text: string) {
  const name = await api("export", { url, key, text });
  close();
  toast("已保存至下载文件夹 · " + name);
}
function ModelManager() {
  const { data } = useQuery(modelOptions);
  const [confirm, setConfirm] = useState(false);
  const [stage, setStage] = useState("");
  const install = useMutation({
    mutationFn: () =>
      api("installModel", {}, (_, s) =>
        setStage(
          s?.startsWith("model:")
            ? "下载进度 " + s.slice(6) + "%"
            : "正在连接…",
        ),
      ),
    onSuccess: () => {
      setStage("");
      return client.invalidateQueries({ queryKey: modelOptions.queryKey });
    },
    onError: (e) => setStage(message(e)),
  });
  async function remove() {
    setConfirm(false);
    if (app.task) return toast("转写中，请稍后重试");
    await api("deleteModel");
    await client.invalidateQueries({ queryKey: modelOptions.queryKey });
    toast("已移除模型");
  }
  return (
    <>
      <h3>Qwen3-ASR 0.6B · Q8</h3>
      <p>
        {data?.ready
          ? "模型已就绪，可离线使用。移除模型不会删除已生成的字幕。"
          : "首次从 Hugging Face 或镜像下载并校验约 960 MiB。"}
      </p>
      <p id="modelStage">{stage}</p>
      {data?.ready ? (
        <div className="row">
          <Action
            action="deleteModel"
            className="danger"
            icon="Trash2"
            label={confirm ? "确认移除 960 MiB 模型" : "移除本地模型"}
            run={confirm ? remove : () => setConfirm(true)}
          />
          {confirm && (
            <Action
              action="cancelRemove"
              label="取消"
              run={() => setConfirm(false)}
            />
          )}
        </div>
      ) : (
        <Action
          action="installModel"
          icon="Download"
          label="下载模型"
          variant="primary"
          disabled={install.isPending}
          run={() => install.mutate()}
        />
      )}
    </>
  );
}
function LiveModels({ active, ...draft }: VoiceDraft & { active: boolean }) {
  const [engine, setEngine] = useState<"light" | "mlx">(
    db.mlx ? "mlx" : "light",
  );
  const { data } = useQuery({
    queryKey: ["liveInfo"],
    queryFn: () => api("liveInfo"),
  });
  const { liveInstall } = useSession();
  async function install() {
    if (liveInstall.pending) return;
    liveInstall.pending = true;
    liveInstall.message = "准备安装…";
    publish();
    try {
      await api("installLive", {}, (id, stage) => {
        liveInstall.token = id;
        const [part, mb] = (stage || "").split(":");
        const label: Record<string, string> = {
          runtime: "准备 MLX 运行环境",
          asr: "下载 Nemotron 3.5",
          mt: "下载 Hy-MT3",
          tts: "下载 Qwen3-TTS",
          verify: "校验并加载模型",
        };
        const next =
          (label[part] || "正在连接…") + (mb ? " · " + mb + " / 3453 MB" : "");
        if (next !== liveInstall.message) {
          liveInstall.message = next;
          publish();
        }
      });
      liveInstall.message = "已安装，请选择增强模式并保存";
      await client.invalidateQueries({ queryKey: ["liveInfo"] });
    } catch (e) {
      liveInstall.message = message(e);
    } finally {
      liveInstall.pending = false;
      liveInstall.token = "";
      publish();
    }
  }
  return (
    <>
      <label>
        {tr("配音引擎")}{" "}
        <select
          id="liveEngine"
          value={engine}
          onChange={(e) =>
            setEngine(e.target.value === "mlx" ? "mlx" : "light")
          }
        >
          <option value="light">轻量 · 系统语音</option>
          <option value="mlx" disabled={!data?.ready}>
            增强 · MLX
          </option>
        </select>
      </label>
      {active && <VoicePicker {...draft} engine={engine} />}
      <p>
        轻量模式使用内置英中翻译和系统声音。无字幕时首次下载 Qwen3-ASR（960
        MiB）。
      </p>
      <p>
        增强模式使用 Nemotron 3.5、Hy-MT3 和 Qwen3-TTS。
        {data?.ready
          ? "已就绪，可离线使用。"
          : "首次安装需联网，模型约 3.5 GB，另需运行环境。"}
      </p>
      {data &&
        !data.ready &&
        (!data.uv ? (
          <p>请先安装 uv（brew install uv），再重新打开设置。</p>
        ) : liveInstall.pending ? (
          <Action
            action="cancelLive"
            icon="X"
            disabled={!liveInstall.token}
            label="取消安装"
            run={() => api("cancel", { key: liveInstall.token }).then(() => {})}
          />
        ) : (
          <Action
            action="installLive"
            icon="Download"
            label="安装增强模型"
            run={install}
          />
        ))}
      {liveInstall.message && <p role="status">{liveInstall.message}</p>}
    </>
  );
}
const settingsTabs = [
  ["model", "语言模型", "Sparkles"],
  ["interface", "界面设置", "PanelRight"],
  ["playback", "播放语言", "Headphones"],
  ["translation", "字幕翻译", "Languages"],
  ["speech", "语音识别", "Mic"],
  ["tools", "工具与存储", "Download"],
] as const;

function Settings() {
  const [tab, setTab] = useState<(typeof settingsTabs)[number][0]>("model");
  const [error, setError] = useState("");
  const [lang, setLang] = useState(db.lang ?? 0);
  const [translator, setTranslator] = useState(db.translator);
  const [forget, setForget] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    panel.current!.scrollTop = 0;
  }, [tab]);
  const [voices, setVoices] = useState(db.voices ?? {});
  const { data: modelInfo } = useQuery(modelOptions);
  const { data: tools } = useQuery({
    queryKey: ["tools"],
    queryFn: () => api("tools"),
  });
  const { data: bytes = 0 } = useQuery({
    queryKey: ["storage"],
    queryFn: () => api("storage"),
    select: (s) => Object.values(s ?? {}).reduce((a, b) => a + b, 0),
  });
  function field(id: string) {
    return panel.current!.querySelector<HTMLInputElement | HTMLSelectElement>(
      "#" + id,
    )!;
  }
  async function apply() {
    const base = field("base").value.trim().replace(/\/+$/, ""),
      secret = field("secret").value;
    if (!URL.canParse(base) || !/^https?:\/\//i.test(base)) {
      setTab("model");
      setError(tr("请输入有效的 HTTP 或 HTTPS 地址"));
      requestAnimationFrame(() =>
        panel.current?.querySelector<HTMLInputElement>("#base")?.focus(),
      );
      return;
    }
    Object.assign(db, {
      base,
      model: field("model").value.trim(),
      cloud: field("cloud").value.trim(),
      whisper: field("whisper").value.trim(),
      translator,
      dub: field("defaultLanguage").value !== "original",
      mix: field("defaultLanguage").value === "mix",
      mlx: field("liveEngine").value === "mlx",
      voices,
      lang,
    });
    close();
    save();
    if (secret) await api("secret", { base, secret });
    toast("设置已保存");
  }

  return (
    <div className="settings-layout">
      <nav aria-labelledby="dialog-title" className="settings-nav">
        <h2 id="dialog-title">{tr("设置")}</h2>
        {settingsTabs.map(([key, title, icon]) => (
          <Action
            key={key}
            action="settingsTab"
            n={key}
            icon={icon}
            label={title}
            aria-current={tab === key ? "page" : undefined}
            run={() => setTab(key)}
          />
        ))}
      </nav>
      <div className="settings-body">
        <div className="row settings-heading">
          <h2 className="grow" id="settings-title">
            {tr(settingsTabs.find(([key]) => key === tab)![1])}
          </h2>
          <Action action="close" icon="X" title="关闭" run={close} />
        </div>
        <div
          className="settings-panel"
          ref={panel}
          role="region"
          aria-labelledby="settings-title"
        >
          <div hidden={tab !== "model"}>
            <label>
              {tr("OpenAI 兼容接口")}
              <Input
                id="base"
                defaultValue={db.base}
                aria-invalid={!!error}
                onChange={() => setError("")}
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <label>
              {tr("模型")}
              <Input id="model" defaultValue={db.model} />
            </label>
            <label>
              API Key
              <Input
                id="secret"
                type="password"
                autoComplete="off"
                placeholder={tr("留空保留系统钥匙串中的密钥")}
              />
            </label>
            <p>{tr("此接口用于 AI 问答、摘要和字幕翻译。")}</p>
            <div className="row wrap">
              <Action
                action="forget"
                icon="Trash2"
                className="danger"
                label={forget ? "确认删除密钥" : "删除当前接口密钥"}
                run={async () => {
                  if (!forget) {
                    setForget(true);
                    return;
                  }
                  await api("secret", { base: db.base });
                  setForget(false);
                  if (panel.current) field("secret").value = "";
                  toast("密钥已删除");
                }}
              />
              {forget && (
                <Action
                  action="cancelForget"
                  label="取消"
                  run={() => setForget(false)}
                />
              )}
            </div>
          </div>
          <div hidden={tab !== "interface"}>
            <fieldset>
              <legend>{tr("界面语言")}</legend>
              {["简体中文", "繁體中文", "English", "日本語"].map((name, i) => (
                <label className="settings-choice" key={name}>
                  <input
                    type="radio"
                    name="lang"
                    checked={lang === i}
                    onChange={() => setLang(i)}
                  />
                  {name}
                </label>
              ))}
            </fieldset>
          </div>
          <div hidden={tab !== "playback"}>
            <label>
              {tr("播放语言")}{" "}
              <select id="defaultLanguage" defaultValue={playLanguage()}>
                {playbackLanguages.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {tr(label)}
                  </option>
                ))}
              </select>
            </label>
            <p>
              译音默认 {defaultVoiceRate}{" "}
              倍速。优先使用已有字幕，无字幕时从播放处开始分段识别。准备期间保留原声，混音时原声音量降至
              18%。
            </p>
            <LiveModels
              active={tab === "playback"}
              voices={voices}
              onChange={setVoices}
            />
          </div>

          <div hidden={tab !== "translation"}>
            <fieldset>
              <legend>{tr("翻译方式")}</legend>
              {[
                ["local", "本地英译中", "Mozilla · 离线翻译，字幕保留在本机。"],
                ["Google", "Google", "将字幕文本发送至 Google 翻译。"],
                ["AI", "AI", "使用语言模型设置中的接口翻译字幕。"],
              ].map(([value, title, description]) => (
                <label className="settings-choice" key={value}>
                  <input
                    type="radio"
                    name="translator"
                    checked={translator === value}
                    onChange={() => setTranslator(value)}
                  />
                  <span>
                    {tr(title)}
                    <small>{tr(description)}</small>
                  </span>
                </label>
              ))}
            </fieldset>
          </div>
          <div hidden={tab !== "speech"}>
            <div className="tool-status">
              {modelInfo?.engine ? (
                <ModelManager />
              ) : (
                <p>{!modelInfo ? "正在读取模型状态…" : "缺少 CrispASR 引擎"}</p>
              )}
            </div>
            <label>
              {tr("本地 Whisper 模型")}
              <Input id="whisper" defaultValue={db.whisper} />
            </label>
            <label>
              {tr("云端转写模型")}
              <Input id="cloud" defaultValue={db.cloud || "whisper-1"} />
            </label>

            <p>{tr("本地 Whisper 需要安装 whisper 和 ffmpeg。")}</p>
          </div>
          <div hidden={tab !== "tools"}>
            <div className="tool-status">
              <strong>YouTube · yt-dlp</strong>
              <p>
                {tools?.Source
                  ? tools.Source +
                    " · " +
                    (tools.Node
                      ? "Node.js 可用"
                      : "未检测到 Node.js，部分视频可能不可用")
                  : "未检测到解析器。可使用内置解析器的 macOS 应用，或在终端执行 brew install yt-dlp。"}
              </p>
            </div>
            <h3>{tr("离线下载")}</h3>
            <p>
              离线媒体占用 {(bytes / 1048576).toFixed(1)}{" "}
              MB，可在离线下载逐集删除。
            </p>
          </div>
        </div>
        <div className="row settings-actions">
          <Action action="cancel" label="取消" run={close} />
          <Action
            action="apply"
            icon="Check"
            label="保存"
            variant="primary"
            run={apply}
          />
        </div>
      </div>
    </div>
  );
}
export function settings() {
  modal("设置", <Settings />);
}
export function listenStats() {
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - 6 + i);
    const key = d.toLocaleDateString("sv-SE");
    return { key, value: stats.days[key] || 0 };
  });
  const max = Math.max(...days.map((x) => x.value), 1),
    total = Object.values(stats.days).reduce((a, b) => a + b, 0);
  modal(
    "收听统计",
    <>
      <p>
        累计收听 {Math.floor(total / 60)} 分钟 · 已听完{" "}
        {Object.keys(stats.finished).length} 集
      </p>
      <div className="week">
        {days.map((d) => (
          <div key={d.key}>
            <small>{fmt(d.value)}</small>
            <div
              style={{ height: Math.max(2, Math.round((100 * d.value) / max)) }}
            />
            <small>{d.key.slice(5)}</small>
          </div>
        ))}
      </div>
      <p>近 7 天实际播放时长，按本机日期统计。仅含启用此功能后的记录。</p>
    </>,
  );
}
function Manage() {
  const [items, setItems] = useState<Subscription[]>([]),
    [selected, setSelected] = useState(new Set<string>()),
    [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false);
  async function read(file: File) {
    setSelected(new Set());
    setItems([]);
    if (file.size > 5 * 1024 * 1024) throw Error("请选择 5 MB 以内的文件");
    const known = new Set(db.feeds.map((f) => f.URL));
    const next = parseList(await file.text()).filter((x) => !known.has(x.url));
    setItems(next);
    setStatus(next.length ? "" : "没有可新增的订阅");
  }
  async function add() {
    const list = items.filter((x) => selected.has(x.url)),
      dialog = app.dialog;
    if (!list.length) return;
    const failed: string[] = [];
    let added = 0;
    setBusy(true);
    let i = 0;
    await concurrent(list, async (item) => {
      if (dialog !== app.dialog) return;
      setStatus("正在导入 " + ++i + " / " + list.length + " · " + item.title);
      try {
        const f = await fetchFeed(item.url);
        if (dialog !== app.dialog || db.feeds.some((x) => x.URL === f.URL))
          return;
        subscribe({ ...structuredClone(f), Stream: undefined }, false);
        added++;
      } catch {
        failed.push(item.title);
      }
    });
    if (added) await save();
    setBusy(false);
    setItems([]);
    setStatus(
      "已新增 " +
        added +
        " 个节目" +
        (failed.length ? "，失败：" + failed.join("、") : ""),
    );
  }
  return (
    <>
      <p>
        从其他播客应用导入 OPML、YouTube 订阅 CSV、NewPipe JSON
        或每行一个网址的文本。
      </p>
      <Input
        type="file"
        id="importList"
        disabled={busy}
        accept=".opml,.xml,.csv,.json,.txt"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) read(f).catch((err) => setStatus(message(err)));
        }}
      />
      <div id="review">
        {status ||
          (!!items.length && (
            <>
              <div className="row">
                <Action
                  action="selectImports"
                  label="全选 / 取消"
                  run={() =>
                    setSelected(
                      new Set(
                        selected.size === items.length
                          ? []
                          : items.map((x) => x.url),
                      ),
                    )
                  }
                />
                <Action
                  action="subscribeMany"
                  icon="Plus"
                  label="订阅选中节目"
                  variant="primary"
                  run={add}
                />
              </div>
              <div className="checks">
                {items.map((x) => (
                  <label key={x.url}>
                    <Input
                      type="checkbox"
                      checked={selected.has(x.url)}
                      onChange={(e) => {
                        const set = new Set(selected);
                        if (e.target.checked) set.add(x.url);
                        else set.delete(x.url);
                        setSelected(set);
                      }}
                    />
                    <span className="clip" title={x.url}>
                      {x.title}
                    </span>
                  </label>
                ))}
              </div>
            </>
          ))}
      </div>
      {!!db.feeds.length && (
        <Action
          action="writeFeeds"
          label="导出订阅 OPML"
          icon="Download"
          run={() => exportText("OmniWave", "opml", outlineXML(db.feeds))}
        />
      )}
    </>
  );
}
export function manage() {
  modal("订阅迁移", <Manage />);
}
export function addDialog() {
  function find() {
    const text = document
      .querySelector<HTMLInputElement>("#link")!
      .value.trim();
    close();
    return search(
      text,
      document.querySelector<HTMLSelectElement>("#searchKind")!.value,
    );
  }
  modal(
    "添加订阅",
    <>
      <p>
        输入节目名称、RSS、Apple Podcasts、小宇宙、YouTube
        频道或视频链接。也可以粘贴 MP4、WebM 等媒体直链。
      </p>
      <Input
        id="link"
        autoFocus
        placeholder="https://…"
        onKeyDown={(e) => {
          if (e.key === "Enter") find().catch(report);
        }}
      />
      <div className="row wrap">
        <Action
          action="find"
          icon="Search"
          label="查找节目"
          variant="primary"
          run={find}
        />
        <Action action="manage" icon="Library" label="订阅迁移" run={manage} />
        <Action
          action="localFile"
          icon="Headphones"
          label="本地音视频"
          run={pickLocal}
        />
      </div>
    </>,
  );
}
