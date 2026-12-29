import { api } from "./api";
import { db } from "./state";
import type { VoiceChoices } from "./types";

export type SpeechEngine = keyof VoiceChoices;
export function speechEngine(): SpeechEngine {
  return db.mili ? "mili" : db.mlx ? "mlx" : "light";
}

export const miliVoices = [
  { id: "suqing", label: "苏晴 · 女声", group: "Mili-TTS" },
  { id: "linxi", label: "林溪 · 女声", group: "Mili-TTS" },
  { id: "luchuan", label: "陆川 · 男声", group: "Mili-TTS" },
];

let worker: Worker | undefined;
let nextID = 0;
let idle: number;
const pending = new Map<number, (audio?: ArrayBuffer, error?: Error) => void>();
function reset() {
  worker?.terminate();
  worker = undefined;
  for (const finish of pending.values())
    finish(undefined, Error("Mili-TTS 加载失败，请检查安装包"));
}

export function narrate(
  engine: SpeechEngine,
  voice: string | undefined,
  text: string,
  signal: AbortSignal,
): Promise<Blob> {
  if (engine !== "mili")
    return api(
      "narrate",
      { text, model: engine === "mlx" ? "mlx" : undefined, voice },
      null,
      signal,
    );
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    if (!text.trim() || text.length > 4096) throw Error("配音文本为空或过长");
    clearTimeout(idle);
    if (!worker) {
      worker = new Worker("/mili-worker.js", { type: "module" });
      worker.onerror = reset;
      worker.onmessage = ({ data }) => {
        pending.get(data.id)?.(
          data.audio,
          data.error ? Error("Mili-TTS 配音失败 · " + data.error) : undefined,
        );
        if (data.error) reset();
      };
    }
    const id = ++nextID;
    const abort = () => finish(undefined, signal.reason);
    const timer = window.setTimeout(reset, 30000);
    function finish(audio?: ArrayBuffer, error?: Error) {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      pending.delete(id);
      if (!pending.size) idle = window.setTimeout(reset, 60000);
      if (audio) resolve(new Blob([audio], { type: "audio/wav" }));
      else reject(error);
    }
    pending.set(id, finish);
    signal.addEventListener("abort", abort, { once: true });
    worker.postMessage({ id, text, voice: voice || "suqing" });
  });
}
