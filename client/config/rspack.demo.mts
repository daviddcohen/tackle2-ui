import { fileURLToPath } from "node:url";
import path from "path";

import { rspack } from "@rspack/core";
import type { Configuration } from "@rspack/core";
import HtmlWebpackPlugin from "html-webpack-plugin";
import { merge } from "rspack-merge";

import { type ClientEnv, brandingStrings } from "@konveyor-ui/common";

import { brandingPath } from "./rspack.common.mjs";
import productionConfiguration from "./rspack.prod.mjs";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const pathTo = (relativePath: string) => path.resolve(__dirname, relativePath);
const faviconPath = path.resolve(brandingPath, "favicon.ico");

/**
 * Static demo build for GitHub Pages (`npm run build:demo`): the agentic UI
 * on the MSW mock data, with no backend and no Node server.
 *
 * - The bundle is optimized like a production build but compiled as a
 *   development bundle (`NODE_ENV=development` in the script), the only kind
 *   that starts the mock and the masquerade role switcher. `npm run build`
 *   and `rspack.prod.mts` are unchanged and keep ignoring `MOCK`.
 * - index.html and 404.html are rendered at build time with a fixed
 *   `window._env`; static hosts serve 404.html for unknown paths, so deep
 *   links load the app.
 * - `BASE_PATH` (default `/`) is the path the site is served under. It goes
 *   into `<base href>`, which the router basename, the mock worker and the
 *   locale and branding URLs resolve against.
 */

/** Normalize to a leading and trailing slash: `a/b` gives `/a/b/`. */
const normalizeBasePath = (basePath = "") => {
  // It goes unescaped into <base href>, so only URL path characters pass.
  if (!/^[A-Za-z0-9._~/-]*$/.test(basePath)) {
    throw new Error(
      `BASE_PATH ${JSON.stringify(basePath)} may only contain letters, digits and . _ ~ / -`
    );
  }
  return `/${basePath}/`.replace(/\/{2,}/g, "/");
};

/**
 * `window._env` over the client's defaults (client/src/app/env.ts): the mock
 * data, no sign-in, and the agentic UI on. Fixed, so no variable of the build
 * machine reaches the published page.
 */
const demoClientEnv: Partial<ClientEnv> = {
  MOCK: "stub",
  AUTH_REQUIRED: "false",
  AGENTIC_ENABLED: "true",
};

const templateParameters = {
  _env: btoa(JSON.stringify(demoClientEnv)),
  branding: brandingStrings,
  basePath: normalizeBasePath(process.env.BASE_PATH),
};

const config = merge(productionConfiguration, {
  optimization: { nodeEnv: "development" },
  plugins: [
    new rspack.CopyRspackPlugin({
      patterns: [{ from: pathTo("../public/mockServiceWorker.js") }],
    }),
    ...["index.html", "404.html"].map(
      (filename) =>
        new HtmlWebpackPlugin({
          filename,
          template: pathTo("../public/index.html.ejs"),
          templateParameters,
          favicon: faviconPath,
          minify: {
            collapseWhitespace: false,
            keepClosingSlash: true,
            minifyJS: true,
            removeEmptyAttributes: true,
            removeRedundantAttributes: true,
          },
        })
    ),
  ],
} as Configuration);

// No Node server renders the template, so do not publish it as a raw file.
config.plugins = config.plugins?.filter(
  (plugin) =>
    !(
      plugin instanceof HtmlWebpackPlugin &&
      plugin.userOptions.filename === "index.html.ejs"
    )
);

export default config;
