import { useEffect, useLayoutEffect } from "react";
import { Outlet, useLocation } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  db,
  history,
  go,
  initialize,
  publish,
  report,
  useSession,
} from "@/lib/state";
import { modelOptions } from "@/lib/api";
import { menu, techShows } from "@/lib/catalog";
import { importLocal, openFeed, refresh, search } from "@/lib/library";
import { showCover } from "@/lib/video-feeds";
import { tr } from "@/lib/locale";
import { Action, Thumb } from "./controls";
import { Icon } from "./icons";
import { Input } from "./ui/input";
import {
  DialogHost,
  addDialog,
  listenStats,
  manage,
  settings,
} from "./dialogs";
import { VideoInfo } from "@/pages/episode";
import { Dock, Footer } from "./player";
export function Shell() {
  const { data, error } = useQuery({
    queryKey: ["library"],
    queryFn: initialize,
    staleTime: Infinity,
  });
  if (error) return <p role="alert">{error.message}</p>;
  return data ? <Desktop /> : null;
}
function Desktop() {
  const app = useSession();
  useQuery(modelOptions);
  const { pathname, state } = useLocation();
  const status = app.importStatus;
  useEffect(() => {
    refresh().catch(report);
    const id = setInterval(() => refresh().catch(report), 3600000);
    return () => clearInterval(id);
  }, []);
  useLayoutEffect(() => {
    document.documentElement.lang = ["zh-CN", "zh-TW", "en", "ja"][
      db.lang || 0
    ];
  }, [db.lang]);
  useLayoutEffect(() => {
    document.getElementById("view")!.scrollTop = 0;
    if (pathname !== "/episode")
      document.getElementById("dock")!.classList.remove("wide");
  }, [pathname, state.key]);
  return (
    <>
      <aside>
        <strong className="brand">
          <img src="/logo.svg" alt="" width="38" height="38" />
          <img
            className="wordmark"
            src="/wordmark.svg"
            alt="OmniWave"
            width="132"
            height="21"
          />
        </strong>
        <nav id="nav">
          {menu.map(([name, icon, label]) => {
            const path = name === "home" ? "/" : (`/${name}` as const);
            return (
              <Action
                key={name}
                action={name}
                icon={icon}
                label={label}
                variant={path === pathname ? "active" : "default"}
                run={() => go(path)}
              />
            );
          })}
        </nav>
        <div className="line" />
        <div className="row small">
          {tr("我的订阅")}
          <span className="grow" />
          <Action
            action="manage"
            icon="Library"
            title="导入与导出订阅"
            run={manage}
          />
          <Action action="add" icon="Plus" title="添加订阅" run={addDialog} />
        </div>
        <div id="subs">
          {db.feeds.map((feed, n) => {
            const pick = techShows.findIndex((s) => s[2] === feed.URL);
            return (
              <Action
                key={feed.URL}
                action="sub"
                n={n}
                variant={
                  pathname === "/feed" && state.feed?.URL === feed.URL
                    ? "active"
                    : "default"
                }
                run={() => go("/feed", { feed })}
              >
                {pick < 0 ||
                (pick >= 4 && (showCover(feed.URL) || feed.Image)) ? (
                  <Thumb url={showCover(feed.URL) || feed.Image} />
                ) : (
                  <span className={"tech-mark mark-" + pick}>
                    {techShows[pick][1]}
                  </span>
                )}
                <span className="clip">{feed.Title}</span>
              </Action>
            );
          })}
        </div>
        <Action
          action="stats"
          icon="AudioLines"
          label="收听统计"
          run={listenStats}
        />
        <Action action="settings" icon="Settings" label="设置" run={settings} />
      </aside>
      <main>
        <header>
          <Action
            action="back"
            icon="ChevronLeft"
            title="返回"
            run={() => (history.canGoBack() ? history.back() : go("/"))}
          />
          <form
            id="search"
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              search(
                String(data.get("query")).trim(),
                String(data.get("kind")),
              ).catch(report);
            }}
          >
            <select id="searchKind" name="kind" aria-label="搜索范围">
              <option value="podcast">播客</option>
              <option value="yt">YouTube</option>
            </select>
            <i>
              <Icon name="Search" />
            </i>
            <Input
              id="query"
              name="query"
              placeholder={tr("搜索节目，或粘贴小宇宙、YouTube、RSS 链接")}
              required
            />
          </form>
          <span className="grow" />
          <Action
            action="refresh"
            icon="RefreshCw"
            title="更新订阅"
            run={() => refresh(true)}
          />
          <Action
            action="add"
            variant="primary"
            icon="Plus"
            label="添加订阅"
            run={addDialog}
          />
        </header>
        <div id="importStatus" role="status" hidden={!status}>
          {status && (
            <>
              {!status.error && <span className="spinner" />}
              <span className="grow">{status.message}</span>
              {status.error && (
                <>
                  <Action
                    action="retryImport"
                    icon="RefreshCw"
                    label="重试"
                    run={() => openFeed(status.url)}
                  />
                  {status.youtube && (
                    <Action
                      action="settings"
                      icon="Settings"
                      label="设置"
                      run={settings}
                    />
                  )}
                </>
              )}
              <Action
                action="dismiss"
                icon="X"
                run={() => {
                  app.importStatus = null;
                  publish();
                }}
              />
            </>
          )}
        </div>
        <div
          id="workspace"
          className={pathname === "/episode" ? "watching" : ""}
        >
          <div className="media-column">
            <Dock />
            {pathname === "/episode" && app.current && (
              <VideoInfo key={app.current.URL} e={app.current} />
            )}
          </div>
          <section id="view">
            <Outlet />
          </section>
        </div>
      </main>
      <Footer />
      <Input
        type="file"
        hidden
        id="localFile"
        accept="audio/*,video/*"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) importLocal(f).catch(report);
        }}
      />
      <DialogHost />
      <div id="toast" hidden={!app.toast}>
        {tr(app.toast)}
      </div>
    </>
  );
}
