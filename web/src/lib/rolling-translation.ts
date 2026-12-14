import { playbackBufferSize, playbackWindow } from "./captions";
import { playhead, subscribeClock } from "./player";
import { app, db, publish, report } from "./state";
import { translationQueue, translationSaver } from "./translation";
import type { Detail } from "./types";

// Subtitle-only mode uses the selected translator. Keep the full transcript
// command independent so export and long-running ASR jobs can still finish.
export function startRollingTranslation(detail: Detail) {
  const lines = detail.lines;
  const saver = translationSaver(app.current!.URL, detail);
  let closed = false;
  let lastTime: number | undefined;
  let active: AbortController | undefined;
  function advance() {
    if (
      closed ||
      !app.rolling ||
      db.dub ||
      app.detail !== detail ||
      detail.lines !== lines ||
      app.task?.detail === detail
    )
      return;
    const time = playhead() - (detail.delay || 0);
    if (
      lastTime !== undefined &&
      (time < lastTime - 0.35 || time > lastTime + 1.2)
    ) {
      active?.abort();
      active = undefined;
    }
    lastTime = time;
    if (active) return;
    const { next } = playbackWindow(lines, time);
    if (!next.some((c) => !c.zh)) return;
    const controller = (active = new AbortController());
    const task = {
      lines: next,
      controller,
      translationError: undefined as Error | undefined,
    };
    const queue = translationQueue(
      task,
      () => {
        saver.schedule();
        publish();
      },
      () => playhead() - (detail.delay || 0),
      playbackBufferSize,
    );
    queue.add(0);
    void queue.finish().then(() => {
      if (controller !== active || controller.signal.aborted) return;
      active = undefined;
      if (task.translationError) {
        app.rolling = false;
        report(task.translationError);
        return;
      }
      // Playback may have crossed a cue while the previous batch was running.
      advance();
    });
  }
  const unsubscribe = subscribeClock(advance);
  advance();
  return () => {
    closed = true;
    unsubscribe();
    active?.abort();
    saver.flush();
  };
}
