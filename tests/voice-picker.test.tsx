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
  fireEvent.click(screen.getByText("保存"));
  await waitFor(() =>
    expect(saved).toMatchObject({
      voices: { light: "zh_TW:Meijia", mlx: "Serena" },
      mlx: false,
    }),
  );
});
