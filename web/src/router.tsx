import {
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { Shell } from "./components/shell";
import { history } from "./lib/state";
import { Home } from "./pages/home";
import { Discovery, Results } from "./pages/discovery";
import { LibraryPage } from "./pages/library";
import { EpisodePage } from "./pages/episode";
const root = createRootRoute({ component: Shell });
const getParentRoute = () => root;
const routes = root.addChildren([
  createRoute({ getParentRoute, path: "/", component: Home }),
  createRoute({ getParentRoute, path: "/discover", component: Discovery }),
  createRoute({ getParentRoute, path: "/results", component: Results }),
  createRoute({ getParentRoute, path: "/episode", component: EpisodePage }),
  ...(["/feed", "/library", "/fav", "/offline", "/recent"] as const).map(
    (path) => createRoute({ getParentRoute, path, component: LibraryPage }),
  ),
]);
export const router = createRouter({
  routeTree: routes,
  history,
  defaultPendingMs: 0,
});
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
