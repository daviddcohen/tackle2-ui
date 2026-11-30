import {
  type Path,
  type To,
  createPath,
  parsePath,
  useLocation,
} from "react-router-dom";

export interface BreadcrumbEntry {
  title: string;
  path?: string;
}

export interface BreadcrumbState {
  breadcrumbs?: BreadcrumbEntry[];
}

/**
 * A router destination and the history state that goes with it. React Router
 * takes the two separately (`<Link to state>`, `navigate(to, { state })`), so
 * a link spreads it (`<Link {...target}>`) and a navigation passes both.
 */
export interface LinkTarget {
  to: To;
  state?: BreadcrumbState;
}

/** A trail belongs to a history entry, so browser Back, Forward and reload retain it. */
export const useIncomingBreadcrumbs = () => {
  const { state } = useLocation();
  const entries = (state as BreadcrumbState | null)?.breadcrumbs;
  if (!Array.isArray(entries)) return undefined;
  // History state can come from an older client or another navigation surface.
  return entries.filter(
    (entry): entry is BreadcrumbEntry =>
      entry != null &&
      typeof entry.title === "string" &&
      entry.title.length > 0 &&
      typeof entry.path === "string" &&
      entry.path.startsWith("/") &&
      !entry.path.startsWith("//")
  );
};

/** The pathname, selected drawer and profile anchor identify the entity; other parameters describe its view. */
const entityKey = (path: string) => {
  const { pathname, search, hash = "" } = parsePath(path);
  const selection = [...new URLSearchParams(search)].filter(
    ([key]) => key === "activeItem" || key.endsWith(":activeItem")
  );
  return `${pathname}${hash}?${new URLSearchParams(selection)}`;
};

/** Returning to an ancestor restores its view and removes descendants instead of making a cycle. */
export const breadcrumbTo = (
  pathname: string,
  search: string,
  trail: BreadcrumbEntry[]
): { to: Path; state: BreadcrumbState } => {
  const destination = pathname + search;
  const ancestorIndex = trail.findIndex(
    (entry) =>
      entry.path != null && entityKey(entry.path) === entityKey(destination)
  );
  const ancestorPath = trail[ancestorIndex]?.path;
  const target = parsePath(ancestorPath ?? destination);
  return {
    to: {
      pathname: target.pathname ?? "/",
      search: target.search ?? "",
      hash: target.hash ?? "",
    },
    state: {
      breadcrumbs: ancestorIndex >= 0 ? trail.slice(0, ancestorIndex) : trail,
    },
  };
};

/**
 * An entity page's trail: the one carried in history state by in-app
 * navigation, else `fallback` (the entity's canonical hierarchy). A pasted
 * URL or a new tab has no history state, so it shows `fallback`.
 */
export const useBreadcrumbs = (title: string, fallback: BreadcrumbEntry[]) => {
  const location = useLocation();
  const incoming = useIncomingBreadcrumbs();
  const ancestors = incoming ?? fallback;
  const linkCrumbs = [...ancestors, { title, path: createPath(location) }];
  return {
    breadcrumbs: [...ancestors, { title }],
    linkCrumbs,
    to: (pathname: string, search = "") =>
      breadcrumbTo(pathname, search, linkCrumbs),
  };
};
