// Local Mili-TTS inference. Only one call may use the WASM voice buffer at a time.
import init, { Mili, reserve, wasm_memory } from "./mili/runtime.js";

async function bytes(name) {
  const response = await fetch("./mili/" + name);
  if (!response.ok) throw Error("缺少 Mili-TTS 模型文件");
  return new Uint8Array(await response.arrayBuffer());
}

let engine;
const models = new Map();
async function synthesize(text, voice) {
  if (!["suqing", "linxi", "luchuan"].includes(voice)) throw Error("未知音色");
  if (!engine) {
    await init({ module_or_path: await bytes("runtime.wasm") });
    engine = new Mili();
    engine.load_yomi(await bytes("yomi.gguf"));
  }
  if (!models.has(voice)) {
    const data = await bytes(voice + ".gguf");
    const ptr = reserve(data.length);
    new Uint8Array(wasm_memory().buffer, ptr, data.length).set(data);
    models.set(voice, engine.load_voice());
  }
  const chunks = [];
  for (const { symbols, tones } of JSON.parse(engine.read(text))) {
    const speech = engine.speak(
      symbols,
      Uint8Array.from(tones),
      models.get(voice),
      0,
      1,
      0,
      0,
    );
    try {
      chunks.push(speech.audio());
    } finally {
      speech.free();
    }
  }
  const size = chunks.reduce((n, chunk) => n + chunk.length, 0) * 2;
  if (!size) throw Error("未识别出可朗读的文字");
  const rate = engine.sample_rate();
  const buffer = new ArrayBuffer(44 + size);
  const view = new DataView(buffer);
  const ascii = (offset, value) =>
    new Uint8Array(buffer, offset, value.length).set(
      new TextEncoder().encode(value),
    );
  ascii(0, "RIFF");
  view.setUint32(4, size + 36, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, size, true);
  let pos = 44;
  for (const chunk of chunks)
    for (const sample of chunk) {
      view.setInt16(pos, Math.max(-1, Math.min(1, sample)) * 32767, true);
      pos += 2;
    }
  return buffer;
}

let queue = Promise.resolve();
self.onmessage = ({ data: { id, text, voice } }) => {
  queue = queue.then(async () => {
    try {
      const audio = await synthesize(text, voice);
      self.postMessage({ id, audio }, [audio]);
    } catch (error) {
      self.postMessage({ id, error: String(error) });
    }
  });
};
