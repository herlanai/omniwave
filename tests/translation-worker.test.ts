import { afterEach, expect, test, vi } from "vitest";
import { localTranslate } from "@/lib/local-translation";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("reuse model files but retire the WASM instance per batch, retrying only empty results", async () => {
  vi.useFakeTimers();
  const fetchFiles = vi.fn(async () => new Response("bytes"));
  vi.stubGlobal("fetch", fetchFiles);
  const batches: string[][] = [];
  const release = vi.fn();
  class WorkerStub {
    onmessage?: (event: unknown) => void;
    terminate = release;
    used = false;
    postMessage({
      id,
      name,
      args,
    }: {
      id: number;
      name: string;
      args: { texts: { text: string }[] }[];
    }) {
      let result;
      if (name === "translate") {
        expect(this.used).toBe(false);
        this.used = true;
        const batch = args[0].texts.map((x) => x.text);
        batches.push(batch);
        result = batch.map((text) => ({
          target: {
            text: batch.length > 1 && text === "two" ? "" : "译" + text,
          },
        }));
      }
      this.onmessage?.({ data: { id, result } });
    }
  }
  vi.stubGlobal("Worker", WorkerStub);
  const { signal } = new AbortController();
  expect(await localTranslate(["one", "two"], signal)).toEqual([
    "译one",
    "译two",
  ]);
  expect(await localTranslate(["three"], signal)).toEqual(["译three"]);
  expect(batches).toEqual([["one", "two"], ["two"], ["three"]]);
  expect(fetchFiles).toHaveBeenCalledTimes(4);
  expect(release).toHaveBeenCalledTimes(3);
  vi.advanceTimersByTime(120000);
  await localTranslate(["four"], signal);
  expect(fetchFiles).toHaveBeenCalledTimes(8);
});
