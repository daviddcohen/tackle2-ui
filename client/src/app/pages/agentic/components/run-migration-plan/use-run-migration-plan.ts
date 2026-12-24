import * as React from "react";
import { yupResolver } from "@hookform/resolvers/yup";
import { uniqBy } from "lodash-es";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { object, string } from "yup";

import {
  EntityId,
  EntityRef,
  MigrationPlan,
  NotStartedApplication,
  StartPlanRunsRun,
  isTerminalRunPhase,
  targetBranchBlocker,
  toRunModel,
} from "@app/agentic";
import { newStartId } from "@app/agentic/adapters";
import { capabilities } from "@app/agentic/capabilities";
import { Application } from "@app/api/models";

import { defaultRunBranch, isBranchTooLong } from "./run-branch";
import { BULK_TOGGLE_ID } from "./run-dialog-elements";
import {
  RowPlanContext,
  RunAgainRun,
  areTargetProfilesUnread,
  defaultPlan,
  planBlockerText,
  withEarlierRun,
  withOwnPlan,
  withPlan,
  withoutItsPlan,
} from "./run-row-plans";
import { runRowPresentation, runRowReason } from "./run-row-status";
import {
  RunPreselect,
  RunRow,
  isPreselected,
  runRowDisplay,
  runRowSortRank,
  toRunRows,
} from "./run-rows";
import { runTargetProfileFields } from "./run-target-profile";
import { useRunCandidates } from "./use-run-candidates";
import { useRunSelection } from "./use-run-selection";
import { useRunSkills } from "./use-run-skills";
import { useRunTable } from "./use-run-table";
import { NotStartedResult, OnStartRuns } from "./use-start-migrations";

/**
 * The model the earlier runs of each plan named: undefined when they named
 * none, null where they differ.
 */
const earlierModels = (rerun?: ReadonlyMap<number, RunAgainRun>) => {
  const byPlan = new Map<EntityId, EntityId | null | undefined>();
  rerun?.forEach(({ plan: { id }, modelId }) =>
    byPlan.set(
      id,
      !byPlan.has(id) || byPlan.get(id) === modelId ? modelId : null
    )
  );
  return byPlan;
};

/** Whether Git takes `branch` as a branch name, its length aside. */
const isValidBranchName = (branch: string) =>
  targetBranchBlocker({}, branch)?.kind !== "branchInvalid";

/**
 * The state of the Run migration plan wizard, and the start it ends with: one
 * run per application, all labelled with one start id.
 *
 * Opened with applications, each has its own plan, and those with a plan run.
 * From a plan's page and on run again the plans are given, and the ticked rows
 * run.
 */
