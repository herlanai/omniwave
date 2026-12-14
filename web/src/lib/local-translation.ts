// Only the requested captions enter the worker. No remote model registry.
const pair = { from: "en", to: "zh" };
const root = "/local-mt/";
let buffers: Promise<ArrayBuffer[]> | undefined;
let serial = Promise.resolve();
let idle = 0;
let nextID = 0;

function modelBuffers() {
  if (!buffers) {
    buffers = Promise.all(
      ["model", "lex", "srcvocab", "trgvocab"].map(async (name) => {
        const res = await fetch(root + name);
        if (!res.ok) throw Error("缺少英中翻译模型，请重新安装 OmniWave");
        return res.arrayBuffer();
      }),
    ).catch((error) => {
      buffers = undefined;
      throw error;
    });
  }
  return buffers;
}

function call<T>(
  worker: Worker,
  signal: AbortSignal,
  name: string,
  args: unknown[],
) {
  signal.throwIfAborted();
  return new Promise<T>((resolve, reject) => {
    const id = ++nextID;
    const timeout = window.setTimeout(() => fail("本地翻译超时"), 30000);
    function done() {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
    }
    function abort() {
      done();
      reject(signal.reason);
    }
    function fail(reason: string) {
      done();
      reject(new Error(reason));
    }
    signal.addEventListener("abort", abort, { once: true });
    worker.onerror = () => fail("本地翻译引擎未能启动");
    worker.onmessage = ({ data }) => {
      if (data.id !== id) return;
      done();
      if (data.error) reject(Error("本地翻译失败：" + data.error.message));
      else resolve(data.result);
    };
    worker.postMessage({ id, name, args });
  });
}

// Repeated calls into the same Bergamot WASM instance in WKWebView can
// truncate the second batch and return empty strings on subsequent calls.
// Keep the immutable model bytes warm, but isolate inference by batch.
async function translateBatch(texts: string[], signal: AbortSignal) {
  signal.throwIfAborted();
  const worker = new Worker(root + "translator-worker.js");
  try {
    const [[model, shortlist, source, target]] = await Promise.all([
      modelBuffers(),
      call(worker, signal, "initialize", [{ cacheSize: 0 }]),
    ]);
    await call(worker, signal, "loadTranslationModel", [
      pair,
      { model, shortlist, vocabs: [source, target] },
    ]);
    const result = await call<{ target: { text: string } }[]>(
      worker,
      signal,
      "translate",
      [
        {
          models: [pair],
          texts: texts.map((text) => ({
            text,
            html: false,
            qualityScores: false,
          })),
        },
      ],
    );
    if (result.length !== texts.length) return texts.map(() => "");
    return result.map((r) => r.target.text.replace(/\s+/g, " ").trim());
  } finally {
    worker.terminate();
  }
}

export function localTranslate(texts: string[], signal: AbortSignal) {
  const job = serial.then(async () => {
    signal.throwIfAborted();
    clearTimeout(idle);
    try {
      const values = await translateBatch(texts, signal);
      for (let i = 0; i < values.length; i++) {
        if (!values[i]) [values[i]] = await translateBatch([texts[i]], signal);
      }
      return values;
    } finally {
      idle = window.setTimeout(() => {
        buffers = undefined;
      }, 120000);
    }
  });
  serial = job.then(
    () => {},
    () => {},
  );
  return job;
}
