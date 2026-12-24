/**
 * The path the app is served under, read from the document's `<base href>`
 * (rendered from `BASE_PATH` by the demo build, `/` otherwise). Always starts
 * and ends with a slash, for example `/` or `/tackle2-ui/`, and is `/` when
 * the document has no `<base href>`.
 */
export const getBasePath = (): string =>
  document.querySelector("base[href]")
    ? new URL(document.baseURI).pathname
    : "/";

/**
 * The base path in the form react-router's `basename` expects: no trailing
 * slash, so the default base `/` gives `""` (the router's own default).
 */
export const getRouterBasename = (): string => getBasePath().replace(/\/$/, "");

/** Resolve an app-relative path (no leading slash) against the base path. */
export const withBasePath = (relativePath: string): string =>
  `${getBasePath()}${relativePath}`;
