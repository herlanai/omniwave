import { EpisodeBadges } from "@/components/episode-badges";
import { useState } from "react";
import { Action, Thumb } from "@/components/controls";
import { Icon } from "@/components/icons";
import { addDialog } from "@/components/dialogs";
import { db, go, publish, save, useSession } from "@/lib/state";
import { openFeed, subscribe, loading } from "@/lib/library";
import { isVideo } from "@/lib/episode-status";
import { play } from "@/lib/player";
import { starterVideos, recommendedShows, showCover } from "@/lib/video-feeds";
import type { Episode } from "@/lib/types";

export function homeEpisodes(videoOnly: boolean) {
  const recent = db.feeds
    .flatMap((f) =>
      f.Episodes.slice(0, 16)
        .filter((e) => !videoOnly || isVideo(e))
        .map((e) => ({ ...e, show: f.Title })),
    )
    .sort((a, b) => (b.Date || "").localeCompare(a.Date || ""));
  const shown = new Set<string>(),
    counts = new Map<string, number>();
  const items: Episode[] = [];
  function add(e: Episode) {
    const key = e.YouTubeURL || e.URL;
    if (shown.has(key) || items.length >= 10) return;
    shown.add(key);
    items.push(e);
  }
  for (const e of recent) {
    const n = counts.get(e.show) || 0;
    if (n < (db.feeds.length > 5 ? 1 : 2)) {
      add(e);
      counts.set(e.show, n + 1);
    }
  }
  const latest = items.length;
  if (latest < 6) for (const { episode } of starterVideos) add({ ...episode });
  for (const e of recent) add(e);
  return { items, latest };
}

export function Home() {
  useSession();
  const [videoOnly, setVideoOnly] = useState(false);
  const { items, latest } = homeEpisodes(videoOnly);
  const picks = recommendedShows(db.feeds).slice(0, 6);
  return (
    <>
      {!db.welcomeDismissed && (
        <div className="welcome row">
          <div className="grow">
            <h2>欢迎使用 OmniWave</h2>
            <p>
              {db.feeds.length
                ? "已订阅 " + db.feeds.length + " 档节目，最新单集会自动更新。"
                : "从精选视频开始，或添加你喜欢的节目。"}
            </p>
          </div>
          <Action
            action="importShow"
            variant="primary"
            icon="Plus"
            label="导入 YouTube / 小宇宙"
            run={addDialog}
          />
          <Action
            action="dismissWelcome"
            icon="X"
            title="关闭欢迎提示"
            run={() => {
              db.welcomeDismissed = true;
              publish();
              save();
            }}
          />
        </div>
      )}
      <div className="home-layout">
        <div>
          <div className="home-heading row">
            <h2 className="grow">{latest ? "最新单集" : "精选视频"}</h2>
            {db.feeds.some(loading) && (
              <span className="spinner" title="正在更新订阅" />
            )}
            <Action
              action="videoOnly"
              variant={videoOnly ? "active" : "default"}
              aria-pressed={videoOnly}
              label="仅视频"
              run={() => setVideoOnly(!videoOnly)}
            />
            <Action action="all" label="查看全部" run={() => go("/library")} />
          </div>
          <div className="home-grid">
            {items.map((e, i) => (
              <Action
                key={e.URL}
                action="homePlay"
                n={i}
                className="home-card"
                title={e.Title}
                run={() => play(e, items)}
              >
                <span className="home-art">
                  {e.Image ? (
                    <img
                      alt=""
                      src={e.Image}
                      referrerPolicy="no-referrer"
                      loading={i < 4 ? "eager" : "lazy"}
                      onError={(ev) => (ev.currentTarget.hidden = true)}
                    />
                  ) : null}
                  <Icon name={isVideo(e) ? "CirclePlay" : "Headphones"} />
                  <EpisodeBadges
                    episode={e}
                    featured={
                      i >= latest &&
                      starterVideos.some((v) => v.episode.URL === e.URL)
                    }
                  />
                </span>
                <small className="clip">
                  {e.show} · {e.Date || e.Duration || "单集"}
                </small>
                <b>{e.Title}</b>
              </Action>
            ))}
          </div>
        </div>
        <div className="home-side">
          <div className="home-heading row">
            <h2 className="grow">推荐节目</h2>
            <Action
              action="more"
              label="更多"
              icon="ChevronRight"
              run={() => go("/discover")}
            />
          </div>
          {picks.map(({ name, url, topic, channel }, i) => {
            const Image =
              showCover(url) ||
              starterVideos.find((p) => p.url === channel)?.episode.Image;
            return (
              <div className="row home-show" key={url}>
                <Action
                  action="previewShow"
                  className="grow"
                  run={() => openFeed(url)}
                >
                  {Image ? (
                    <Thumb url={Image} />
                  ) : (
                    <span className={"tech-mark mark-" + (i % 4)}>
                      {name.slice(0, 2)}
                    </span>
                  )}
                  <span className="clip">
                    {name}
                    <small className="clip">{topic}</small>
                  </span>
                </Action>
                <Action
                  action="subscribeShow"
                  title={"订阅 " + name}
                  icon="Plus"
                  run={() =>
                    subscribe({ Title: name, URL: url, Image, Episodes: [] })
                  }
                />
              </div>
            );
          })}
          {db.feeds.length > 0 && (
            <>
              <div className="row home-heading">
                <h2 className="grow">订阅节目</h2>
                <Action action="add" icon="Plus" label="添加" run={addDialog} />
              </div>
              <div className="home-subs">
                {db.feeds.slice(0, 9).map((feed, i) => (
                  <Action
                    action="openSub"
                    key={feed.URL}
                    run={() => go("/feed", { feed })}
                  >
                    {showCover(feed.URL) || feed.Image ? (
                      <Thumb url={showCover(feed.URL) || feed.Image} />
                    ) : (
                      <span className={"tech-mark mark-" + (i % 4)}>
                        {feed.Title.slice(0, 2)}
                      </span>
                    )}
                    <span className="clip">{feed.Title}</span>
                  </Action>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
