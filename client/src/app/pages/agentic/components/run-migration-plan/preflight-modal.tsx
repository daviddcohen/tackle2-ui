import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Content,
  Modal,
  ModalBody,
  Stack,
  StackItem,
} from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";

import {
  ApplicationMigrationMap,
  EntityRef,
  PreflightFixedPlan,
  StartApplicationMigrationsRequest,
} from "@app/agentic";
import { Ref } from "@app/api/models";
import { AppPlaceholder } from "@app/components/AppPlaceholder";
import {
  useFetchApplicationMigrations,
  useFetchMigrationPlans,
} from "@app/queries/agentic";

import { useTargetBranchCheck } from "../target-branch";

import {
  NoneReadyAlert,
  PlanBlockersAlert,
  PreflightUnavailableAlert,
} from "./preflight-alerts";
import { PreflightFooter } from "./preflight-footer";
import { PREFLIGHT_TITLE_ID, PreflightHeader } from "./preflight-header";
import { PreflightReadinessTable } from "./preflight-readiness-table";
import { PreflightRunOptions } from "./preflight-run-options";
import { RunSkillsPreview, canReviewRunSkills } from "./run-skills-preview";
import { PlanChoice } from "./start-groups";
import { usePreflightForm } from "./use-preflight-form";
import { RunExclusions, usePreflightState } from "./use-preflight-state";

interface MigrationPreflightModalProps {
  applications: Ref[];
  /** Views the caller already holds; fetched for `applications` otherwise. */
  migrations?: ApplicationMigrationMap;
  /** Prefills the plan choice, for example to run a failed run again. */
  initialValues?: Partial<PlanChoice>;
  /** The failed run's plan: picking it for all shows no override caution. */
  rerunPlan?: EntityRef;
  /** Skills each plan run excludes when the dialog opens (a rerun's). */
  initialExcludedSkills?: RunExclusions;
  /**
   * Opened from a migration plan: every application runs it. The plan
   * choice and the plan column are hidden, and the user picks which ready
   * applications run (they start selected).
   */
  plan?: PreflightFixedPlan;
  isStarting?: boolean;
  onClose: () => void;
  onStartReady: (request: StartApplicationMigrationsRequest) => void;
}

/**
 * "Run migration plan": the readiness of each selected application first,
 * then how to run the ready ones, and what each run's stages get. Mount it
 * only while open: every opening starts from a fresh form and a fresh
 * target branch.
 */
export const MigrationPreflightModal: React.FC<
  MigrationPreflightModalProps
> = ({
  applications,
  migrations: providedMigrations,
  initialValues,
  rerunPlan,
  initialExcludedSkills,
  plan: fixedPlan,
  isStarting = false,
  onClose,
  onStartReady,
}) => {
  const { t } = useTranslation();
  const migrationsQuery = useFetchApplicationMigrations(
    providedMigrations ? [] : applications.map((application) => application.id)
  );
  const plansQuery = useFetchMigrationPlans();
  const plans = plansQuery.migrationPlans;
  const { form, choice, targetBranch } = usePreflightForm(
    initialValues,
    fixedPlan
  );
  const state = usePreflightState({
    applications,
    migrations: providedMigrations ?? migrationsQuery.migrations,
    plans,
    plansStatus: {
      isLoading: plansQuery.isLoading,
      isError: plansQuery.fetchError != null,
      refetch: () => void plansQuery.refetch(),
    },
    choice,
    fixedPlan,
    rerunPlan,
    initialExcludedSkills,
  });
  const branchCheck = useTargetBranchCheck(targetBranch, state.runApplications);
  const total = applications.length;
  const isLoading = migrationsQuery.isLoading;
  const isLoaded = !isLoading && migrationsQuery.fetchError == null;
  const isNoneReady = isLoaded && state.readyCount === 0;
  const canStart = isLoaded && total > 0 && !isNoneReady;

  return (
    <Modal
      isOpen
      onClose={onClose}
      variant="large"
      aria-labelledby={PREFLIGHT_TITLE_ID}
    >
      <PreflightHeader applications={applications} fixedPlan={fixedPlan} />
      <ModalBody>
        {migrationsQuery.fetchError != null ? (
          <PreflightUnavailableAlert />
        ) : isLoading ? (
          <AppPlaceholder />
        ) : total === 0 ? (
          // The pages that open the dialog always pass applications.
          <Content component="p">
            {t("agentic.execution.noApplications")}
          </Content>
        ) : (
          <Stack hasGutter>
            {isNoneReady && (
              <StackItem>
                <NoneReadyAlert isFixedPlan={state.isFixedPlan} />
              </StackItem>
            )}
            <StackItem>
              <PreflightReadinessTable
                state={state}
                choice={choice}
                plans={plans}
                fixedPlan={fixedPlan}
                total={total}
              />
            </StackItem>
            {!isNoneReady && (
              <StackItem className={spacing.mtMd}>
                <PreflightRunOptions
                  form={form}
                  choice={choice}
                  plans={plans}
                  state={state}
                  rerunPlanId={rerunPlan?.id}
                  targetBranchCheck={branchCheck}
                  onSubmit={(values) => onStartReady(state.toRequest(values))}
                />
              </StackItem>
            )}
            {state.planBlockers.length > 0 && (
              <StackItem>
                <PlanBlockersAlert blockers={state.planBlockers} />
              </StackItem>
            )}
            {/* After the options, so hiding it moves nothing above the
                pointer. Nothing to preview when nothing can start. */}
            {canReviewRunSkills() && !isNoneReady && state.runIds.size > 0 && (
              <StackItem>
                <RunSkillsPreview
                  groups={state.startGroups}
                  skills={state.skills.groups}
                  excludedSkills={state.skills.runExclusions}
                  excludedCount={state.skills.excludedCount}
                  onIncludeChange={state.skills.setIncluded}
                  isPlanMissing={state.isPlanMissing}
                  isTargetProfileMissing={state.awaitingProfileCount > 0}
                  isRerun={rerunPlan != null}
                  hasRerunExclusions={state.skills.hasRerunExclusions}
                  isExpanded={state.skills.isExpanded}
                  onExpandedChange={state.skills.setExpanded}
                />
              </StackItem>
            )}
          </Stack>
        )}
      </ModalBody>
      <PreflightFooter
        mode={canStart ? "run" : isLoading ? "loading" : "close"}
        startCount={state.startCount}
        canRun={
          form.formState.isValid &&
          branchCheck.error == null &&
          !branchCheck.isPending &&
          state.isRunnable
        }
        isStarting={isStarting}
        onClose={onClose}
      />
    </Modal>
  );
};
