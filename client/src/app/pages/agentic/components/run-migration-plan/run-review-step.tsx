import * as React from "react";
import { partition } from "lodash-es";
import { useTranslation } from "react-i18next";
import {
  DescriptionList,
  DescriptionListDescription,
  DescriptionListGroup,
  DescriptionListTerm,
  ExpandableSection,
  HelperText,
  HelperTextItem,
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
}> = ({ sections }) => {
  const { t } = useTranslation();
  const [expandedIds, setExpandedIds] = React.useState<readonly EntityId[]>(
    () => (sections.length === 1 ? [sections[0].plan.id] : [])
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
      {sections.map((section, index) => {
        const { plan, rows, resolved, exclusionsToSend, isLoading } = section;
        const isExpanded = expandedIds.includes(plan.id);
        const rowIndex = expandRowRanges.runDialogReview + index;
        const planSkills =
          resolved != null
            ? includedSkills(resolved, rows.length).map(
                ({ id, name, applicationCount }) => ({
                  id,
                  name,
                  note:
                    applicationCount < rows.length
                      ? t("agentic.stageSkills.applicationCount", {
                          applications: applicationCount,
                          count: rows.length,
                        })
                      : undefined,
                })
              )
            : undefined;
        const [excluded, included] = partition(planSkills, ({ id }) =>
          exclusionsToSend.includes(id)
        );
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
                ) : planSkills == null ? (
                  <EmptyTextMessage message={t("agentic.common.unavailable")} />
                ) : excluded.length > 0 ? (
                  t("agentic.runWizard.includedSkills", {
                    included: included.length,
                    total: planSkills.length,
                  })
                ) : (
                  planSkills.length
                )}
              </Td>
            </Tr>
            <Tr isExpanded={isExpanded}>
              <Td />
              <Td colSpan={3}>
                <ExpandableRowContent>
                  <DescriptionList isCompact>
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
                            items={included}
                          />
                        </DescriptionListDescription>
                      </DescriptionListGroup>
                    )}
                    {excluded.length > 0 && (
                      <DescriptionListGroup>
                        <DescriptionListTerm>
                          {t("agentic.plan.reviewExcludedSkills")}
                        </DescriptionListTerm>
                        <DescriptionListDescription>
                          <NameLabels
                            aria-label={t("agentic.plan.reviewExcludedSkills")}
                            items={excluded}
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

/** Applications that Run leaves out, listed once the user opens the line. */
const LeftOutSection: React.FC<{
  title: string;
  children: React.ReactNode;
}> = ({ title, children }) => {
  const [isExpanded, setExpanded] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  // Low in the step, so it would open below the visible part.
  React.useEffect(() => {
    if (isExpanded) ref.current?.scrollIntoView?.({ block: "nearest" });
  }, [isExpanded]);
  return (
    <div ref={ref}>
      <ExpandableSection
        toggleText={title}
        isExpanded={isExpanded}
        onToggle={(_event, expanded) => setExpanded(expanded)}
      >
        {isExpanded && children}
      </ExpandableSection>
    </div>
  );
};

const CannotRunTable: React.FC<{
  title: string;
  rows: RunMigrationPlanState["cannotRunRows"];
}> = ({ title, rows }) => {
  const { t } = useTranslation();
  const columns = {
    application: t("terms.application"),
    reason: t("terms.reason"),
  };
  const {
    currentPageItems,
    propHelpers: { toolbarProps, paginationToolbarItemProps, paginationProps },
  } = useLocalTableControls({
    tableName: "run-migration-plan-cannot-run",
    idProperty: "id",
    items: rows,
    columnNames: columns,
    isPaginationEnabled: true,
    initialItemsPerPage: ROWS_PER_PAGE,
  });
  const isPaged = rows.length > ROWS_PER_PAGE;
  const pagination = (isTop: boolean) => (
    <SimplePagination
      idPrefix="run-migration-plan-cannot-run"
      widgetId="run-migration-plan-cannot-run-pagination"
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
  );
};

/** The applications brought that cannot run, and why. */
export const CannotRunSection: React.FC<{
  rows: RunMigrationPlanState["cannotRunRows"];
}> = ({ rows }) => {
  const { t } = useTranslation();
  const title = t("agentic.runWizard.cannotRun", { count: rows.length });
  return (
    <LeftOutSection title={title}>
      <CannotRunTable title={title} rows={rows} />
    </LeftOutSection>
  );
};

/** The Review step of the Run migration plan wizard: what Run starts. */
export const RunReviewStep: React.FC<{ state: RunMigrationPlanState }> = ({
  state: { skills, targetBranch, runningRows, withoutPlanRows, cannotRunRows },
}) => {
  const { t } = useTranslation();
  const { onShown } = skills;
  React.useEffect(() => onShown(), [onShown]);
  const withoutPlanTitle = t("agentic.runWizard.withoutPlanTitle", {
    count: withoutPlanRows.length,
  });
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
              {runningRows.some(({ sharesRepository }) => sharesRepository) && (
                <HelperText>
                  <HelperTextItem>
                    {t("agentic.runWizard.sharedRepositoryBranches")}
                  </HelperTextItem>
                </HelperText>
              )}
            </DescriptionListDescription>
          </DescriptionListGroup>
        </DescriptionList>
      </StackItem>
      <StackItem>
        <RunPlansTable sections={skills.sections} />
      </StackItem>
      {withoutPlanRows.length > 0 && (
        <StackItem>
          <LeftOutSection title={withoutPlanTitle}>
            <NameLabels aria-label={withoutPlanTitle} items={withoutPlanRows} />
          </LeftOutSection>
        </StackItem>
      )}
      {cannotRunRows.length > 0 && (
        <StackItem>
          <CannotRunSection rows={cannotRunRows} />
        </StackItem>
      )}
    </Stack>
  );
};
