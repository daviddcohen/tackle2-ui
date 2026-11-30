import { BreadcrumbEntry, useBreadcrumbs } from "@app/hooks/useBreadcrumbs";

/**
 * An entity page's trail: the one carried in history state by in-app
 * navigation, else `fallback` (the entity's canonical hierarchy). A pasted
 * URL or a new tab has no history state, so it shows `fallback`.
 */
export const useEntityBreadcrumbs = (
  title: string,
  fallback: BreadcrumbEntry[]
) => useBreadcrumbs(title, fallback);
