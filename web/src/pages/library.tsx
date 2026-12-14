import { useLocation } from "@tanstack/react-router";
import { Action, Thumb } from "@/components/controls";
import { Icon } from "@/components/icons";
import { Input } from "@/components/ui/input";
import { EpisodeBadges } from "@/components/episode-badges";
import { EpisodeButtons } from "@/components/episode-buttons";
import {
  db,
  fmt,
  go,
  history,
  positions,
  stats,
  useSession,
} from "@/lib/state";
import {
  feedErrors,
  filtered,
  loading,
  pickLocal,
  subscribe,
  toggleFinished,
  unsubscribe,
  updateFeed,
} from "@/lib/library";
import { menu } from "@/lib/catalog";
import { tr } from "@/lib/locale";
import { enqueue, play } from "@/lib/player";

export function LibraryPage() {
  const { current } = useSession();
  const { pathname, state } = useLocation();
  const feed =
    pathname === "/feed"
      ? (db.feeds.find((f) => f.URL === state.feed?.URL) ?? state.feed)
      : undefined;
  const subscribed = feed && db.feeds.some((f) => f.URL === feed.URL);
  const all = feed
    ? feed.Episodes.map((e) => ({ ...e, show: feed.Title }))
    : pathname === "/library"
      ? db.feeds
          .flatMap((f) => f.Episodes.map((e) => ({ ...e, show: f.Title })))
          .sort((a, b) => (b.Date || "").localeCompare(a.Date || ""))
      : pathname === "/recent"
        ? db.recent
        : pathname === "/fav"
          ? Object.values(db.liked)
          : Object.values(db.offline).map((x) => x.episode);
  const offline = pathname === "/offline";
  const items = filtered(all, state.filter, state.term, offline);
  const offset = Math.min(
    state.offset || 0,
    Math.max(0, Math.floor((items.length - 1) / 60) * 60),
  );
  function update(offset: number, form?: HTMLFormElement | null) {
    const data = form ? new FormData(form) : null;
    history.replace(pathname, {
      ...state,
      offset,
      ...(data
        ? { term: String(data.get("term")), filter: String(data.get("filter")) }
        : {}),
    });
    document.getElementById("view")!.scrollTop = 0;
  }
  const pager = items.length > 60 && (
    <div className="row wrap">
      {offset > 0 && (
        <Action
          action="page"
          icon="ChevronLeft"
          n={offset - 60}
          run={() => update(offset - 60)}
        />
      )}{" "}
      {1 + offset / 60} / {Math.ceil(items.length / 60)}{" "}
      {offset + 60 < items.length && (
        <Action
          action="page"
          icon="ChevronRight"
          n={offset + 60}
          run={() => update(offset + 60)}
        />
      )}
    </div>
  );
  return (
    <>
      {feed ? (
        <>
          <div className="row">
            <Thumb url={feed.Image} />
            <div className="grow">
              <h1>{feed.Title}</h1>
              <p>{all.length} 集</p>
            </div>
          </div>
          {feed.Description && (
            <p className="show-description">{feed.Description}</p>
          )}
          <div className="row wrap">
            {items.length > 0 && (
              <Action
                action="play"
                n={0}
                icon="Play"
                label="播放全部"
                variant="primary"
                run={() => play(items[0], items)}
              />
            )}
            {subscribed ? (
              <Action
                action="unsubscribe"
                icon="Check"
                label="取消订阅"
                run={() => unsubscribe(feed.URL)}
              />
            ) : (
              <Action
                action="subscribe"
                icon="Plus"
                label="订阅节目"
                run={() => subscribe(feed)}
              />
            )}
          </div>
        </>
      ) : (
        <h1>{tr(menu.find((m) => "/" + m[0] === pathname)?.[2] || "")}</h1>
      )}
      {feed && !all.length ? (
        <div className="empty">
          {loading(feed) ? (
            tr("正在读取节目…")
          ) : (
            <>
              {feedErrors.get(feed.URL) || "暂无单集"}
              <Action
                action="retryFeed"
                icon="RefreshCw"
                label="重试"
                run={() => updateFeed(feed)}
              />
            </>
          )}
        </div>
      ) : (
        <>
          {pathname === "/offline" && (
            <Action
              action="localFile"
              icon="Plus"
              label="导入本地音视频"
              run={pickLocal}
            />
          )}
          <form
            key={pathname + feed?.URL + state.term + state.filter}
            id="librarySearch"
            onSubmit={(e) => {
              e.preventDefault();
              update(0, e.currentTarget);
            }}
          >
            <i>
              <Icon name="Search" />
            </i>
            <Input
              type="search"
              name="term"
              id="libraryTerm"
              placeholder="在此列表搜索节目、单集或日期"
              defaultValue={state.term || ""}
              onChange={(e) => {
                if (!e.target.value) update(0, e.target.form);
              }}
            />
            <select
              name="filter"
              id="libraryFilter"
              aria-label="收听状态"
              defaultValue={state.filter || ""}
              onChange={(e) => update(0, e.target.form)}
            >
              <option value="">全部状态</option>
              <option value="video">{tr("仅视频")}</option>
              <option value="new">未听完</option>
              <option value="playing">收听中</option>
              <option value="finished">已听完</option>
            </select>
            <Action action="filter" type="submit" label="搜索" />
          </form>
          {pager}
          {items.slice(offset, offset + 60).map((e, j) => {
            const i = offset + j;
            const meta = [
              e.show,
              e.Date,
              e.Duration,
              stats.finished[e.URL]
                ? "已听完"
                : positions[e.URL]
                  ? "已听 " + fmt(positions[e.URL])
                  : "",
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <div className="row item" key={e.URL + i}>
                <Action
                  action="play"
                  n={i}
                  className="grow"
                  run={() => play(e, items)}
                >
                  <Thumb url={e.Image} />
                  <span
                    className={"clip " + (current?.URL === e.URL ? "on" : "")}
                  >
                    {e.Title}
                    <small className="clip">
                      <EpisodeBadges episode={e} offline={offline} />
                      {meta}
                    </small>
                  </span>
                </Action>
                <Action
                  action="finish"
                  icon="Check"
                  n={i}
                  variant={stats.finished[e.URL] ? "active" : "default"}
                  run={() => toggleFinished(e.URL)}
                />
                <Action
                  action="enqueue"
                  icon="ListMusic"
                  n={i}
                  run={() => enqueue(e)}
                />
                <EpisodeButtons e={e} index={i} />
                <Action
                  action="play"
                  icon="CirclePlay"
                  n={i}
                  run={() => play(e, items)}
                />
              </div>
            );
          })}
          {!items.length && (
            <div className="empty">
              {tr("暂无单集")}
              <Action
                action="home"
                icon="Compass"
                label="去发现播客"
                run={() => go("/discover")}
              />
            </div>
          )}
          {pager}
        </>
      )}
    </>
  );
}
