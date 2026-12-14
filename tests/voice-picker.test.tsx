import { afterEach, expect, test, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { client } from "@/lib/api";
import { DialogHost, settings } from "@/components/dialogs";
import { Dock, Footer } from "@/components/player";
import { app, db } from "@/lib/state";

afterEach(() => {
  cleanup();
  app.dialog = null;
  db.mlx = false;
  delete db.voices;
  client.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("preview can be cancelled, and the two engines remember separate drafts until save", async () => {
  let pending: AbortSignal | undefined;
  let preview: { model: string; voice: string } | undefined;
  let saved: unknown;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, opts: RequestInit) => {
      const q = JSON.parse(String(opts.body));
      if (url === "/api/voices")
        return Response.json({
          light: ["Tingting", "zh_TW:Meijia"].map((id) => ({
            id,
            label: id,
            group: "系统",
          })),
          mlx: ["Vivian", "Serena"].map((id) => ({
            id,
            label: id,
            group: "中文",
          })),
        });
      if (url === "/api/liveInfo")
        return Response.json({ ready: true, uv: true });
      if (url === "/api/narrate") {
        pending = opts.signal!;
        preview = q;
        return new Promise<Response>((_, reject) =>
          pending?.addEventListener("abort", () => reject(Error("cancelled"))),
        );
      }
      if (url === "/api/save") saved = q.data;
      return Response.json({});
    }),
  );
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  const dialog = HTMLDialogElement.prototype;
  dialog.showModal = function () {
    this.open = true;
  };
  dialog.close = function () {
    this.open = false;
  };
  settings();
  render(
    <QueryClientProvider client={client}>
      <DialogHost />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "播放语言" }));
  const picker = screen.getByLabelText("配音音色");
  const engine = document.getElementById("liveEngine")!;
  await screen.findByText(/zh_TW:Meijia/);
  fireEvent.change(picker, { target: { value: "zh_TW:Meijia" } });
  fireEvent.change(engine, { target: { value: "mlx" } });
  fireEvent.change(picker, { target: { value: "Serena" } });
  fireEvent.click(screen.getByText("试听"));
  expect(preview).toMatchObject({ voice: "Serena", model: "mlx" });
  expect(db.voices).toBeUndefined();
  fireEvent.change(engine, { target: { value: "light" } });
  expect(pending?.aborted).toBe(true);
  expect((picker as HTMLSelectElement).value).toBe("zh_TW:Meijia");
  fireEvent.click(screen.getByRole("button", { name: "界面设置" }));
  expect(screen.queryByLabelText("配音音色")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "播放语言" }));
  expect((screen.getByLabelText("配音音色") as HTMLSelectElement).value).toBe(
    "zh_TW:Meijia",
  );
  fireEvent.click(screen.getByText("保存"));
  await waitFor(() =>
    expect(saved).toMatchObject({
      voices: { light: "zh_TW:Meijia", mlx: "Serena" },
      mlx: false,
    }),
  );
});

test("footer switches language and voice together, previews the saved voice, and preserves theater mode", async () => {
  let preview: AbortSignal | undefined;
  let saved: unknown;
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, opts: RequestInit) => {
      const q = JSON.parse(String(opts.body));
      if (url === "/api/voices")
        return Response.json({
          light: ["Tingting", "zh_TW:Meijia"].map((id) => ({
            id,
            label: id,
            group: "系统",
          })),
          mlx: [{ id: "Serena", label: "Serena", group: "中文" }],
        });
      if (url === "/api/save") saved = q.data;
      if (url === "/api/narrate") {
        preview = opts.signal!;
        return new Promise<Response>((_, reject) =>
          preview?.addEventListener("abort", () => reject(Error("cancelled"))),
        );
      }
      return Response.json(null);
    }),
  );
  const original = {
    dub: db.dub,
    mix: db.mix,
    detail: app.detail,
    rolling: app.rolling,
  };
  Object.assign(db, { dub: false, mix: false, voices: { mlx: "Serena" } });
  Object.assign(app, { detail: null, rolling: false });
  try {
    const { container } = render(
      <QueryClientProvider client={client}>
        <Dock />
        <Footer />
        <DialogHost />
      </QueryClientProvider>,
    );
    const button = screen.getByRole("button", { name: "播放语言" });
    expect(button.closest("footer")).toBeTruthy();
    const dialog = container.querySelector("dialog")!;
    dialog.showModal = () => {
      dialog.open = true;
    };
    dialog.close = () => {
      dialog.open = false;
    };
    function choose(name: string) {
      fireEvent.click(screen.getByRole("button", { name }));
      expect(screen.getByRole("button", { name, pressed: true })).toBeTruthy();
      expect(dialog.open).toBe(true);
    }
    fireEvent.click(button);
    expect(screen.getByRole("dialog", { name: "播放语言" })).toBe(dialog);
    expect(
      screen.getByRole("button", { name: "原声", pressed: true }),
    ).toBeTruthy();
    await screen.findByText(/zh_TW:Meijia/);
    choose("中文配音");
    expect(db).toMatchObject({ dub: true, mix: false });
    expect(button.classList.contains("active")).toBe(true);
    const voice = screen.getByLabelText("配音音色") as HTMLSelectElement;
    fireEvent.change(voice, { target: { value: "zh_TW:Meijia" } });
    expect(voice.value).toBe("zh_TW:Meijia");
    choose("中英混音");
    await waitFor(() =>
      expect(saved).toMatchObject({
        dub: true,
        mix: true,
        voices: { light: "zh_TW:Meijia", mlx: "Serena" },
      }),
    );
    fireEvent.click(screen.getByText("试听"));
    expect(fetch).toHaveBeenCalledWith(
      "/api/narrate",
      expect.objectContaining({
        body: expect.stringContaining('"voice":"zh_TW:Meijia"'),
      }),
    );
    fireEvent.click(screen.getByText("完成"));
    expect(dialog.open).toBe(false);
    expect(preview?.aborted).toBe(true);
    const dock = container.querySelector("#dock")!;
    dock.classList.add("wide");
    fireEvent.click(button);
    expect((screen.getByLabelText("配音音色") as HTMLSelectElement).value).toBe(
      "zh_TW:Meijia",
    );
    expect(
      screen.getByRole("button", { name: "中英混音", pressed: true }),
    ).toBeTruthy();
    fireEvent.keyDown(dialog, { key: "Escape" });
    fireEvent(dialog, new Event("cancel"));
    expect(dialog.open).toBe(false);
    expect(dock.classList.contains("wide")).toBe(true);
    expect(db).toMatchObject({ dub: true, mix: true });
    fireEvent.click(button);
    choose("原声");
    expect(db).toMatchObject({ dub: false, mix: false });
    expect(button.classList.contains("active")).toBe(false);
  } finally {
    Object.assign(db, { dub: original.dub, mix: original.mix });
    Object.assign(app, { detail: original.detail, rolling: original.rolling });
  }
});
