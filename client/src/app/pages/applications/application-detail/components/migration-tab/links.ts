import { generatePath } from "react-router-dom";

import { DevPaths } from "@app/Paths";
import { EntityId } from "@app/agentic";

import { LinkTo } from "./types";

/** A migration plan's page. */
export const planTo = (planId: EntityId, linkTo: LinkTo) =>
  linkTo(generatePath(DevPaths.migrationPlanDetails, { planId }));

/**
 * A stage page link from this application: it carries the application, so
 * a run of several applications opens on this one's agent run.
 */
export const stageRunTo = (
  runId: EntityId,
  stageId: EntityId,
  applicationId: number,
  linkTo: LinkTo
) =>
  linkTo(
    generatePath(DevPaths.stageRunDetails, { runId, stageId }),
    `?${new URLSearchParams({ application: String(applicationId) })}`
  );
