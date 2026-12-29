import { narrate, miliVoices, type SpeechEngine } from "@/lib/speech";
import { useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { createVoiceAudio } from "@/lib/dubbing";
import { tr } from "@/lib/locale";
import { app, message } from "@/lib/state";
import { media } from "@/lib/player";
import { youtubeSession } from "@/lib/youtube";
import { Action } from "./controls";
import type { VoiceChoices } from "@/lib/types";

export type VoiceDraft = {
  voices: VoiceChoices;
  onChange: (next: VoiceChoices) => void;
};

export function EnginePicker({
  engine,
  ready,
  onChange,
}: {
  engine: SpeechEngine;
  ready: boolean;
  onChange: (engine: SpeechEngine) => void;
}) {
  return (
    <label className="row">
      {tr("配音引擎")}
      <select
        id="liveEngine"
        className="grow"
        value={engine}
        onChange={(e) => onChange(e.target.value as SpeechEngine)}
      >
        <option value="light">系统语音</option>
        <option value="mili">Mili-TTS · 离线中文</option>
        <option value="mlx" disabled={!ready}>
          增强 · MLX
        </option>
      </select>
    </label>
  );
}

export function VoicePicker({
  engine,
  voices,
  onChange,
}: VoiceDraft & { engine: keyof VoiceChoices }) {
  const { data, isError } = useQuery({
    enabled: engine !== "mili",
    queryKey: ["voices"],
    queryFn: () => api("voices"),
  });
  const options = engine === "mili" ? miliVoices : (data?.[engine] ?? []);
  const selected = voices[engine] ?? options[0]?.id;
  const missing =
    !!selected &&
    (engine === "mili" || !!data) &&
    !options.some((v) => v.id === selected);
  const groups = [...new Set(options.map((v) => v.group))];
  return (
    <div className="row voice-picker">
      <label htmlFor="dubVoice">{tr("配音音色")}</label>
      <select
        id="dubVoice"
        className="grow"
        value={selected ?? ""}
        disabled={!options.length}
        onChange={(event) =>
          onChange({ ...voices, [engine]: event.target.value })
        }
      >
        {!options.length && (
          <option value="">{isError ? "音色加载失败" : "正在读取音色…"}</option>
        )}
        {missing && (
          <option disabled value={selected}>
            音色不可用，请重新选择
          </option>
        )}
        {groups.map((g) => (
          <optgroup key={g} label={g}>
            {options
              .filter((v) => v.group === g)
              .map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                  {engine === "light" && !v.label.includes(" · ")
                    ? " · " + v.group
                    : ""}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
      <Preview
        key={engine + selected}
        engine={engine}
        voice={missing || !options.length ? undefined : selected}
      />
    </div>
  );
}

// Closing either dialog or changing voices cancels the preview and releases the clip.
function Preview({
  engine,
  voice,
}: {
  engine: keyof VoiceChoices;
  voice?: string;
}) {
  const cleanup = useRef<(() => void) | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  useLayoutEffect(() => () => cleanup.current?.(), []);
  function toggle() {
    if (cleanup.current) {
      cleanup.current();
      setStatus("");
      return;
    }
    const controller = new AbortController();
    const audio = createVoiceAudio();
    let resume: (() => void) | undefined;
    let url = "";
    cleanup.current = () => {
      cleanup.current = null;
      controller.abort();
      audio.onended = audio.onerror = null;
      audio.pause();
      if (url) URL.revokeObjectURL(url);
      resume?.();
    };
    function finish(err?: unknown) {
      if (controller.signal.aborted) return;
      cleanup.current?.();
      setStatus("");
      if (err) setError(message(err));
    }
    setError("");
    setStatus("取消试听");
    void narrate(
      engine,
      voice,
      "你好，欢迎收听今天的节目。我们一起探索科技的新发现。",
      controller.signal,
    )
      .then(async (blob) => {
        if (controller.signal.aborted) return;
        const yt = youtubeSession;
        const episode = app.current;
        if (yt?.playing) {
          yt.pause();
          resume = () => {
            if (youtubeSession === yt) yt.play();
          };
        } else if (!yt && media && !media.paused) {
          media.pause();
          resume = () => {
            if (!youtubeSession && app.current === episode && media.paused)
              void media.play().catch(() => {});
          };
        }
        audio.onended = () => finish();
        audio.onerror = () => finish(Error("无法播放试听音频"));
        audio.src = url = URL.createObjectURL(blob);
        setStatus("停止试听");
        await audio.play();
      })
      .catch(finish);
  }
  return (
    <>
      <Action
        action="voicePreview"
        disabled={!voice}
        icon={status ? "X" : "Volume2"}
        label={status || "试听"}
        run={toggle}
      />
      {error && (
        <small className="preview-error" role="alert">
          {error}
        </small>
      )}
    </>
  );
}
