import { useLayoutEffect, useRef, useState } from "react";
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
      aria-labelledby="dialog-title"
      onCancel={close}
    >
      {dialog && (
        <div key={dialog.id} style={{ display: "contents" }}>
          <div className="row">
            <h2 className="grow" id="dialog-title">
              {tr(dialog.title)}
            </h2>
            <Action action="close" icon="X" title="关闭" run={close} />
          </div>
          <br />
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
    close();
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
        <Action
          action="deleteModel"
          icon="Trash2"
          label="移除本地模型"
          run={() =>
            modal(
              "确认移除本地模型？",
              <Action
                action="confirmModel"
                icon="Trash2"
                label="移除 960 MiB 模型"
                run={remove}
              />,
            )
          }
        />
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
function LiveModels(draft: VoiceDraft) {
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
        配音引擎{" "}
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
      <VoicePicker {...draft} engine={engine} />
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
function Settings() {
  const [voices, setVoices] = useState(db.voices ?? {});
  const { data: modelInfo } = useQuery(modelOptions);
  const { data: tools } = useQuery({
    queryKey: ["tools"],
    queryFn: () => api("tools"),
  });
  const { data: bytes = 0 } = useQuery({
    queryKey: ["storage"],
    queryFn: () => api("storage"),
    select: (s) => Object.values(s).reduce((a, b) => a + b, 0),
  });
  function field(id: string) {
    return document.querySelector<HTMLInputElement | HTMLSelectElement>(
      "#" + id,
    )!;
  }
  async function apply() {
    const base = field("base").value.trim().replace(/\/+$/, ""),
      secret = field("secret").value;
    if (!/^https?:\/\//i.test(base)) return field("base").focus();
    Object.assign(db, {
      base,
      model: field("model").value.trim(),
      cloud: field("cloud").value.trim(),
      whisper: field("whisper").value.trim(),
      translator: field("translator").value,
      dub: field("defaultLanguage").value !== "original",
      mix: field("defaultLanguage").value === "mix",
      mlx: field("liveEngine").value === "mlx",
      voices,
      lang: +field("lang").value,
    });
    close();
    save();
    if (secret) await api("secret", { base, secret });
    toast("设置已保存");
  }
  return (
    <>
      {tr("界面语言")}{" "}
      <select id="lang" defaultValue={db.lang || 0}>
        {["简体中文", "繁體中文", "English", "日本語"].map((x, i) => (
          <option key={i} value={i}>
            {x}
          </option>
        ))}
      </select>
      <br />
      <br />
      <div className="tool-status">
        <strong>Qwen3-ASR 0.6B · 本地推荐</strong>
        <p>
          {!modelInfo?.engine
            ? "缺少 CrispASR 引擎"
            : modelInfo.ready
              ? "已就绪 · 960 MiB"
              : "引擎已就绪 · 在字幕页首次使用时下载 960 MiB 模型"}
        </p>
        {modelInfo?.engine && (
          <Action
            action="modelManager"
            icon="Mic"
            label="管理模型"
            run={() => modal("本地模型", <ModelManager />)}
          />
        )}
      </div>
      <label>
        OpenAI 兼容接口
        <Input id="base" defaultValue={db.base} />
      </label>
      <label>
        {tr("模型")}
        <Input id="model" defaultValue={db.model} />
      </label>
      <label>
        API Key
        <Input
          id="secret"
          type="password"
          placeholder="留空保留系统钥匙串中的密钥"
        />
      </label>
      <label>
        {tr("本地 Whisper 模型")}
        <Input id="whisper" defaultValue={db.whisper} />
      </label>
      <label>
        {tr("云端转写模型")}
        <Input id="cloud" defaultValue={db.cloud || "whisper-1"} />
      </label>
      <div className="tool-status">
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
        <LiveModels voices={voices} onChange={setVoices} />
      </div>
      {tr("字幕翻译")}{" "}
      <select id="translator" defaultValue={db.translator}>
        <option value="local">{tr("本地英译中")} · Mozilla</option>
        <option>Google</option>
        <option>AI</option>
      </select>
      <p>
        Google 翻译及 AI 功能会把文本发送给对应服务。仅 Whisper 需要本机安装
        whisper 和 ffmpeg。
      </p>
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
      <p>
        离线媒体占用 {(bytes / 1048576).toFixed(1)} MB，可在离线下载逐集删除。
      </p>
      <div className="row">
        <Action
          action="apply"
          icon="Check"
          label="保存"
          variant="primary"
          run={apply}
        />
        <Action
          action="forget"
          icon="Trash2"
          label="删除当前接口密钥"
          run={async () => {
            close();
            await api("secret", { base: db.base });
            toast("密钥已删除");
          }}
        />
      </div>
    </>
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