export const useRunMigrationPlan = ({
  candidates,
  plan: pagePlan,
  rerun,
  preselect,
  isStarting,
  onStart,
}: {
  candidates: ReturnType<typeof useRunCandidates>;
  /** The plan of the page the dialog opened from. */
  plan?: EntityRef;
  /** Run again: what each application's earlier run ran, by application id. */
  rerun?: ReadonlyMap<number, RunAgainRun>;
  preselect: RunPreselect;
  isStarting: boolean;
  onStart: OnStartRuns;
}) => {
  const { t } = useTranslation();
  const { plans, migrationOf } = candidates;
  const isReady = !candidates.isError && !candidates.isLoading;
  const hasOwnPlans = pagePlan == null && rerun == null;

  const schema = React.useMemo(
    () =>
      object({
        targetBranch: string()
          .trim()
          .required(t("agentic.execution.targetBranchRequired"))
          .test(
            "valid",
            t("agentic.execution.targetBranchInvalid"),
            (value) => !value || isValidBranchName(value)
          )
          .test(
            "length",
            t("agentic.execution.targetBranchTooLong"),
            (value) => !value || !isBranchTooLong(value)
          ),
      }),
    [t]
  );
  // The default branch carries the time of this opening, so a run never reuses
  // a branch that was pushed.
  const [openedAt] = React.useState(() => new Date());
  const form = useForm<{ targetBranch: string }>({
    defaultValues: { targetBranch: defaultRunBranch(pagePlan?.name, openedAt) },
    mode: "onChange",
    resolver: yupResolver(schema),
  });
  const branch = useWatch({
    control: form.control,
    name: "targetBranch",
  }).trim();
  // An invalid branch is the field's error; its rows wait for a valid one.
  const isBranchValid =
    branch !== "" && isValidBranchName(branch) && !isBranchTooLong(branch);
  // What runs at first is chosen once, after the reads have settled. Where that
  // ticks rows, they show only then, so that it never replaces the user's ticks.
  const [isChosen, setChosen] = React.useState(preselect === "none");
  const isShown = isReady && (isChosen || hasOwnPlans);

  // The plans filled in on open are kept apart from the user's, because the
  // table keeps the order it opened in.
  const [defaultPlans, setDefaultPlans] = React.useState<
    ReadonlyMap<number, EntityRef>
  >(new Map());
  const [chosenPlans, setChosenPlans] = React.useState<
    ReadonlyMap<number, EntityRef>
  >(new Map());
  // The target profiles chosen for the runs of each plan, the latest choice
  // first: a run uses the first that its application has (null: none).
  const [chosenProfiles, setChosenProfiles] = React.useState<
    ReadonlyMap<EntityId, readonly (number | null)[]>
  >(new Map());

  const [chosenModels, setChosenModels] = React.useState(() =>
    earlierModels(rerun)
  );
  // Run again, or a retry: these stay while they can be used.
  const [fixedModels, setFixedModels] = React.useState(chosenModels);

  // One start id for this dialog's starts, a retry included.
  const [startId] = React.useState(() => newStartId());
  // Set on the click itself: the form validates asynchronously, so a second
  // click before the start begins would submit again.
  const isSubmitting = React.useRef(false);
  // From Run to its answer, the rows as Run was pressed on them: the runs it
  // creates block their rows before the dialog closes.
  const [heldRows, setHeldRows] = React.useState<RunRow[]>();
  // Once a run started, the choices stay and only what did not start is listed.
  const [isLocked, setLocked] = React.useState(false);
  // The applications that did not start, each with what it was refused on,
  // until a later start tries them again. One that was deleted keeps its
  // record, for its row to say so.
  const [refusals, setRefusals] = React.useState<
    ReadonlyMap<
      number,
      NotStartedApplication & {
        application?: Application;
        plan?: EntityRef;
        modelId?: EntityId;
      }
    >
  >(new Map());

  const applications = uniqBy(
    [
      ...candidates.applications,
      ...[...refusals.values()].flatMap(({ application }) => application ?? []),
    ],
    "id"
  ).filter(({ id }) => !isLocked || (id != null && refusals.has(id)));
  // A run takes its branch until it ends. One of this start does after that
  // too: a retry must not start its application again.
  const activeRuns = candidates.runs.filter(
    ({ status, startLabel }) =>
      !isTerminalRunPhase(status) || startLabel === startId
  );
  const planContext: RowPlanContext = {
    plans,
    migrationOf,
    preferredTargetProfiles: (applicationId, planId) => [
      ...(chosenProfiles.get(planId) ?? []),
      candidates.latestTargetProfileOf(applicationId),
    ],
    t,
  };
  const plan = plans.find(({ id }) => id === pagePlan?.id);
  /** The model of the plan's runs; undefined when they name none. */
  const modelChoiceOf = ({ id, runModels }: MigrationPlan) => {
    if (runModels == null) return undefined;
    const chosenId = chosenModels.get(id);
    const value = toRunModel(runModels, chosenId);
    return {
      options: runModels,
      value,
      isFixed:
        value != null && chosenId != null && fixedModels.get(id) === chosenId,
    };
  };
  const isModelUnchosen = (plan: MigrationPlan) => {
    const choice = modelChoiceOf(plan);
    return choice != null && choice.value == null;
  };
  /** The row with its plan: where each has its own, `ownPlan`. */
  const toRow = (row: RunRow, ownPlan?: EntityRef): RunRow => {
    const earlier = rerun?.get(row.id);
    const planned = hasOwnPlans
      ? withOwnPlan(row, ownPlan, planContext)
      : earlier != null
        ? withEarlierRun(row, earlier, planContext)
        : plan != null
          ? withPlan(row, plan, planContext)
          : withoutItsPlan(row, pagePlan, planContext);
    const refusal = refusals.get(row.id);
    if (refusal?.isApplicationGone) {
      const { reason } = refusal;
      return {
        ...planned,
        status: "blocked",
        isPlanBlocked: false,
        reason,
        notStartedReason: reason,
      };
    }
    // Not of a row its repository or branch blocks since, nor of another plan
    // or model chosen since.
    return refusal != null &&
      row.status !== "blocked" &&
      refusal.plan?.id === planned.plan?.id &&
      (planned.plan == null ||
        refusal.modelId === chosenModels.get(planned.plan.id))
      ? { ...planned, notStartedReason: refusal.reason }
      : planned;
  };
  const rowsOn = (runBranch: string) =>
    toRunRows({
      ...candidates,
      applications,
      branch: runBranch,
      activeRuns,
      t,
    });
  const rows =
    heldRows ??
    rowsOn(isBranchValid ? branch : "").map((row) =>
      toRow(row, chosenPlans.get(row.id) ?? defaultPlans.get(row.id))
    );
  // The order the table opens in: by the plans filled in, or refused by the
  // last start, and whatever the branch, so a row never moves under the user's
  // hand when a plan is chosen for it or the branch being typed blocks it.
  const sortRanks = new Map(
    rowsOn("").map((row) => [
      row.id,
      runRowSortRank(
        toRow(row, refusals.get(row.id)?.plan ?? defaultPlans.get(row.id))
      ),
    ])
  );

  // The default branch names the plan while the start is for one plan.
  const planNames = [
    ...new Set(
      rows.flatMap(({ plan, isPlanBlocked }) =>
        plan != null && isPlanBlocked !== true ? plan.name : []
      )
    ),
  ];
  const branchPlanName =
    pagePlan?.name ?? (planNames.length === 1 ? planNames[0] : undefined);
  const isBranchEdited = form.formState.dirtyFields.targetBranch === true;
  const { resetField } = form;
  React.useEffect(() => {
    // The field takes a new default only once it shows.
    if (!isShown || isLocked || isBranchEdited) return;
    resetField("targetBranch", {
      defaultValue: defaultRunBranch(branchPlanName, openedAt),
    });
  }, [branchPlanName, isBranchEdited, isLocked, isShown, openedAt, resetField]);

  const rerunPlanNames = [
    ...new Map(
      [...(rerun?.values() ?? [])].map(({ plan: { id, name } }) => [id, name])
    ).values(),
  ];
  const showsMigrationPlan = hasOwnPlans || rerunPlanNames.length > 1;
  // While plans use target profiles, the archetypes behind them stay a filter.
  const showsArchetypes = !capabilities.targetProfilePlans;
  const hasPlanFilter = pagePlan != null && capabilities.targetProfilePlans;
  const choosesPlans = hasOwnPlans && !isLocked;
  // The plan of one application is chosen in its row: no ticks.
  const showsCheckboxes = !hasOwnPlans || (choosesPlans && rows.length > 1);
  const { tableControls, isFiltered, showFromTop } = useRunTable({
    rows,
    showsCheckboxes,
    isPlanPerRow: pagePlan == null,
    sortRankOf: ({ id }) => sortRanks.get(id) ?? 0,
    showsArchetypes,
    showsMigrationPlan,
    hasPlanFilter,
    opensOnPlanRows: hasPlanFilter && preselect === "linked",
  });
  const selection = useRunSelection({
    rows,
    filteredRows: tableControls.filteredItems ?? [],
    pageRows: tableControls.currentPageItems,
    isFiltered,
    picksPlans: hasOwnPlans,
  });
  const { tickedRows, actedOnRows } = selection;

  if (isReady && candidates.isSettled && !isChosen) {
    setChosen(true);
    const preselected = rows.filter((row) => isPreselected(row, preselect));
    if (hasOwnPlans) {
      setDefaultPlans(
        new Map(
          preselected.flatMap((row) => {
            const own = defaultPlan(row, planContext);
            return own != null ? [[row.id, own] as const] : [];
          })
        )
      );
    } else {
      selection.tickOnly(preselected.map(({ id }) => id));
    }
  }

  const runningRows = hasOwnPlans
    ? rows.filter((row) => row.status !== "blocked" && row.plan != null)
    : tickedRows.filter((row) => row.plan != null);
  const skills = useRunSkills({
    runningRows,
    plans,
    rerun,
    isLocked,
    isStarting,
  });

  const runModelIds = new Map(
    skills.sections.map(({ plan }) => [plan.id, modelChoiceOf(plan)?.value?.id])
  );

  const choosePlan = (chosenFor: readonly RunRow[], planId: EntityId) => {
    const chosen = plans.find(({ id }) => id === planId);
    if (chosen == null) return;
    setChosenPlans(
      (current) =>
        new Map([
          ...current,
          ...chosenFor.map(({ id }) => [id, chosen] as const),
        ])
    );
  };
  /** The ticked rows `planId` is proposed for. */
  const rowsTaking = (planId: EntityId) =>
    actedOnRows.filter(({ possiblePlans = [] }) =>
      possiblePlans.some(({ id }) => id === planId)
    );

  const showNotStarted = (result: NotStartedResult) => {
    setRefusals((current) => {
      const next = new Map(current);
      runningRows.forEach(({ id }) => next.delete(id));
      result.notStarted.forEach((refusal) => {
        const { applicationId, isApplicationGone } = refusal;
        const plan = runningRows.find(({ id }) => id === applicationId)?.plan;
        next.set(applicationId, {
          ...refusal,
          application: isApplicationGone
            ? applications.find(({ id }) => id === applicationId)
            : undefined,
          plan,
          modelId: plan && runModelIds.get(plan.id),
        });
      });
      return next;
    });
    setHeldRows(undefined);
    showFromTop();
    // Some started, or may have: the Hub gave no answer.
    if (result.startId != null) {
      setLocked(true);
      setFixedModels((current) => new Map([...current, ...runModelIds]));
      if (!hasOwnPlans) {
        selection.tickOnly(
          result.notStarted.map(({ applicationId }) => applicationId)
        );
      }
    }
  };

  return {
    form,
    /** The rows can show: read, and ticked where the dialog ticks them. */
    isShown,
    targetBranch: branch,
    plans,
    /** Each application has its own plan; one without a plan does not run. */
    hasOwnPlans,
    pagePlan,
    /** Why the plan of the page cannot run. */
    blockerText:
      plan != null
        ? planBlockerText(plan, t)
        : pagePlan != null && isReady
          ? t("agentic.runWizard.planUnavailable", { plan: pagePlan.name })
          : undefined,
    /** Target profiles could not be read; run again says it in its rows. */
    areTargetProfilesUnread:
      rerun == null &&
      rows.some(({ id }) => areTargetProfilesUnread(migrationOf(id))),
    /** Run again: the plans the earlier runs ran, each once. */
    rerunPlanNames,
    isRerun: rerun != null,
    isLocked,
    startId,
    rows,
    runningRows,
    /** Where each has its own plan: the applications that do not run, and why. */
    notRunningRows: hasOwnPlans
      ? rows
          .filter((row) => !runningRows.includes(row))
          .map((row) => {
            const status = runRowDisplay(row);
            return {
              id: row.id,
              name: row.name,
              reason:
                status === "ready"
                  ? t("agentic.runWizard.noPlanChosen")
                  : // Its own reason names the run and what a new one does.
                    ((status !== "inProgress"
                      ? runRowReason(row, t)
                      : undefined) ??
                    t(runRowPresentation(status, pagePlan == null).labelKey)),
            };
          })
      : [],
    tableControls,
    choosesPlans,
    showsCheckboxes,
    showsArchetypes,
    showsMigrationPlan,
    selection,
    choosePlan: (row: RunRow, planId: EntityId) => choosePlan([row], planId),
    /** How many of the ticked rows `planId` is proposed for. */
    countTaking: (planId: EntityId) => rowsTaking(planId).length,
    /**
     * Chooses a plan for the ticked rows it is proposed for, or for all of
     * them. Those still without a plan, or hidden by the filters, stay ticked
     * for the next choice.
     */
    choosePlanForTicked: (planId: EntityId, isForAll: boolean) => {
      const chosenFor = isForAll ? actedOnRows : rowsTaking(planId);
      choosePlan(chosenFor, planId);
      const stillTicked = tickedRows.filter(
        (row) =>
          !actedOnRows.includes(row) ||
          (row.plan == null && !chosenFor.includes(row))
      );
      selection.tickOnly(stillTicked.map(({ id }) => id));
      // With nothing ticked the menu is off: focus moves to the selector.
      if (!stillTicked.some((row) => actedOnRows.includes(row))) {
        document.getElementById(BULK_TOGGLE_ID)?.focus();
      }
    },
    /** For every run of the plan that has a choice; null: none. */
    chooseTargetProfile: (planId: EntityId, targetProfileId: number | null) =>
      setChosenProfiles((current) =>
        new Map(current).set(
          planId,
          targetProfileId == null
            ? [null]
            : [targetProfileId, ...(current.get(planId) ?? [])]
        )
      ),
    modelChoiceOf,
    isModelUnchosen,
    /** A plan's runs still wait for their model. */
    isModelMissing: skills.sections.some(({ plan }) => isModelUnchosen(plan)),
    chooseModel: (planId: EntityId, modelId: EntityId) =>
      setChosenModels((current) => new Map(current).set(planId, modelId)),
    skills,
    /** No row runs, and the user can still make one: why Next waits. */
    isNoneRunning:
      runningRows.length === 0 &&
      selection.canTick &&
      (choosesPlans || !hasOwnPlans),
    /** After a partial start, there is something to retry. */
    canStartAny:
      plan?.runBlocker == null &&
      rows.some((row) => row.status !== "blocked" && row.plan != null),
    /** Whether Next and Run can go on, the form's own rules aside. */
    isRunnable: runningRows.length > 0 && plan?.runBlocker == null,

    /**
     * Starts the runs. When some or all did not start, the dialog stays open:
     * their rows say why, first in the table, and `onNotStarted` follows.
     */
    start: (onNotStarted: () => void) => {
      if (isSubmitting.current) return;
      isSubmitting.current = true;
      void form.handleSubmit(
        () => {
          const runs = runningRows.flatMap((row): StartPlanRunsRun[] => {
            if (row.plan == null) return [];
            const planId = row.plan.id;
            const section = skills.sections.find(
              ({ plan }) => plan.id === planId
            );
            const excluded = section?.exclusionsToSend ?? [];
            const model = section && modelChoiceOf(section.plan)?.value;
            return [
              {
                applicationId: row.id,
                planId,
                targetBranch: row.branch,
                ...(model != null
                  ? { model: { id: model.id, name: model.name } }
                  : {}),
                ...(row.targetProfile != null
                  ? runTargetProfileFields(row.targetProfile)
                  : {}),
                ...(excluded.length > 0
                  ? { excludedSkills: excluded.map((id) => ({ id })) }
                  : {}),
              },
            ];
          });
          setHeldRows(rows);
          // Keep a model that was filled in as the choice. If it can no longer
          // be used, the user is asked, instead of getting another one.
          setChosenModels((current) => new Map([...current, ...runModelIds]));
          onStart(
            { startId, runs },
            (result) => {
              isSubmitting.current = false;
              showNotStarted(result);
              onNotStarted();
            },
            plans
          );
        },
        () => {
          isSubmitting.current = false;
        }
      )();
    },
    hasNotStarted: refusals.size > 0,
    /**
     * How many applications are still not started. One the Hub gave no answer
     * for stops counting once the plan runs list, read again, holds its run.
     */
    notStartedCount: [...refusals.values()].filter(
      ({ applicationId, isOutcomeUnknown }) =>
        !isOutcomeUnknown ||
        !activeRuns.some(
          (run) =>
            run.application.id === applicationId && run.startLabel === startId
        )
    ).length,
  };
};

export type RunMigrationPlanState = ReturnType<typeof useRunMigrationPlan>;
