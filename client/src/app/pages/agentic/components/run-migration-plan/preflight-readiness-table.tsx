import * as React from "react";
import { useTranslation } from "react-i18next";
import { HelperText, HelperTextItem } from "@patternfly/react-core";
import {
  Caption,
  Table,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
} from "@patternfly/react-table";

import {
  ApplicationMigrationView,
  MigrationPlan,
  PreflightFixedPlan,
  isPreflightReady,
  preflightStatus,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import {
  MigrationStatus,
  preflightDisplayStatus,
} from "@app/pages/agentic/components/agentic-status";

import { PlanChoice, PreflightRow, TargetProfileChoice } from "./start-groups";
import { TargetProfileSelect } from "./target-profile-select";
import { PreflightState, hasTargetProfileChoice } from "./use-preflight-state";

interface PreflightReadinessTableProps {
  state: PreflightState;
  choice: PlanChoice;
  plans: MigrationPlan[];
  fixedPlan?: PreflightFixedPlan;
  total: number;
}

/**
 * Why an application cannot start, as the server says it. Plain text, like
 * every name in the dialog: a link would close it and lose its choices.
 */
const PreflightReason: React.FC<{ reason?: string }> = ({ reason }) =>
  reason ? (
    <HelperText>
      <HelperTextItem>{reason}</HelperTextItem>
    </HelperText>
  ) : null;

/**
 * The selected applications of the Run migration plan dialog: each one's
 * target profile and plan for the plan choice, and its readiness. From a
 * migration plan, the ready rows can be selected.
 */
export const PreflightReadinessTable: React.FC<
  PreflightReadinessTableProps
> = ({ state, choice, plans, fixedPlan, total }) => {
  const { t } = useTranslation();
  const { rows, readyCount, isFixedPlan, isSelectable, runIds, isPlanMissing } =
    state;
  const runCount = runIds.size;
  const isSingle = choice.planSelection === "single";
  const selectedPlan = plans.find((plan) => plan.id === choice.planId);

  // Without target profile plans no row knows its target profiles. From a
  // plan with one target profile, the description names it, so the column
  // appears only when some application has a choice. From a plan with
  // several (the description names none) it shows the profile each row
  // runs on: picked for it, or a select where a pick is needed.
  const showsTargetProfile =
    capabilities.targetProfilePlans &&
    (fixedPlan == null ||
      fixedPlan.targetProfile == null ||
      state.hasTargetProfileChoices);
  const none = <EmptyTextMessage message={t("terms.none")} />;
  const notSelected = (
    <EmptyTextMessage message={t("agentic.execution.notSelected")} />
  );
  // The paths a row could run on for the plan choice: with one plan for
  // all, its profiles that use that plan; with each target profile's plan,
  // its profiles that have one. Undefined when the view reports no paths.
  const runnablePaths = (migration: ApplicationMigrationView) =>
    migration.migrationPaths?.filter(({ plan }) =>
      isSingle ? plan?.id === choice.planId : plan != null
    );

  const targetProfileCell = (
    { application, migration }: PreflightRow,
    rowChoice: TargetProfileChoice | undefined
  ): React.ReactNode => {
    if (isPlanMissing) return notSelected;
    if (rowChoice == null) {
      // A row that does not start: the profile it would run on when only
      // one of its profiles fits the plan choice; with several, a run would
      // ask for a pick, so none is selected yet.
      const using = runnablePaths(migration);
      if (using != null && using.length > 1) return notSelected;
      return (
        (using?.length === 1
          ? using[0].targetProfile.name
          : migration.targetProfile?.name) ?? none
      );
    }
    if (rowChoice.kind === "server") {
      return rowChoice.path?.targetProfile.name ?? none;
    }
    if (hasTargetProfileChoice(rowChoice)) {
      return (
        <TargetProfileSelect
          id={String(application.id)}
          label={t("agentic.runSkills.targetProfileFor", {
            application: application.name,
          })}
          isCompact
          isRequired
          candidates={rowChoice.candidates}
          selectedId={
            rowChoice.kind === "picked"
              ? rowChoice.path?.targetProfile.id
              : undefined
          }
          showsPlans={!isSingle}
          onSelect={(targetProfileId) =>
            state.pickTargetProfile(application.id, targetProfileId)
          }
        />
      );
    }
    if (rowChoice.kind === "picked" && rowChoice.path != null) {
      return rowChoice.path.targetProfile.name;
    }
    // One plan for all, and none of this application's target profiles
    // uses it: the run gets none, so no target profile skills.
    return isSingle ? (
      <>
        {none}
        <HelperText>
          <HelperTextItem>
            {t("agentic.runSkills.noPlanProfile")}
          </HelperTextItem>
        </HelperText>
      </>
    ) : (
      none
    );
  };

  const planCell = (
    migration: ApplicationMigrationView,
    rowChoice: TargetProfileChoice | undefined
  ): React.ReactNode => {
    if (isSingle) {
      // An override without a pick is not the recommended plan.
      return selectedPlan?.name ?? notSelected;
    }
    if (
      rowChoice?.kind === "required" ||
      (rowChoice == null && (runnablePaths(migration)?.length ?? 0) > 1)
    ) {
      return notSelected;
    }
    // The plan of the picked target profile, else the server's.
    const plan =
      rowChoice?.kind === "picked" ? rowChoice.path?.plan : migration.plan;
    return plan?.name ?? <EmptyTextMessage message={t("terms.notAssigned")} />;
  };

  // One application without a selection: its row says whether it is
  // ready, so the caption speaks only when Run waits for a pick.
  const isOne = !isSelectable && total === 1;
  const caption =
    isFixedPlan && readyCount === 0
      ? ""
      : [
          isSelectable
            ? t("agentic.execution.selectedCaption", {
                selected: runCount,
                count: readyCount,
              })
            : isOne
              ? null
              : t("agentic.execution.readyCaption", {
                  ready: state.startableCount,
                  count: total,
                }),
          !isSelectable &&
          !isOne &&
          state.startableCount > 0 &&
          state.startableCount < total
            ? t("agentic.execution.readyOnly")
            : null,
          // Why Run is disabled, where the rows are: one place for every
          // row that needs a pick, however long the table.
          state.awaitingProfileCount > 0
            ? t("agentic.runSkills.needsProfileCaption", {
                count: state.awaitingProfileCount,
              })
            : null,
        ]
          .filter((sentence): sentence is string => sentence != null)
          .join(" ");

  return (
    <Table
      aria-label={
        fixedPlan != null
          ? t("agentic.plan.applicationsOfPlan", { plan: fixedPlan.name })
          : t("agentic.execution.preflightTable")
      }
      variant="compact"
    >
      {caption !== "" && <Caption>{caption}</Caption>}
      <Thead>
        <Tr>
          {isSelectable && (
            <Th
              aria-label={t("actions.selectAll")}
              select={{
                onSelect: (_event, isSelecting) =>
                  state.pickAllRows(isSelecting),
                isSelected: runCount === readyCount,
                isIndeterminate: runCount > 0 && runCount < readyCount,
              }}
            />
          )}
          <Th>{t("terms.application")}</Th>
          {showsTargetProfile && <Th>{t("terms.targetProfile")}</Th>}
          {!isFixedPlan && (
            <Th modifier="wrap">{t("agentic.execution.planColumn")}</Th>
          )}
          <Th>{t("agentic.execution.readiness")}</Th>
        </Tr>
      </Thead>
      <Tbody>
        {rows.map((row, rowIndex) => {
          const { application, migration } = row;
          const rowChoice = state.rowChoice(row);
          const blocker = state.rowBlocker(row);
          return (
            <Tr key={application.id}>
              {isSelectable && (
                <Td
                  select={{
                    rowIndex,
                    onSelect: (_event, isSelecting) =>
                      state.pickRow(application.id, isSelecting),
                    isSelected: runIds.has(application.id),
                    isDisabled: !isPreflightReady(migration),
                  }}
                />
              )}
              <Td
                dataLabel={t("terms.application")}
                modifier="nowrap"
                // A row header names the row's checkbox for table navigation.
                {...(isFixedPlan && { component: "th", scope: "row" })}
              >
                {application.name}
              </Td>
              {showsTargetProfile && (
                <Td dataLabel={t("terms.targetProfile")}>
                  {targetProfileCell(row, rowChoice)}
                </Td>
              )}
              {!isFixedPlan && (
                <Td dataLabel={t("agentic.execution.planColumn")}>
                  {planCell(migration, rowChoice)}
                </Td>
              )}
              <Td dataLabel={t("agentic.execution.readiness")}>
                <div>
                  <MigrationStatus
                    status={
                      preflightDisplayStatus[
                        blocker != null ? "blocked" : preflightStatus(migration)
                      ]
                    }
                  />
                  <PreflightReason
                    reason={
                      blocker != null
                        ? t("agentic.execution.preflightReason.noModel", {
                            agent: blocker.agent.name,
                          })
                        : migration.preflightReason
                    }
                  />
                </div>
              </Td>
            </Tr>
          );
        })}
      </Tbody>
    </Table>
  );
};
