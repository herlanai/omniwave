import { Action } from "./controls";
import type { Episode } from "@/lib/types";
import { db, close, modal } from "@/lib/state";
import { cache, like } from "@/lib/library";
export function EpisodeButtons({ e, index }: { e: Episode; index?: number }) {
  const offline = !!db.offline[e.URL];
  return (
    <>
      <Action
        action="like"
        n={index}
        icon="Heart"
        variant={db.liked[e.URL] ? "selected" : "default"}
        run={() => like(e)}
      />
      <Action
        action="cache"
        n={index}
        icon={offline ? "Trash2" : "Download"}
        run={() =>
          offline
            ? modal(
                "移除离线副本？",
                <>
                  <p>{e.Title}</p>
                  <p>保留字幕、笔记和原始文件。</p>
                  <Action
                    action="removeCopy"
                    icon="Trash2"
                    label="确认移除"
                    run={() => {
                      close();
                      return cache(e);
                    }}
                  />
                </>,
              )
            : cache(e)
        }
      />
    </>
  );
}
