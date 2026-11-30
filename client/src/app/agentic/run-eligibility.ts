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
  repository?: { url?: string; branch?: string };
}

/**
 * Why a run cannot be created for an application. Structural rather than a
 * message so callers own their own wording: a modal renders one of these
 * inline, while a bulk caller lists them as exclusions.
 */
export type RunBlocker =
  | { kind: "noRepository" }
  | { kind: "branchInvalid"; detail: string }
  | { kind: "branchMatchesSource"; branch: string };

/**
 * Why no run can target this application, regardless of agent or branch. The
 * harness clones from the Hub record, so an application with no repository
 * URL dooms every stage before it starts.
 */
export function applicationRunBlocker(
  app: RunnableApplication
): RunBlocker | undefined {
  return app.repository?.url ? undefined : { kind: "noRepository" };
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

/** Both checks; the branch check is skipped when no branch is chosen yet. */
export function runBlocker(
  app: RunnableApplication,
  branch?: string
): RunBlocker | undefined {
  return (
    applicationRunBlocker(app) ??
    (branch === undefined ? undefined : targetBranchBlocker(app, branch))
  );
}
