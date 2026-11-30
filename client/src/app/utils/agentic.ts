import { AxiosError } from "axios";

import { getAxiosErrorMessage } from "@app/utils/utils";

/** 45s, 9m 5s, 2h 15m: hours from one hour on, without seconds. */
export function formatDuration(seconds?: number): string {
  if (seconds == null) return "-";
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return s > 0 ? `${m}m ${s}s` : `${m}m`;
  }
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export function truncate(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, max - 1) + "…";
}

// ------------------------------------------------------------ fetch errors

/**
 * True when a Hub `/hub/agentic/*` request failed because the Hub's own
 * ServiceAccount was denied by Kubernetes RBAC. The Hub reads agentic CRs from
 * its own namespace only, so this fires when the resources (or the Role that
 * grants `konveyor.io` access) were created somewhere else; the message looks
 * like `agents.konveyor.io is forbidden: User "system:serviceaccount:...:tackle-hub"
 * cannot list resource "agents" in API group "konveyor.io" in the namespace "..."`.
 */
export function isAgenticRbacError(error: unknown): boolean {
  if (!(error instanceof AxiosError)) return false;
  const status = error.response?.status;
  if (status !== 500 && status !== 403) return false;
  const message = getAxiosErrorMessage(error);
  // Kubernetes' RBAC denial on a konveyor.io resource, not any message that
  // has the words: a quoted value, an Invalid cause `spec.x: Forbidden`, or
  // a quota or terminating-namespace Forbidden (no `User`).
  return /(?:^|\s)\S+\.konveyor\.io(?: "[^"]*")? is forbidden: User "/.test(
    message
  );
}
