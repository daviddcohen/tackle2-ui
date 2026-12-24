import dayjs from "dayjs";

import { Ref } from "@app/api/models";

/** `scheme://[user@]host[:port]/path`. */
const URL_FORM =
  /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/]*@)?([^/:]+)(?::\d*)?(?:\/(.*))?$/i;
/** scp-style `[user@]host:path`. */
const SCP_FORM = /^(?:[^@/]*@)?([^/:]+):(?!\/\/)(.*)$/;

/**
 * A repository URL as a key, `host/path` in lower case: the scheme, user
 * and port aside, without a trailing `/` or `.git`. One repository gives
 * one key over https, ssh and scp-style URLs. The path is lowercased too:
 * a false match only gives an application its own branch, a missed one
 * lets two runs push to one branch.
 */
export const repositoryKey = (url: string | undefined) => {
  const trimmed = url?.trim();
  if (!trimmed) return undefined;
  const match = URL_FORM.exec(trimmed) ?? SCP_FORM.exec(trimmed);
  const clean = (path: string) =>
    path
      .replace(/^\/+/, "")
      .replace(/\/+$/, "")
      .replace(/\.git$/i, "")
      .replace(/\/+$/, "");
  if (match == null) return clean(trimmed).toLowerCase() || undefined;
  const [, host, path = ""] = match;
  return `${host}/${clean(path)}`.toLowerCase();
};

/** The most characters of a name a branch part carries. */
const SLUG_LENGTH = 40;

/** A name as a branch part, accents dropped; empty when nothing is left. */
const nameSlug = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_LENGTH)
    .replace(/^-+|-+$/g, "");

/**
 * The branch an application's run pushes to: `branch` itself, or, when
 * other applications of the inventory hold its repository,
 * `<branch>-<slug>-<id>`. The id makes it unique whatever the other
 * applications are called, and it stays the same when they change.
 */
export const runBranch = (
  application: Ref,
  sharesRepository: boolean,
  branch: string
) =>
  sharesRepository
    ? `${branch}-${nameSlug(application.name) || "app"}-${application.id}`
    : branch;

const utf8Bytes = (text: string) => new TextEncoder().encode(text).length;

/**
 * The most bytes of a typed target branch. The whole ref stays within 255
 * bytes, as GitHub refuses longer ones. On a shared repository `runBranch`
 * adds `-<slug>-<id>` (an id of up to 12 digits).
 */
export const MAX_TARGET_BRANCH_BYTES =
  255 - "refs/heads/".length - (1 + SLUG_LENGTH + 1 + 12);

export const isBranchTooLong = (branch: string) =>
  utf8Bytes(branch) > MAX_TARGET_BRANCH_BYTES;

/**
 * A new run's default target branch: `konveyor/<plan>-<yyyymmdd-hhmmss>`
 * (UTC), with `migration` where there is no one plan.
 */
export const defaultRunBranch = (planName: string | undefined, at: Date) => {
  const plan = planName != null ? nameSlug(planName) : "";
  return `konveyor/${plan || "migration"}-${dayjs.utc(at).format("YYYYMMDD-HHmmss")}`;
};
