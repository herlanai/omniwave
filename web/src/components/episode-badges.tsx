import { useQuery } from "@tanstack/react-query";
import { captionOptions, isVideo } from "@/lib/episode-status";
import { tr } from "@/lib/locale";
import { db, useSession } from "@/lib/state";
import type { Episode } from "@/lib/types";

export function EpisodeBadges({
  episode: e,
  featured = false,
  offline = false,
}: {
  episode: Episode;
  featured?: boolean;
  offline?: boolean;
}) {
  const { task, current, detail } = useSession();
  const video = isVideo(e, offline ? db.offline[e.URL] : undefined);
  const active = task?.key === e.URL ? task : null;
  const loaded =
    (current?.URL === e.URL && detail?.lines.length) ||
    active?.detail.lines.length;
  const { data: local, isPending } = useQuery({
    ...captionOptions(e.URL),
    enabled: !loaded && !e.Caption,
  });
  const captions = !!(loaded || local || e.Caption);
  const status = captions
    ? "有字幕"
    : active?.generate
      ? "字幕生成中"
      : isPending
        ? "字幕待查"
        : local === false
          ? "暂无字幕"
          : "字幕未知";
  const hint =
    loaded || local
      ? tr("本机已有字幕")
      : e.Caption
        ? tr("订阅源提供字幕，播放时加载")
        : (e.YouTube || e.YouTubeURL) && local === false
          ? tr("本机暂无字幕，在线播放时会尝试获取 YouTube 字幕")
          : tr(status);
  return (
    <span className="episode-badges">
      <span className={video ? "video-label" : "audio-label"}>
        {tr(video ? "视频" : "音频")}
      </span>
      <span className={captions ? "has-captions" : "no-captions"} title={hint}>
        {tr(status)}
      </span>
      {featured && <span>精选</span>}
    </span>
  );
}
