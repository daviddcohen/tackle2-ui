import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  DescriptionList,
  DescriptionListDescription,
  DescriptionListGroup,
  DescriptionListTerm,
  ExpandableSection,
  Label,
  LabelGroup,
  Skeleton,
  Stack,
  StackItem,
  Toolbar,
  ToolbarContent,
  ToolbarItem,
} from "@patternfly/react-core";
import display from "@patternfly/react-styles/css/utilities/Display/display";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";
import {
  ExpandableRowContent,
  Table,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
} from "@patternfly/react-table";

import { EntityId } from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { SimplePagination } from "@app/components/SimplePagination";
import { useLocalTableControls } from "@app/hooks/table-controls";
import { expandRowRanges } from "@app/pages/agentic/components/expand-row-ranges";

import { inRunDialog } from "./run-dialog-elements";
import { includedSkills } from "./run-exclusions";
import { RunMigrationPlanState } from "./use-run-migration-plan";

const SHOWN_NAMES = 10;
const ROWS_PER_PAGE = 10;

/**
 * Names as compact labels. A long name is cut, with the whole name in a
 * tooltip; one with a note has more room, so the note shows.
 */
const NameLabels: React.FC<{
  items: readonly {
    id: React.Key;
    name: string;
    note?: string;
  }[];
  "aria-label": string;
}> = ({ items, "aria-label": ariaLabel }) => {
  const { t } = useTranslation();
  if (items.length === 0) {
    return <EmptyTextMessage message={t("terms.none")} />;
  }
  return (
    <LabelGroup
      aria-label={ariaLabel}
      isCompact
      numLabels={SHOWN_NAMES}
      collapsedText={t("terms.moreCount", {
        count: items.length - SHOWN_NAMES,
      })}
      expandedText={t("terms.showLess")}
    >
      {items.map(({ id, name, note }) => (
        <Label
          key={id}
          variant="outline"
          isCompact
          textMaxWidth={
            note == null
              ? "min(40ch, calc(50vw - 3rem))"
              : "min(60ch, calc(100vw - 9rem))"
          }
        >
          {name}
          {note != null && (
            <span className={textStyles.textColorSubtle}> {note}</span>
          )}
        </Label>
      ))}
    </LabelGroup>
  );
};

/** Each plan the start covers; a row opens to its applications and skills. */
const RunPlansTable: React.FC<{
  sections: RunMigrationPlanState["skills"]["sections"];
  modelChoiceOf: RunMigrationPlanState["modelChoiceOf"];
}> = ({ sections, modelChoiceOf }) => {
  const { t } = useTranslation();
  // Open at first: the only plan, and any whose runs name a model.
  const [expandedIds, setExpandedIds] = React.useState<readonly EntityId[]>(
    () =>
      sections
        .filter(
          ({ plan }) => sections.length === 1 || modelChoiceOf(plan) != null
        )
        .map(({ plan }) => plan.id)
  );
  const columns = {
    plan: t("agentic.entity.migrationPlan"),
    applications: t("terms.applications"),
    skills: t("terms.skills"),
  };
  return (
    <Table variant="compact" aria-label={t("agentic.plan.tableLabel")}>
      <Thead>
        <Tr>
          <Th screenReaderText={t("agentic.runWizard.expandPlan")} />
          <Th width={50}>{columns.plan}</Th>
          <Th>{columns.applications}</Th>
          <Th>{columns.skills}</Th>
        </Tr>
      </Thead>
      {sections.map(({ plan, rows, shown, isLoading }, index) => {
        const isExpanded = expandedIds.includes(plan.id);
        const modelChoice = modelChoiceOf(plan);
        const rowIndex = expandRowRanges.runDialogReview + index;
        const planSkills =
          shown != null ? includedSkills(shown, rows.length) : undefined;
        return (
          <Tbody key={plan.id} isExpanded={isExpanded}>
            <Tr isContentExpanded={isExpanded}>
              <Td
                expand={{
                  rowIndex,
                  isExpanded,
                  expandId: "run-migration-plan-review",
                  onToggle: () =>
                    setExpandedIds((ids) =>
                      isExpanded
                        ? ids.filter((id) => id !== plan.id)
                        : [...ids, plan.id]
                    ),
                }}
              />
              <Td dataLabel={columns.plan}>
                {/* PF names the toggle by `simple-node{rowIndex}`. */}
                <span id={`simple-node${rowIndex}`}>{plan.name}</span>
              </Td>
              <Td dataLabel={columns.applications}>{rows.length}</Td>
              <Td dataLabel={columns.skills}>
                {isLoading ? (
                  <Skeleton screenreaderText={t("terms.loading")} />
                ) : (
                  (planSkills?.length ?? (
                    <EmptyTextMessage
                      message={t("agentic.common.unavailable")}
                    />
                  ))
                )}
              </Td>
            </Tr>
            <Tr isExpanded={isExpanded}>
              <Td />
              <Td colSpan={3}>
                <ExpandableRowContent>
                  <DescriptionList isCompact>
                    {modelChoice != null && (
                      <DescriptionListGroup>
                        <DescriptionListTerm>
                          {t("terms.model")}
                        </DescriptionListTerm>
                        <DescriptionListDescription>
                          {modelChoice.value != null
                            ? t("agentic.agent.modelOption", {
                                model: modelChoice.value.name,
                                provider: modelChoice.value.provider.name,
                              })
                            : t("agentic.agent.selectModel")}
                        </DescriptionListDescription>
                      </DescriptionListGroup>
                    )}
                    <DescriptionListGroup>
                      <DescriptionListTerm>
                        {columns.applications}
                      </DescriptionListTerm>
                      <DescriptionListDescription>
                        <NameLabels
                          aria-label={columns.applications}
                          items={rows}
                        />
                      </DescriptionListDescription>
                    </DescriptionListGroup>
                    {planSkills != null && (
                      <DescriptionListGroup>
                        <DescriptionListTerm>
                          {columns.skills}
                        </DescriptionListTerm>
                        <DescriptionListDescription>
                          <NameLabels
                            aria-label={columns.skills}
                            items={planSkills.map(
                              ({ id, name, applicationCount }) => ({
                                id,
                                name,
                                note:
                                  applicationCount < rows.length
                                    ? t(
                                        "agentic.stageSkills.applicationCount",
                                        {
                                          applications: applicationCount,
                                          count: rows.length,
                                        }
                                      )
                                    : undefined,
                              })
                            )}
                          />
                        </DescriptionListDescription>
                      </DescriptionListGroup>
                    )}
                  </DescriptionList>
                </ExpandableRowContent>
              </Td>
            </Tr>
          </Tbody>
        );
      })}
    </Table>
  );
};

