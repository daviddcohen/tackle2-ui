import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router";
import {
  DescriptionList,
  DescriptionListDescription,
  DescriptionListGroup,
  DescriptionListTerm,
  Skeleton,
  Toolbar,
  ToolbarContent,
  ToolbarItem,
} from "@patternfly/react-core";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { TablePersistenceKeyPrefix } from "@app/Constants";
import { DevPaths } from "@app/Paths";
import {
  EntityRef,
  SkillLoadPolicy,
  SkillOrigin,
  attachedSkillsFor,
  compareMigrationPaths,
  unlistedMigration,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { Ref } from "@app/api/models";
import { useHasSomeScopes } from "@app/auth";
import { AppPlaceholder } from "@app/components/AppPlaceholder";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { FilterToolbar, FilterType } from "@app/components/FilterToolbar";
import { NoDataEmptyState } from "@app/components/NoDataEmptyState";
import { SimplePagination } from "@app/components/SimplePagination";
import { StateError } from "@app/components/StateError";
import {
  ConditionalTableBody,
  TableHeaderContentWithControls,
  TableRowContentWithControls,
} from "@app/components/TableControls";
import { useLocalTableControls } from "@app/hooks/table-controls";
import { ManageSkillsButton } from "@app/pages/agentic/components/attached-skill-labels";
import {
  DetailSection,
  DetailSections,
} from "@app/pages/agentic/components/detail-section";
import { useCanManageSkills } from "@app/pages/agentic/components/manage-skills-modal";
import { SkillOriginList } from "@app/pages/agentic/components/skill-origin";
import { targetProfileName } from "@app/pages/agentic/plans/components/target-profiles";
import {
  useFetchApplicationMigrations,
  useFetchSkills,
} from "@app/queries/agentic";
import { agenticWorkflowRunsReadScopes } from "@app/scopes";
import { universalComparator } from "@app/utils/utils";

interface SkillsTabProps {
  applicationId: number;
  applicationName: string;
  archetypes: Ref[];
  onManageSkills: () => void;
}

const skillsHeadingId = "application-skills-heading";
const tableId = "application-skills-table";

interface SkillRow {
  id: string;
  skill: EntityRef;
  loadPolicy: SkillLoadPolicy;
  from: SkillOrigin[];
  /** The values of the From filter that match the row. */
  sources: string[];
}

type SkillColumn = "skill" | "from" | "loadPolicy";

const sourceValue = (origin: SkillOrigin) =>
  origin.kind === "archetype"
    ? `archetype-${origin.archetype.id}`
    : origin.kind === "targetProfile"
      ? `targetProfile-${origin.archetype.id}-${origin.targetProfile.id}`
      : "application";

const PAGE_SIZE = 10;

/**
 * The skills attached to the application, to its archetypes and to those of its
 * target profiles that have a plan, with every source of each.
 */
export const SkillsTab: React.FC<SkillsTabProps> = ({
  applicationId,
  applicationName,
  archetypes,
  onManageSkills,
}) => {
  const { t } = useTranslation();
  const canManageSkills = useCanManageSkills();
  const {
    skills,
    isLoading: isLoadingSkills,
    fetchError: skillsError,
  } = useFetchSkills();
  const canReadRuns = useHasSomeScopes(agenticWorkflowRunsReadScopes);
  const hasTargetProfileSkills = capabilities.targetProfilePlans && canReadRuns;
  const {
    migrations,
    isLoading: isLoadingMigrations,
    fetchError: migrationsError,
    hasMigrations,
  } = useFetchApplicationMigrations(
    hasTargetProfileSkills ? [applicationId] : []
  );

  const paths = (migrations[applicationId] ?? unlistedMigration())
    .migrationPaths;
  const isProfilesUnavailable =
    hasTargetProfileSkills &&
    !isLoadingMigrations &&
    ((migrationsError != null && !hasMigrations) || paths == null);

  const rows = React.useMemo<SkillRow[]>(() => {
    const byId = new Map<string, SkillRow>();
    const add = (
      origin: SkillOrigin,
      scope: Parameters<typeof attachedSkillsFor>[1],
      id: number
    ) =>
      attachedSkillsFor(skills, scope, id).forEach(({ skill, loadPolicy }) => {
        const row = byId.get(skill.id) ?? {
          id: skill.id,
          skill,
          loadPolicy: loadPolicy ?? "skill",
          from: [],
          sources: [],
        };
        row.from.push(origin);
        row.sources.push(sourceValue(origin));
        byId.set(skill.id, row);
      });
    [...archetypes]
      .sort((a, b) => universalComparator(a.name, b.name))
      .forEach((archetype) =>
        add({ kind: "archetype", archetype }, "archetype", archetype.id)
      );
    if (hasTargetProfileSkills) {
      // A run can only use a target profile that has a plan.
      [...(paths ?? [])]
        .filter(({ plan }) => plan != null)
        .sort(compareMigrationPaths)
        .forEach(({ archetype, targetProfile }) =>
          add(
            { kind: "targetProfile", archetype, targetProfile },
            "targetProfile",
            targetProfile.id
          )
        );
    }
    add(
      {
        kind: "application",
        application: { id: applicationId, name: applicationName },
      },
      "application",
      applicationId
    );
    return [...byId.values()].sort((a, b) =>
      universalComparator(a.skill.name, b.skill.name)
    );
  }, [
    skills,
    archetypes,
    paths,
    hasTargetProfileSkills,
    applicationId,
    applicationName,
  ]);

  const sourceOptions = React.useMemo(() => {
    const options = new Map<
      string,
      { value: string; label: string; groupLabel: string; order: number }
    >();
    rows.forEach(({ from }) =>
      from.forEach((origin) => {
        const value = sourceValue(origin);
        if (options.has(value)) return;
        options.set(
          value,
          origin.kind === "archetype"
            ? {
                value,
                label: origin.archetype.name,
                groupLabel: t("terms.archetype"),
                order: 0,
              }
            : origin.kind === "targetProfile"
              ? {
                  value,
                  label: targetProfileName(
                    t,
                    origin.targetProfile,
                    origin.archetype
                  ),
                  groupLabel: t("terms.targetProfile"),
                  order: 1,
                }
              : {
                  value,
                  label: applicationName,
                  groupLabel: t("terms.application"),
                  order: 2,
                }
        );
      })
    );
    return [...options.values()]
      .sort(
        (a, b) => a.order - b.order || universalComparator(a.label, b.label)
      )
      .map(({ value, label, groupLabel }) => ({ value, label, groupLabel }));
  }, [rows, applicationName, t]);

  const columnNames: Record<SkillColumn, string> = {
    skill: t("agentic.stageSkills.skill"),
    from: t("agentic.stageSkills.from"),
    loadPolicy: t("agentic.skill.loadPolicy.label"),
  };
  const filterCategories = [
    {
      categoryKey: "skill",
      title: columnNames.skill,
      type: FilterType.search,
      placeholderText: t("agentic.skill.filterByName"),
      getItemValue: (row: SkillRow) => row.skill.name,
    },
    {
      categoryKey: "from",
      title: columnNames.from,
      type: FilterType.multiselect,
      placeholderText: t("agentic.skill.filterBySourceType"),
      selectOptions: sourceOptions,
      matcher: (filter: string, row: SkillRow) => row.sources.includes(filter),
    },
  ];
  const tableControls = useLocalTableControls({
    persistTo: "urlParams",
    persistenceKeyPrefix: TablePersistenceKeyPrefix.applicationSkills,
    tableName: tableId,
    idProperty: "id" as const,
    items: rows,
    columnNames,
    isFilterEnabled: true,
    filterCategories,
    isSortEnabled: true,
    sortableColumns: ["skill"],
    initialSort: { columnKey: "skill", direction: "asc" },
    getSortValues: (row) => ({ skill: row.skill.name }),
    isPaginationEnabled: true,
    initialItemsPerPage: PAGE_SIZE,
  });
  const {
    currentPageItems,
    numRenderedColumns,
    propHelpers: {
      toolbarProps,
      filterToolbarProps,
      paginationToolbarItemProps,
      paginationProps,
      tableProps,
      getThProps,
      getTrProps,
      getTdProps,
    },
  } = tableControls;

  if (isLoadingSkills) return <AppPlaceholder />;
  if (skillsError != null) return <StateError />;

  // Say that the skills of the target profiles are not known, rather than
  // show a table that seems complete.
  const profilesFact =
    hasTargetProfileSkills && (isLoadingMigrations || isProfilesUnavailable) ? (
      <DescriptionList isCompact isHorizontal>
        <DescriptionListGroup>
          <DescriptionListTerm>
            {t("agentic.attachedSkills.targetProfiles")}
          </DescriptionListTerm>
          <DescriptionListDescription>
            {isLoadingMigrations ? (
              <Skeleton width="40%" screenreaderText={t("terms.loading")} />
            ) : (
              <EmptyTextMessage message={t("agentic.common.unavailable")} />
            )}
          </DescriptionListDescription>
        </DescriptionListGroup>
      </DescriptionList>
    ) : undefined;

  return (
    <DetailSections>
      <DetailSection
        headingId={skillsHeadingId}
        title={t("terms.skills")}
        actions={
          canManageSkills ? (
            <ManageSkillsButton
              target={{
                scope: "application",
                id: applicationId,
                name: applicationName,
              }}
              onClick={onManageSkills}
            />
          ) : undefined
        }
      >
        {rows.length === 0 ? (
          <EmptyTextMessage message={t("terms.none")} />
        ) : (
          <div>
            <Toolbar
              {...toolbarProps}
              numberOfFiltersText={(count) =>
                t("agentic.common.filtersApplied", { count })
              }
            >
              <ToolbarContent>
                <FilterToolbar {...filterToolbarProps} breakpoint="lg" />
                <ToolbarItem {...paginationToolbarItemProps}>
                  <SimplePagination
                    idPrefix={tableId}
                    isTop
                    paginationAriaLabel={t("agentic.common.paginationTop", {
                      name: t("terms.skills"),
                    })}
                    paginationProps={paginationProps}
                  />
                </ToolbarItem>
              </ToolbarContent>
            </Toolbar>
            <Table
              {...tableProps}
              id={tableId}
              variant="compact"
              aria-label={t("terms.skills")}
            >
              <Thead>
                <Tr>
                  <TableHeaderContentWithControls {...tableControls}>
                    <Th {...getThProps({ columnKey: "skill" })} width={30} />
                    <Th {...getThProps({ columnKey: "from" })} width={40} />
                    <Th
                      {...getThProps({ columnKey: "loadPolicy" })}
                      modifier="fitContent"
                      info={{
                        popover: t("agentic.skill.loadPolicy.help"),
                        ariaLabel: t("agentic.skill.loadPolicy.helpLabel"),
                        popoverProps: { headerContent: columnNames.loadPolicy },
                      }}
                    />
                  </TableHeaderContentWithControls>
                </Tr>
              </Thead>
              <ConditionalTableBody
                isNoData={currentPageItems.length === 0}
                noDataEmptyState={
                  <NoDataEmptyState
                    title={t("message.noResultsFoundTitle")}
                    description={t("message.noResultsFoundBody")}
                  />
                }
                numRenderedColumns={numRenderedColumns}
              >
                <Tbody>
                  {currentPageItems.map((row, rowIndex) => (
                    <Tr key={row.id} {...getTrProps({ item: row })}>
                      <TableRowContentWithControls
                        {...tableControls}
                        item={row}
                        rowIndex={rowIndex}
                      >
                        <Td {...getTdProps({ columnKey: "skill" })}>
                          <Link
                            to={generatePath(DevPaths.skillDetails, {
                              skillId: row.skill.id,
                            })}
                          >
                            {row.skill.name}
                          </Link>
                        </Td>
                        <Td {...getTdProps({ columnKey: "from" })}>
                          <SkillOriginList origins={row.from} hasLinks />
                        </Td>
                        <Td
                          {...getTdProps({ columnKey: "loadPolicy" })}
                          modifier="nowrap"
                        >
                          {t(`agentic.skill.loadPolicy.${row.loadPolicy}`, {
                            defaultValue: row.loadPolicy,
                          })}
                        </Td>
                      </TableRowContentWithControls>
                    </Tr>
                  ))}
                </Tbody>
              </ConditionalTableBody>
            </Table>
            <SimplePagination
              idPrefix={tableId}
              isTop={false}
              paginationAriaLabel={t("agentic.common.paginationBottom", {
                name: t("terms.skills"),
              })}
              paginationProps={paginationProps}
            />
          </div>
        )}
        {profilesFact}
      </DetailSection>
    </DetailSections>
  );
};
