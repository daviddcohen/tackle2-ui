import axios from "axios";

import {
  ApplicationMigrationMap,
  ApplicationMigrationView,
  StartApplicationMigrationsRequest,
  StartApplicationMigrationsResponse,
} from "../../../agentic";

import { AGENTIC_ENDPOINTS } from "./paths";

const { applicationMigrations: APPLICATION_MIGRATIONS } = AGENTIC_ENDPOINTS;

// ---------------------------------------------------------------------------
// Application migrations. Real backend: missing. A Hub aggregate per
// application (resolved Plan, preflight, latest run, intervention, effective
// skills). Bulk start maps to one `POST /hub/agentic/workflowruns` per
// application (optional `modelId` and `params` become `spec.gateway` and
// `spec.params`; the prototype API ignores them), but "recommended Plan"
// resolution and preflight are Hub logic. Approve/reject is an ACP permission
// answer inside a live session (see the approve note above).
// ---------------------------------------------------------------------------

export const getApplicationMigrations = (applicationIds: number[]) =>
  axios
    .get<ApplicationMigrationMap>(APPLICATION_MIGRATIONS, {
      params: { applicationIds: applicationIds.join(",") },
    })
    .then(({ data }) => data);

export const startApplicationMigrations = (
  request: StartApplicationMigrationsRequest
) =>
  axios
    .post<StartApplicationMigrationsResponse>(APPLICATION_MIGRATIONS, request)
    .then(({ data }) => data);

export const resolveApplicationMigrationRequest = ({
  applicationId,
  decision,
}: {
  applicationId: number;
  decision: "approve" | "reject";
}) =>
  axios
    .post<ApplicationMigrationView>(
      `${APPLICATION_MIGRATIONS}/${applicationId}/requests/current`,
      { decision }
    )
    .then(({ data }) => data);
