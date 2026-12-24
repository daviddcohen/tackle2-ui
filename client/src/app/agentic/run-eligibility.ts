import { invalidTargetBranchReason } from "@app/api/agentic/contract";

import { capabilities } from "./capabilities";
import { isTerminalRunPhase } from "./projection";
import { ApplicationMigrationView } from "./types";

export { defaultTargetBranch } from "@app/api/agentic/contract";

export interface RunnableApplication {
  name?: string;
  repository?: { kind?: string; url?: string; branch?: string };
  identities?: readonly { role?: string }[];
}

export interface CredentialIdentity {
  kind?: string;
  default?: boolean;
}

export type RunBlocker =
  | { kind: "noRepository" }
  | { kind: "unsupportedRepository" }
  | { kind: "noCredential" }
  | { kind: "branchInvalid"; detail: string }
  | { kind: "branchMatchesSource"; branch: string };

export type ApplicationRunBlocker = Extract<
  RunBlocker,
  { kind: "noRepository" | "unsupportedRepository" | "noCredential" }
>;

/**
 * The harness pushes with an identity linked to the application with the role
 * `source`, else with the default identity of the kind `source`. Undefined when
 * the user cannot read the identities and none is linked.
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
 * The harness only clones Git repositories, and stops before any work when it
 * has no credential to push with.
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

/** The harness refuses to push onto the application's source branch. */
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

/**
 * The pages that offer Run migration plan and the dialog share this check, so
 * that no page offers a run that the dialog blocks. A block from the server's
 * preflight does not count while a run is in progress, nor for an application
 * without a configuration, as the user picks its plan.
 */
export type RunStartCheck =
  | { kind: "blocked"; blocker: ApplicationRunBlocker }
  | { kind: "blocked" | "reviewRequired"; reason: string | undefined };

export function runStartCheck(
  application: RunnableApplication,
  identities: readonly CredentialIdentity[] | undefined,
  view: ApplicationMigrationView | undefined,
  isPreflightServed: boolean = capabilities.applicationMigrations
): RunStartCheck | undefined {
  const blocker = applicationRunBlocker(application, identities);
  if (blocker != null) return { kind: "blocked", blocker };
  if (!isPreflightServed) return undefined;
  switch (view?.preflight) {
    case "blocked": {
      const isRunActive =
        view.runPhase != null && !isTerminalRunPhase(view.runPhase);
      return view.configured === false || isRunActive
        ? undefined
        : { kind: "blocked", reason: view.preflightReason };
    }
    case "reviewRequired":
      return { kind: "reviewRequired", reason: view.preflightReason };
    default:
      return undefined;
  }
}
