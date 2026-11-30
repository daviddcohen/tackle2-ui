/**
 * For the mock's module tests: starts plan runs and decides what they wait
 * for the way the REST client does (`api/rest/agentic/application-
 * migrations.ts`), on `execution.ts` directly. A start resolves the plan
 * and target profile of each application from the migration paths
 * (`toPlanRunGroups`), is refused before any write when one has no plan or
 * needs a pick, then starts one workflow run per application, one plan run
 * per plan.
 */
import type {
  EntityRef,
  StartApplicationMigrationsRequest,
} from "@app/agentic";
import { toPlanRunGroups, toResourceName } from "@app/agentic/adapters";

import * as execution from "./execution";

let sequence = 0;

/**
 * Starts the request's applications as the client does. A refusal throws
 * `needsPick` or `noPlan` with the application it is about.
 */
export const startMigrations = (
  request: StartApplicationMigrationsRequest
): { planRuns: EntityRef[] } => {
  const resolved = toPlanRunGroups(request, execution.listMigrationPaths());
  if ("blocked" in resolved) {
    const { kind, applicationId } = resolved.blocked;
    throw new Error(`${kind} (application ${applicationId})`);
  }
  return {
    planRuns: resolved.groups.map(({ planId, applications }) => {
      sequence += 1;
      const planRunId = `${toResourceName(planId, 40) || "run"}-t${sequence}`;
      const excludedSkillIds = request.excludedSkills
        ?.find(({ plan }) => plan.id === planId)
        ?.skills.map(({ id }) => id);
      applications.forEach(({ applicationId, targetProfile }) =>
        execution.startWorkflowRun({
          planRunId,
          name: `${planRunId}-${applicationId}`,
          planId,
          applicationId,
          targetBranch: request.targetBranch,
          ...(request.modelId ? { gateway: request.modelId } : {}),
          ...(request.params != null ? { params: request.params } : {}),
          ...(targetProfile !== undefined
            ? { targetProfileId: targetProfile?.id ?? null }
            : {}),
          ...(excludedSkillIds != null ? { excludedSkillIds } : {}),
        })
      );
      return { id: planRunId, name: execution.getPlanRun(planRunId).name };
    }),
  };
};

/**
 * Decides what the application's latest run waits for, as the client
 * does: the awaiting stage of the latest run the application is in.
 * Throws when nothing waits.
 */
export const decideApplicationRequest = (
  applicationId: number,
  decision: "approve" | "reject"
) => {
  const waiting = execution
    .listPlanRuns()
    .filter((run) =>
      run.applications.some((application) => application.id === applicationId)
    )
    .flatMap((run) =>
      run.stageRuns
        .filter((stage) => stage.status === "AwaitingApproval")
        .map((stage) => ({ run, stage }))
    )
    .sort((a, b) => b.run.startedAt.localeCompare(a.run.startedAt))[0];
  if (waiting == null) {
    throw new Error(`Nothing of application ${applicationId} waits.`);
  }
  execution.decideStage(waiting.run.id, waiting.stage.stageId, decision);
};
