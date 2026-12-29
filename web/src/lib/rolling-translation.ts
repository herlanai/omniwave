import { playbackBufferSize, playbackWindow } from "./captions";
import { playhead, subscribeClock } from "./player";
import { app, db, publish, report } from "./state";
import { translationQueue, translationSaver } from "./translation";
import type { Cue, Detail } from "./types";

// Subtitle-only mode uses the selected translator. Keep the full transcript
// command independent so export and long-running ASR jobs can still finish.
export function startRollingTranslation(detail: Detail) {
  const lines = detail.lines;
  const skipped = new WeakSet<Cue>();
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
    const pending = next.filter((c) => !c.zh && !skipped.has(c));
    if (!pending.length) return;
    // Refill online translations in groups instead of one request per cue.
    if (
      db.translator !== "local" &&
      next.indexOf(pending[0]) >= 5 &&
      pending.length < 5
    )
      return;
    const controller = (active = new AbortController());
    const task = {
      lines: pending,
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
      // A malformed translation must not cause a retry loop at this playhead.
      for (const cue of pending) if (!cue.zh) skipped.add(cue);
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
