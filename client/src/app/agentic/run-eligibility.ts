/**
 * Why a run cannot be created for an application, checked on the client:
 * the preflight of a composed application migration view
 * (`applicationMigrations` off) and the target branch the Run migration
 * plan dialog sends.
 */
import { invalidTargetBranchReason } from "@app/api/agentic/contract";

/** A new run's default target branch: `konveyor/migration-<epoch seconds>`. */
export { defaultTargetBranch } from "@app/api/agentic/contract";

/**
 * The subset of an application these checks need. Kept structural (rather
 * than importing `Application` directly) so these checks stay decoupled
 * from the hub model shape.
 */
export interface RunnableApplication {
  name?: string;
  repository?: { kind?: string; url?: string; branch?: string };
  /** The identities linked to the application, each with its role. */
  identities?: readonly { role?: string }[];
}

/** A Hub identity (credential), as the default credential lookup reads it. */
export interface CredentialIdentity {
  kind?: string;
  default?: boolean;
}

/**
 * Why a run cannot be created for an application. Structural rather than a
 * message so callers own their own wording: a modal renders one of these
 * inline, while a bulk caller lists them as exclusions.
 */
export type RunBlocker =
  | { kind: "noRepository" }
  | { kind: "unsupportedRepository" }
  | { kind: "noCredential" }
  | { kind: "branchInvalid"; detail: string }
  | { kind: "branchMatchesSource"; branch: string };

/** Why no run can target an application, whatever its plan and branch. */
export type ApplicationRunBlocker = Extract<
  RunBlocker,
  { kind: "noRepository" | "unsupportedRepository" | "noCredential" }
>;

/**
 * Whether a run on `app` has a credential to push with, found the way the
 * harness finds it (`FetchGitCreds`, the Hub binding's
 * `Identity.Search().Direct("source").Indirect("source")`): an identity
 * linked to the application with the role `source`, else an identity of
 * kind `source` marked default. The two lookups are not symmetric (role on
 * the link, kind on the credential), and a `source` credential that is
 * neither linked nor the default is not used. Undefined when it cannot be
 * known: nothing is linked and `identities` (every Hub identity) could not
 * be read, as for a user without access to credentials.
 */
export function hasSourceCredential(
  app: RunnableApplication,
  identities: readonly CredentialIdentity[] | undefined
): boolean | undefined {
  if (app.identities?.some(({ role }) => role === "source")) return true;
  if (identities == null) return undefined;
  return identities.some(
    (identity) => identity.kind === "source" && identity.default === true
  );
}

/**
 * Why no run can target this application, regardless of agent or branch. The
 * harness clones from the Hub record and refuses it before any work
 * (`ValidateSourceRepository`): an application with no repository URL, or
 * one whose repository kind is set and is not Git (the Hub reports
 * Subversion as `subversion`), dooms every stage before it starts. So does
 * one with no credential to push with (`hasSourceCredential`): the harness
 * checks write access before the agent starts and fails the run. A
 * credential that exists but cannot push is not caught here: the UI cannot
 * test the token. Pass the Hub's identities when they could be read;
 * without them only a linked credential counts, and none is not reported.
 */
export function applicationRunBlocker(
  app: RunnableApplication,
  identities?: readonly CredentialIdentity[]
): ApplicationRunBlocker | undefined {
  if (!app.repository?.url) return { kind: "noRepository" };
  const kind = app.repository.kind?.trim().toLowerCase() ?? "";
  if (kind !== "" && kind !== "git") return { kind: "unsupportedRepository" };
  if (hasSourceCredential(app, identities) === false) {
    return { kind: "noCredential" };
  }
  return undefined;
}

/**
 * Why `branch` cannot be this application's target branch. Mirrors what the
 * backend checks when a run starts: a valid git refname that differs from the
 * source branch (the harness refuses to push onto the source branch).
 */
export function targetBranchBlocker(
  app: RunnableApplication,
  branch: string
): RunBlocker | undefined {
  const detail = invalidTargetBranchReason(branch);
  if (detail) return { kind: "branchInvalid", detail };
  const source = app.repository?.branch;
  if (source && branch.trim() === source)
    return { kind: "branchMatchesSource", branch: source };
  return undefined;
}