/** The applications brought that will not run, and why. */
const NotRunningSection: React.FC<{
  rows: RunMigrationPlanState["notRunningRows"];
}> = ({ rows }) => {
  const { t } = useTranslation();
  const [isExpanded, setExpanded] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  // The section is last in the step, so it would open below the visible part.
  React.useEffect(() => {
    if (isExpanded) ref.current?.scrollIntoView?.({ block: "nearest" });
  }, [isExpanded]);
  const title = t("agentic.runWizard.willNotRun", { count: rows.length });
  const columns = {
    application: t("terms.application"),
    reason: t("terms.reason"),
  };
  const {
    currentPageItems,
    propHelpers: { toolbarProps, paginationToolbarItemProps, paginationProps },
  } = useLocalTableControls({
    tableName: "run-migration-plan-not-running",
    idProperty: "id",
    items: rows,
    columnNames: columns,
    isPaginationEnabled: true,
    initialItemsPerPage: ROWS_PER_PAGE,
  });
  const isPaged = rows.length > ROWS_PER_PAGE;
  const pagination = (isTop: boolean) => (
    <SimplePagination
      idPrefix="run-migration-plan-not-running"
      widgetId="run-migration-plan-not-running-pagination"
      isTop={isTop}
      isCompact
      // Below md PatternFly's top pagination keeps only its count.
      className={isTop ? undefined : display.displayNoneOnMd}
      menuAppendTo={inRunDialog}
      paginationAriaLabel={t(
        isTop
          ? "agentic.common.paginationTop"
          : "agentic.common.paginationBottom",
        { name: title }
      )}
      paginationProps={paginationProps}
    />
  );
  return (
    <div ref={ref}>
      <ExpandableSection
        toggleText={title}
        isExpanded={isExpanded}
        onToggle={(_event, expanded) => setExpanded(expanded)}
      >
        {isExpanded && (
          <>
            {isPaged && (
              <Toolbar {...toolbarProps} hasNoPadding>
                <ToolbarContent>
                  <ToolbarItem {...paginationToolbarItemProps}>
                    {pagination(true)}
                  </ToolbarItem>
                </ToolbarContent>
              </Toolbar>
            )}
            <Table variant="compact" aria-label={title}>
              <Thead>
                <Tr>
                  <Th width={50}>{columns.application}</Th>
                  <Th>{columns.reason}</Th>
                </Tr>
              </Thead>
              <Tbody>
                {currentPageItems.map(({ id, name, reason }) => (
                  <Tr key={id}>
                    <Td dataLabel={columns.application}>{name}</Td>
                    <Td dataLabel={columns.reason}>{reason}</Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
            {isPaged && pagination(false)}
          </>
        )}
      </ExpandableSection>
    </div>
  );
};

/** Step 3 of the Run migration plan wizard, "Review": what Run starts. */
export const RunReviewStep: React.FC<{ state: RunMigrationPlanState }> = ({
  state: { skills, targetBranch, notRunningRows, modelChoiceOf },
}) => {
  const { t } = useTranslation();
  const { onShown } = skills;
  React.useEffect(() => onShown(), [onShown]);
  return (
    <Stack hasGutter>
      <StackItem>
        <DescriptionList isHorizontal isCompact>
          <DescriptionListGroup>
            <DescriptionListTerm>
              {t("agentic.execution.targetBranch")}
            </DescriptionListTerm>
            <DescriptionListDescription>
              {targetBranch}
            </DescriptionListDescription>
          </DescriptionListGroup>
        </DescriptionList>
      </StackItem>
      <StackItem>
        <RunPlansTable
          sections={skills.sections}
          modelChoiceOf={modelChoiceOf}
        />
      </StackItem>
      {notRunningRows.length > 0 && (
        <StackItem>
          <NotRunningSection rows={notRunningRows} />
        </StackItem>
      )}
    </Stack>
  );
};
