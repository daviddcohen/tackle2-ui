import * as React from "react";
import { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { EntityId, EntityRef, MigrationPlan } from "@app/agentic";

import {
  MigrationPlanOption,
  MigrationPlanSelect,
} from "./migration-plan-select";
import { BULK_TOGGLE_ID } from "./run-dialog-elements";
import { planBlockerText } from "./run-row-plans";
import { RunRow, countProposed } from "./run-rows";
import { RunMigrationPlanState } from "./use-run-migration-plan";

/** Plans as options: one that cannot run is off, and says why. */
const planOptions = (plans: readonly MigrationPlan[], t: TFunction) => {
  const toOption = (
    { id, name }: EntityRef,
    description?: string
  ): MigrationPlanOption => {
    const plan = plans.find((candidate) => candidate.id === id);
    const blocker = plan != null ? planBlockerText(plan, t) : undefined;
    return {
      id,
      name,
      description: blocker ?? description,
      isDisabled: blocker != null,
    };
  };
  return {
    toOption,
    /** Every plan, the possible ones first. */
    allOptions: (possible: readonly EntityRef[] = []) =>
      [
        ...possible,
        ...plans.filter((plan) => !possible.some(({ id }) => id === plan.id)),
      ].map((plan) => toOption(plan)),
  };
};

/** The first step's migration plan, for one application. */
export const ApplicationPlanSelect: React.FC<{
  row: RunRow;
  state: RunMigrationPlanState;
}> = ({ row, state }) => {
  const { t } = useTranslation();
  const { toOption, allOptions } = planOptions(state.plans, t);
  const possible = row.possiblePlans ?? [];
  return (
    <MigrationPlanSelect
      id="run-migration-plan-plan"
      label={t("agentic.entity.migrationPlan")}
      placeholder={t("agentic.runWizard.selectPlan")}
      possible={possible.map((plan) => toOption(plan))}
      all={allOptions(possible)}
      selected={row.plan}
      place="form"
      onSelect={(planId) => state.choosePlan(row, planId)}
    />
  );
};

/** The menu of a row's migration plan. */
export const RowPlanSelect: React.FC<{
  row: RunRow;
  state: RunMigrationPlanState;
}> = ({ row, state }) => {
  const { t } = useTranslation();
  const { toOption, allOptions } = planOptions(state.plans, t);
  const possible = row.possiblePlans ?? [];
  const choosePlan = (planId?: EntityId) => {
    state.choosePlan(row, planId);
    // Sorted by migration plan, the row can leave the page, and the focus with
    // it.
    window.requestAnimationFrame(() => {
      if (document.activeElement === document.body) {
        document.getElementById(BULK_TOGGLE_ID)?.focus();
      }
    });
  };
  return (
    <MigrationPlanSelect
      id={`run-migration-plan-plan-${row.id}`}
      label={t("agentic.runWizard.migrationPlanFor", { application: row.name })}
      placeholder={t("agentic.runWizard.assignPlan")}
      possible={possible.map((plan) => toOption(plan))}
      all={allOptions(possible)}
      selected={row.plan}
      place="row"
      onSelect={(planId) => choosePlan(planId)}
      onClear={() => choosePlan()}
    />
  );
};

/**
 * "Assign migration plan" for the ticked rows: each plan goes to those it is
 * possible for, or one plan to all. With one row ticked, that row's own menu.
 */
export const TickedPlanSelect: React.FC<{ state: RunMigrationPlanState }> = ({
  state,
}) => {
  const { t } = useTranslation();
  const {
    plans,
    selection: { actedOnRows },
    choosePlanForTicked,
  } = state;
  const { toOption, allOptions } = planOptions(plans, t);
  const total = actedOnRows.length;
  const onlyRow = total === 1 ? actedOnRows[0] : undefined;
  const label = t("agentic.runWizard.assignMigrationPlan");
  const possible =
    onlyRow != null
      ? (onlyRow.possiblePlans ?? []).map((plan) => toOption(plan))
      : plans.flatMap((plan) => {
          const count = countProposed(actedOnRows, plan.id);
          return count > 0
            ? toOption(
                plan,
                t("agentic.runWizard.planAppliesTo", { count, total })
              )
            : [];
        });
  return (
    <MigrationPlanSelect
      id="run-migration-plan-choose"
      label={label}
      placeholder={label}
      possible={possible}
      all={allOptions(onlyRow?.possiblePlans)}
      place="toolbar"
      isDisabled={total === 0}
      onSelect={(planId, isFromAll) =>
        choosePlanForTicked(planId, onlyRow != null || isFromAll)
      }
    />
  );
};
