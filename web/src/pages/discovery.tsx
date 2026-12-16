import { EpisodeBadges } from "@/components/episode-badges";
import { useLocation } from "@tanstack/react-router";
import { Action, Thumb } from "@/components/controls";
import { Icon } from "@/components/icons";
import { db, fmt, positions, publish, stats, useSession } from "@/lib/state";
import {
  featured,
  highlights,
  techFeed,
  techShows,
  type Card,
} from "@/lib/catalog";
import { openFeed, subscribe } from "@/lib/library";
import { play } from "@/lib/player";
import { tr } from "@/lib/locale";
function Cards({ list }: { list: readonly Card[] }) {
  return (
    <div className="grid">
      {list.map(([name, author, url, bg, fg, art, img], i) => (
        <Action
          key={url + i}
          action="open"
          n={i}
          className="card"
          run={() => openFeed(url)}
        >
          {img ? (
            <img className="cover" loading="lazy" src={img} alt="" />
          ) : (
            <div className="artwork" style={{ background: bg, color: fg }}>
              {art}
            </div>
          )}
          <h3 className="clip">{name}</h3>
          <small className="clip" style={{ maxWidth: "100%" }}>
            {author}
          </small>
        </Action>
      ))}
    </div>
  );
}
export function Results() {
  const list = useLocation({ select: (l) => l.state.results });
  return (
    <>
      <h1>{tr("搜索结果")}</h1>
      {list?.length ? (
        <Cards list={list} />
      ) : (
        <p>没有找到节目，试试其他关键词。</p>
      )}
    </>
  );
}
export function Discovery() {
  const app = useSession(),
    slide = app.slide;
  const [index, desc] = highlights[slide],
    [title, author, url] = featured[index];
  function move(n: number) {
    app.slide = (n + highlights.length) % highlights.length;
    publish();
  }
  const item = db.recent.find(
    (e) => positions[e.URL] > 0 && !stats.finished[e.URL],
  );
  const ready = db.feeds
    .filter((feed) => feed.Episodes.length > 0)
    .sort((a, b) =>
      (b.Episodes[0].Date || "").localeCompare(a.Episodes[0].Date || ""),
    )
    .slice(0, 4);
  return (
    <>
      <h1>{tr("发现")}</h1>
      <div className="hero">
        <small>
          {tr("今日精选")} <span> / </span> {author}
        </small>
        <h1>{index === 5 ? "StartUp" : title}</h1>
        <p>{tr(desc)}</p>
        <Action
          action="open"
          icon="CirclePlay"
          label="浏览单集"
          n={index}
          run={() => openFeed(url)}
        />
        <div className="slides">
          {highlights.map(([id], i) => (
            <Action
              action="slide"
              key={id}
              n={i}
              aria-label={featured[id][0]}
              aria-pressed={slide === i}
              run={() => move(i)}
            />
          ))}
        </div>
        <div className="arrows">
          <Action
            action="slide"
            icon="ChevronLeft"
            run={() => move(slide - 1)}
          />
          <Action
            action="slide"
            icon="ChevronRight"
            run={() => move(slide + 1)}
          />
        </div>
      </div>
      {item && (
        <Action
          className="resume"
          action="resume"
          run={() => play(item, [item])}
        >
          <Thumb url={item.Image} />
          <span className="grow clip">
            <small>
              <EpisodeBadges episode={item} />
              继续收听 · {fmt(positions[item.URL])}
            </small>
            <span className="clip">{item.Title}</span>
          </span>
          <Icon name="CirclePlay" />
        </Action>
      )}
      {ready.length > 0 && (
        <>
          <h2>{tr("可直接浏览")}</h2>
          <div className="tech-picks">
            {ready.map((feed) => (
              <div className="tech-pick" key={feed.URL}>
                <Action
                  action="open"
                  className="grow"
                  run={() => openFeed(feed.URL)}
                >
                  <Thumb url={feed.Image || feed.Episodes[0].Image} />
                  <span className="grow clip">
                    {feed.Title}
                    <small className="clip">{feed.Episodes[0].Title}</small>
                  </span>
                  <Icon name="ChevronRight" />
                </Action>
              </div>
            ))}
          </div>
        </>
      )}
      <h2>{tr("科技精选")}</h2>
      <div className="tech-picks">
        {techShows.map(([name, mark, url, topic, video], i) => {
          const feed = db.feeds.find((f) => f.URL === url);
          const open = () => openFeed(url);
          return (
            <div className="tech-pick" key={url}>
              <Action action="tech" n={i} className="grow" run={open}>
                <span className={"tech-mark mark-" + i}>{mark}</span>
                <span className="clip">
                  {name}
                  <small className="clip">
                    {tr(video ? "视频" : "播客")} · {tr(topic)}
                  </small>
                </span>
              </Action>
              {feed ? (
                <Action
                  action="tech"
                  icon="Check"
                  variant="selected"
                  n={i}
                  run={open}
                />
              ) : (
                <Action
                  action="addTech"
                  icon="Plus"
                  n={i}
                  run={() => subscribe(techFeed(techShows[i]), false)}
                />
              )}
            </div>
          );
        })}
      </div>
      <h2>{tr("精选播客")}</h2>
      <Cards list={featured} />
    </>
  );
}
