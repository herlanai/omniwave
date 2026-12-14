import { useRef, useState, useEffect } from "react";
import { Action } from "./controls";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { exportText } from "./dialogs";
import { defaultStyle } from "./player";
import { app, db, close, fmt, modal, report, save, toast } from "@/lib/state";
import { api } from "@/lib/api";
import { captionText, exportCaptions } from "@/lib/captions";
import { cueTime, highlight, playhead, seek } from "@/lib/player";
import type { Cue, Detail, Episode } from "@/lib/types";

export function StylePanel() {
  const [style, setStyle] = useState(db.captionStyle || defaultStyle);
  const [delay, setDelay] = useState(String(app.detail?.delay || 0));
  function apply() {
    if (
      !document.querySelector<HTMLInputElement>("#delay")!.reportValidity() ||
      !app.detail ||
      !app.current
    )
      return;
    app.detail.delay = +delay;
    db.captionStyle = style;
    save();
    save(app.current.URL, app.detail);
    highlight();
    close();
  }
  return (
    <>
      <p>时间偏移只应用于本集，正值让字幕稍后出现。</p>
      <label>
        时间偏移（秒）
        <Input
          type="number"
          id="delay"
          step=".1"
          min="-600"
          max="600"
          value={delay}
          onChange={(e) => setDelay(e.target.value)}
        />
      </label>
      <div className="row palette">
        <label>
          原文
          <Input
            type="color"
            id="original"
            value={style.original}
            onChange={(e) => setStyle({ ...style, original: e.target.value })}
          />
        </label>
        <label>
          译文
          <Input
            type="color"
            id="translation"
            value={style.translation}
            onChange={(e) =>
              setStyle({ ...style, translation: e.target.value })
            }
          />
        </label>
        <label>
          <Input
            type="checkbox"
            id="visible"
            checked={style.visible}
            onChange={(e) => setStyle({ ...style, visible: e.target.checked })}
          />{" "}
          视频内字幕
        </label>
      </div>
      <label>
        视频字号
        <Input
          type="range"
          id="size"
          min="12"
          max="32"
          value={style.size}
          onChange={(e) => setStyle({ ...style, size: +e.target.value })}
        />
      </label>
      <label>
        背景不透明度
        <Input
          type="range"
          id="opacity"
          min="0"
          max="100"
          value={style.opacity}
          onChange={(e) => setStyle({ ...style, opacity: +e.target.value })}
        />
      </label>
      <div className="sample">
        <div
          style={{
            fontSize: style.size,
            background: "rgba(0,0,0," + style.opacity / 100 + ")",
          }}
        >
          <span style={{ color: style.original }}>Listen closely.</span>
          <br />
          <span style={{ color: style.translation }}>仔细听。</span>
        </div>
      </div>
      <div className="row wrap">
        <Action
          action="styleSave"
          icon="Check"
          label="保存"
          variant="primary"
          run={apply}
        />
        <Action
          action="styleReset"
          icon="RotateCcw"
          label="恢复默认"
          run={() => {
            setDelay("0");
            setStyle(defaultStyle);
          }}
        />
      </div>
    </>
  );
}
export function ExportPanel() {
  const [format, setFormat] = useState("srt"),
    [lang, setLang] = useState(app.mode),
    [error, setError] = useState("");
  const d = app.detail!;
  const sample = exportCaptions(d.lines.slice(0, 5), format, lang, d.delay);
  function write() {
    const text = exportCaptions(d.lines, format, lang, d.delay);
    if (!text) return setError("没有可导出的译文，请先翻译或选择原文。");
    return exportText(app.current!.Title, format, text);
  }
  return (
    <>
      <div className="row">
        <select
          id="outFmt"
          value={format}
          onChange={(e) => {
            setError("");
            setFormat(e.target.value);
          }}
        >
          {["srt", "vtt", "ass", "txt", "json"].map((f) => (
            <option key={f} value={f}>
              {f.toUpperCase()}
            </option>
          ))}
        </select>
        <select
          id="outLang"
          value={lang}
          onChange={(e) => {
            setError("");
            setLang(e.target.value);
          }}
        >
          {["双语", "原文", "中文"].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </div>
      <pre id="preview">
        {error || sample.split("[Events]\n").at(-1) || "前五句暂无译文"}
      </pre>
      <p>导出到下载文件夹。仅导出中文时会跳过尚未翻译的句子。</p>
      <Action
        action="writeCaptions"
        label="导出"
        icon="Download"
        variant="primary"
        run={write}
      />
    </>
  );
}
export function noteEditor(i: number, edit = false) {
  const d = app.detail!,
    key = app.current!.URL,
    line = d.lines[i];
  const note = edit
    ? d.notes![i]
    : {
        t: line ? cueTime(i) : playhead(),
        quote: line ? captionText(line, "双语") : "",
        text: "",
      };
  function commit() {
    const memo = document.querySelector<HTMLTextAreaElement>("#memo")!,
      text = memo.value.trim();
    if (!text && !note.quote) {
      memo.setCustomValidity("请输入笔记");
      memo.reportValidity();
      return;
    }
    d.notes ??= [];
    if (edit) d.notes[i] = { ...note, text };
    else d.notes.push({ ...note, text });
    d.notes.sort((a, b) => a.t - b.t);
    save(key, d);
    close();
    toast("笔记已保存");
  }
  modal(
    "时间戳笔记",
    <>
      <p>
        {fmt(note.t)}　{note.quote}
      </p>
      <Textarea
        rows={5}
        autoFocus
        id="memo"
        placeholder="写下你的想法…"
        defaultValue={note.text}
        onInput={(e) => e.currentTarget.setCustomValidity("")}
      />
      <Action
        action="saveNote"
        icon="Check"
        label="保存"
        variant="primary"
        run={commit}
      />
    </>,
  );
}
export function Notes({ d, e }: { d: Detail; e: Episode }) {
  const notes = d.notes || [];
  function remove(i: number) {
    modal(
      "删除这条笔记？",
      <Action
        action="confirmRemoveNote"
        icon="Trash2"
        label="确认删除"
        run={() => {
          notes.splice(i, 1);
          save(e.URL, d);
          close();
        }}
      />,
    );
  }
  function write() {
    return exportText(
      e.Title + "-笔记",
      "md",
      "# " +
        e.Title +
        "\n\n" +
        notes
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
    );
  }
  return (
    <>
      <div className="row wrap">
        <Action
          action="note"
          icon="Plus"
          label="记下当前位置"
          variant="primary"
          run={() => noteEditor(-1)}
        />
        {!!notes.length && (
          <Action
            action="exportNotes"
            icon="Download"
            label="导出笔记"
            run={write}
          />
        )}
      </div>
      {notes.length ? (
        notes.map((note, i) => (
          <div className="note" key={i}>
            <div className="row">
              <Action
                action="jump"
                icon="Play"
                label={fmt(note.t)}
                run={() => seek(note.t)}
              />
              <span className="grow" />
              <Action
                action="editNote"
                label="编辑"
                run={() => noteEditor(i, true)}
              />
              <Action action="removeNote" icon="Trash2" run={() => remove(i)} />
            </div>
            <p>{note.quote}</p>
            {note.text}
          </div>
        ))
      ) : (
        <p className="empty">在字幕旁点笔记图标，可摘录原句并记录想法。</p>
      )}
    </>
  );
}
export function Poster({ e, line: l }: { e: Episode; line: Cue }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [theme, setTheme] = useState(0),
    [font, setFont] = useState("sans-serif"),
    [image, setImage] = useState<HTMLImageElement>();
  useEffect(() => {
    let active = true;
    async function qr() {
      const u = new URL(e.Link || e.URL);
      if (e.YouTube) u.searchParams.set("t", String(Math.floor(l.t)));
      else u.hash = "t=" + Math.floor(l.t);
      const img = new Image();
      img.src = URL.createObjectURL(await api("qr", { url: String(u) }));
      try {
        await img.decode();
        if (active) setImage(img);
      } finally {
        URL.revokeObjectURL(img.src);
      }
    }
    qr().catch(report);
    return () => {
      active = false;
    };
  }, [e, l]);
  useEffect(() => {
    const g = canvas.current?.getContext("2d"),
      img = image;
    if (!g || !img) return;
    const i = theme;
    const sky = g.createLinearGradient(250, 0, 590, 1100);
    sky.addColorStop(0, "#244994");
    sky.addColorStop(0.63, "#446fc6");
    sky.addColorStop(0.82, "#82a7fc");
    sky.addColorStop(1, "#ffc89d");
    g.fillStyle = [sky, "#f7eccf", "#113763", "#472b66", "#872f46"][i];
    g.fillRect(0, 0, 900, 1100);
    g.fillStyle = i === 1 ? "#3a3326" : "white";
    g.font = "bold 32px sans-serif";
    g.fillText("OmniWave   /   " + fmt(l.t), 64, 90);
    g.font = "46px " + font;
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
  }, [theme, font, image, e, l]);
  return (
    <>
      <div className="row">
        <select id="theme" onChange={(e) => setTheme(e.target.selectedIndex)}>
          {["晨曦", "奶油", "深海", "暮紫", "玫瑰"].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <select id="font" onChange={(e) => setFont(e.target.value)}>
          {["sans-serif", "serif", "monospace", "楷体", "宋体"].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <Action
          action="savePoster"
          icon="Download"
          label="保存 PNG"
          disabled={!image}
          run={() =>
            exportText(
              e.Title,
              "png",
              canvas.current!.toDataURL().split(",")[1],
            )
          }
        />
      </div>
      <br />
      <canvas ref={canvas} width="900" height="1100" />
    </>
  );
}
