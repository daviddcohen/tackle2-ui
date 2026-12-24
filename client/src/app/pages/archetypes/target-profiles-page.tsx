import { useState } from "react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useParams } from "react-router";
import {
  Alert,
  AlertActionLink,
  Button,
  ButtonVariant,
  PageSection,
  Toolbar,
  ToolbarContent,
  ToolbarItem,
} from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";
import {
  ActionsColumn,
  Table,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
} from "@patternfly/react-table";

import { TablePersistenceKeyPrefix, isAgenticEnabled } from "@app/Constants";
import { DevPaths } from "@app/Paths";
import { attachedSkillsFor } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import type { TargetProfile } from "@app/api/models";
import { useHasSomeScopes } from "@app/auth";
import { BreadCrumbPathProps } from "@app/components/BreadCrumbPath";
import { ConfirmDialog } from "@app/components/ConfirmDialog";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { FilterToolbar, FilterType } from "@app/components/FilterToolbar";
import { NoDataEmptyState } from "@app/components/NoDataEmptyState";
import { PageHeader } from "@app/components/PageHeader";
import { SimplePagination } from "@app/components/SimplePagination";
import { ConditionalTableBody } from "@app/components/TableControls";
import { EntityDetailUnavailable } from "@app/components/entity-detail/entity-detail";
import { LabelsFromItems } from "@app/components/labels/labels-from-items/labels-from-items";
import { rowActionsToggle } from "@app/components/row-actions-toggle";
import { useLocalTableControls } from "@app/hooks/table-controls";
import { AttachedSkillLabels } from "@app/pages/agentic/components/attached-skill-labels";
import {
  ManageSkillsModal,
  useCanManageSkills,
} from "@app/pages/agentic/components/manage-skills-modal";
import { rowActionsFocusProps } from "@app/pages/agentic/components/menu-return-focus";
import { archetypePath } from "@app/pages/archetypes/paths";
import { useFetchSkills } from "@app/queries/agentic";
import { useFetchArchetypeById } from "@app/queries/archetypes";
import { isNotFoundError } from "@app/queries/retry";
import { archetypesWriteScopes } from "@app/scopes";

import { AssignAnalysisProfileModal } from "./components/assign-analysis-profile-modal";
import { AssignMigrationPlanModal } from "./components/assign-migration-plan-modal";
import { AssignedMigrationPlan } from "./components/assigned-migration-plan";
import { ManageGeneratorsModal } from "./components/manage-generators-modal";
import {
  CreateTargetProfileModal,
  EditTargetProfileModal,
} from "./components/target-profile-form";
import { useArchetypeMutations } from "./hooks/useArchetypeMutations";
import { useTargetProfilePlans } from "./hooks/useTargetProfilePlans";
import {
  CREATE_BUTTON_ID,
  EMPTY_STATE_CREATE_BUTTON_ID,
  TargetProfileRowAction,
  targetProfileRowActions,
} from "./target-profiles/target-profile-row-actions";

/** The profile that a `#target-profile-{id}` link names. */
const useSelectedProfile = (profiles: TargetProfile[]) => {
  const { hash } = useLocation();
  return profiles.find((profile) => hash === `#target-profile-${profile.id}`);
};

const PAGE_SIZE = 10;

const TargetProfilesPage: React.FC = () => {
  const { t } = useTranslation();
  const { archetypeId } = useParams<"archetypeId">();
  const canWriteProfiles = useHasSomeScopes(archetypesWriteScopes);

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [rowModal, setRowModal] = useState<{
    action: TargetProfileRowAction;
    profile: TargetProfile;
  } | null>(null);
  const opener = React.useRef<Element | null>(null);
  // A layout effect runs before the dialog takes the focus.
  React.useLayoutEffect(() => {
    if (rowModal != null) opener.current = document.activeElement;
  }, [rowModal]);
  // A row that goes after its dialog closed (deleted, or renamed out of the
  // filter) takes the focus with it, so the Create button gets it.
  React.useEffect(() => {
    if (rowModal != null || opener.current?.isConnected !== false) return;
    opener.current = null;
    if (document.activeElement === document.body) {
      document.getElementById(CREATE_BUTTON_ID)?.focus();
    }
  });
  const openRowModal = (
    action: TargetProfileRowAction,
    profile: TargetProfile
  ) => setRowModal({ action, profile });
  const closeRowModal = () => setRowModal(null);
  const profileFor = (action: TargetProfileRowAction) =>
    rowModal?.action === action ? rowModal.profile : null;
  const profileToEdit = profileFor("edit");
  const profileForGenerators = profileFor("generators");
  const profileForAnalysis = profileFor("analysisProfile");
  const profileForPlan = profileFor("migrationPlan");
  const profileForSkills = profileFor("skills");
  const profileToDelete = profileFor("delete");

  const {
    archetype: lastArchetype,
    isFetching: isArchetypeLoading,
    fetchError,
  } = useFetchArchetypeById(archetypeId);
  const isNotFound = isNotFoundError(fetchError);
  const numericArchetypeId = Number(archetypeId);

  const plans = useTargetProfilePlans();
  const isPlansError = plans.isError;
  const hasSkills = isAgenticEnabled && capabilities.hubScopeSkills;
  const {
    skills,
    isLoading: isSkillsLoading,
    fetchError: skillsError,
    refetch: refetchSkills,
  } = useFetchSkills({ enabled: hasSkills });
  // A failed refetch keeps the skills already read.
  const isSkillsError = hasSkills && skillsError != null && skills.length === 0;
  const canManageSkills = useCanManageSkills();

  const isFormOpen =
    isCreateModalOpen || (rowModal != null && rowModal.action !== "delete");
  // A 404 means the archetype was deleted, but an open form keeps what was
  // typed.
  const archetype = isNotFound && !isFormOpen ? undefined : lastArchetype;

  const breadcrumbs: BreadCrumbPathProps["breadcrumbs"] = [
    { title: t("sidebar.archetypes"), path: DevPaths.archetypes },
    {
      title: archetype?.name ?? t("terms.archetype"),
      path: Number.isInteger(numericArchetypeId)
        ? archetypePath(numericArchetypeId)
        : undefined,
    },
    { title: t("terms.targetProfiles") },
  ];
  const profiles = React.useMemo(
    () => archetype?.profiles ?? [],
    [archetype?.profiles]
  );
  const selectedProfile = useSelectedProfile(profiles);

  const tableControls = useLocalTableControls({
    persistTo: "urlParams",
    persistenceKeyPrefix: TablePersistenceKeyPrefix.archetypeTargetProfiles,
    tableName: "archetype-target-profiles-table",
    idProperty: "id",
    items: profiles,
    columnNames: { name: t("terms.name") },
    isFilterEnabled: true,
    isPaginationEnabled: true,
    filterCategories: [
      {
        categoryKey: "name",
        title: t("terms.name"),
        type: FilterType.search,
        placeholderText:
          t("actions.filterBy", {
            what: t("terms.name").toLowerCase(),
          }) + "...",
        getItemValue: (profile) => profile.name,
      },
    ],
    initialItemsPerPage: PAGE_SIZE,
    isLoading: isArchetypeLoading,
  });
  const {
    currentPageItems,
    filterState: { filterValues, setFilterValues },
    paginationState: { itemsPerPage, setPageNumber },
    propHelpers: {
      toolbarProps,
      filterToolbarProps,
      paginationToolbarItemProps,
      paginationProps,
    },
  } = tableControls;

  // A link to a profile shows its page and focuses its row, once. A filter that
  // hides the row is cleared.
  const selectedId = selectedProfile?.id;
  const isSelectedShown = currentPageItems.some(
    (profile) => profile.id === selectedId
  );
  const pagedTo = React.useRef<number>();
  React.useEffect(() => {
    if (selectedId == null || pagedTo.current === selectedId) return;
    pagedTo.current = selectedId;
    if (isSelectedShown) return;
    const index = profiles.findIndex((profile) => profile.id === selectedId);
    if (Object.values(filterValues).some((values) => values?.length)) {
      setFilterValues({});
    }
    setPageNumber(Math.floor(index / itemsPerPage) + 1);
  }, [
    selectedId,
    isSelectedShown,
    profiles,
    filterValues,
    setFilterValues,
    itemsPerPage,
    setPageNumber,
  ]);
  const focusedOn = React.useRef<number>();
  React.useEffect(() => {
    if (selectedId == null || !isSelectedShown) return;
    if (focusedOn.current === selectedId) return;
    focusedOn.current = selectedId;
    const row = document.getElementById(`target-profile-${selectedId}`);
    row?.scrollIntoView?.({ block: "center" });
    row?.focus({ preventScroll: true });
  }, [selectedId, isSelectedShown]);
  const { deleteTargetProfile } = useArchetypeMutations();

  if (!archetype && fetchError != null) {
    return (
      <EntityDetailUnavailable
        breadcrumbs={breadcrumbs}
        isNotFound={isNotFound}
        notFoundTitle={t("message.archetypeNotFoundTitle")}
        notFoundBody={t("message.archetypeNotFoundBody")}
        backLabel={t("actions.backToArchetypes")}
        backPath={DevPaths.archetypes}
      />
    );
  }

  const planOfDeleted =
    plans.canShow && profileToDelete
      ? plans.getAssignedPlan(profileToDelete.id)
      : undefined;
  const leaf = t("terms.targetProfiles");
  const title = archetype
    ? t("titles.archetypeTargetProfiles", { archetypeName: archetype.name })
    : leaf;
  const hasRowActions = canWriteProfiles || canManageSkills;
  const createButton = (id: string) =>
    canWriteProfiles ? (
      <Button
        type="button"
        id={id}
        variant={ButtonVariant.primary}
        isDisabled={!archetype}
        onClick={() => setIsCreateModalOpen(true)}
      >
        {t("dialog.title.createTargetProfile")}
      </Button>
    ) : null;
  return (
    <>
      <PageSection hasBodyWrapper={false}>
        <PageHeader title={title} breadcrumbs={breadcrumbs} />
      </PageSection>

      <PageSection>
        {(isPlansError || isSkillsError) && (
          <Alert
            component="h2"
            variant="warning"
            isInline
            className={spacing.mbMd}
            title={t("agentic.archetype.agenticDataUnavailableTitle")}
            actionLinks={
              <AlertActionLink
                onClick={() => {
                  if (isPlansError) void plans.refetch();
                  if (isSkillsError) void refetchSkills();
                }}
              >
                {t("agentic.fetchError.tryAgain")}
              </AlertActionLink>
            }
          />
        )}
        <Toolbar
          {...toolbarProps}
          numberOfFiltersText={(count) =>
            t("agentic.common.filtersApplied", { count })
          }
        >
          <ToolbarContent>
            <FilterToolbar {...filterToolbarProps} breakpoint="lg" />
            {canWriteProfiles && (
              <ToolbarItem>{createButton(CREATE_BUTTON_ID)}</ToolbarItem>
            )}
            <ToolbarItem {...paginationToolbarItemProps}>
              <SimplePagination
                idPrefix="archetype-target-profiles-table"
                isTop
                paginationAriaLabel={t("agentic.common.paginationTop", {
                  name: t("terms.targetProfiles"),
                })}
                paginationProps={paginationProps}
              />
            </ToolbarItem>
          </ToolbarContent>
        </Toolbar>

        <Table aria-label={leaf}>
          <Thead>
            <Tr>
              {/* Every column wraps, so long names do not push the row
                  actions out of view. */}
              <Th modifier="wrap">{t("terms.name")}</Th>
              <Th modifier="wrap">{t("terms.generators")}</Th>
              <Th modifier="wrap">{t("terms.analysisProfile")}</Th>
              {plans.canShow && (
                <Th modifier="wrap">{t("agentic.entity.migrationPlan")}</Th>
              )}
              {hasSkills && (
                <Th modifier="wrap">{t("agentic.archetype.skills")}</Th>
              )}
              {hasRowActions && (
                <Th screenReaderText={t("actions.rowActions")} />
              )}
            </Tr>
          </Thead>
          <ConditionalTableBody
            isLoading={isArchetypeLoading || plans.isLoading || isSkillsLoading}
            isError={!!fetchError && !archetype}
            isNoData={currentPageItems.length === 0}
            noDataEmptyState={
              profiles.length > 0 ? (
                <NoDataEmptyState
                  title={t("message.noResultsFoundTitle")}
                  description={t("message.noResultsFoundBody")}
                />
              ) : (
                <NoDataEmptyState
                  title={t("message.targetProfilesEmptyTitle")}
                  actions={createButton(EMPTY_STATE_CREATE_BUTTON_ID)}
                />
              )
            }
            numRenderedColumns={
              3 +
              [plans.canShow, hasSkills, hasRowActions].filter(Boolean).length
            }
          >
            <Tbody>
              {currentPageItems.map((profile) => (
                <Tr
                  key={profile.id}
                  id={`target-profile-${profile.id}`}
                  tabIndex={-1}
                  isRowSelected={selectedProfile?.id === profile.id}
                  aria-selected={
                    selectedProfile?.id === profile.id || undefined
                  }
                >
                  <Td dataLabel={t("terms.name")}>{profile.name}</Td>
                  <Td dataLabel={t("terms.generators")}>
                    <LabelsFromItems items={profile.generators} />
                  </Td>
                  <Td dataLabel={t("terms.analysisProfile")}>
                    {profile.analysisProfile?.name ?? (
                      <EmptyTextMessage message={t("terms.notAssigned")} />
                    )}
                  </Td>
                  {plans.canShow && (
                    <Td dataLabel={t("agentic.entity.migrationPlan")}>
                      <AssignedMigrationPlan
                        plan={plans.getAssignedPlan(profile.id)}
                        isError={isPlansError}
                      />
                    </Td>
                  )}
                  {hasSkills && (
                    <Td dataLabel={t("agentic.archetype.skills")}>
                      <AttachedSkillLabels
                        attached={attachedSkillsFor(
                          skills,
                          "targetProfile",
                          profile.id
                        )}
                        aria-label={t("agentic.skill.skillsOf", {
                          name: profile.name,
                        })}
                        isError={isSkillsError}
                      />
                    </Td>
                  )}
                  {hasRowActions && (
                    <Td isActionCell>
                      <ActionsColumn
                        {...rowActionsFocusProps}
                        actionsToggle={rowActionsToggle(
                          t("actions.rowActionsFor", { name: profile.name })
                        )}
                        items={targetProfileRowActions({
                          t,
                          profile,
                          canWriteProfiles,
                          canAssignPlans: canWriteProfiles && plans.canShow,
                          canManageSkills,
                          hasPlan: plans.getAssignedPlan(profile.id) != null,
                          isPlansError,
                          open: openRowModal,
                        })}
                      />
                    </Td>
                  )}
                </Tr>
              ))}
            </Tbody>
          </ConditionalTableBody>
        </Table>
        <SimplePagination
          idPrefix="archetype-target-profiles-table"
          isTop={false}
          paginationAriaLabel={t("agentic.common.paginationBottom", {
            name: t("terms.targetProfiles"),
          })}
          paginationProps={paginationProps}
        />
      </PageSection>

      {archetype && (
        <>
          {isCreateModalOpen && (
            <CreateTargetProfileModal
              archetype={archetype}
              onClose={() => setIsCreateModalOpen(false)}
            />
          )}
          {profileToEdit && (
            <EditTargetProfileModal
              key={profileToEdit.id}
              archetype={archetype}
              profile={profileToEdit}
              onClose={closeRowModal}
            />
          )}
          {profileForGenerators && (
            <ManageGeneratorsModal
              key={profileForGenerators.id}
              archetype={archetype}
              profile={profileForGenerators}
              onClose={closeRowModal}
            />
          )}
          {profileForAnalysis && (
            <AssignAnalysisProfileModal
              key={profileForAnalysis.id}
              archetype={archetype}
              profile={profileForAnalysis}
              onClose={closeRowModal}
            />
          )}
          {profileForPlan && (
            <AssignMigrationPlanModal
              key={profileForPlan.id}
              archetype={archetype}
              profile={profileForPlan}
              assignedPlan={plans.getAssignedPlan(profileForPlan.id)}
              plans={plans.migrationPlans}
              isPlansError={isPlansError}
              onClose={closeRowModal}
            />
          )}
          <ManageSkillsModal
            target={
              profileForSkills && {
                scope: "targetProfile",
                id: profileForSkills.id,
                name: profileForSkills.name,
                archetype: { id: archetype.id, name: archetype.name },
              }
            }
            onClose={closeRowModal}
          />
          <ConfirmDialog
            isOpen={!!profileToDelete}
            title={t("dialog.title.deleteTargetProfile")}
            titleIconVariant="warning"
            message={
              profileToDelete &&
              (planOfDeleted
                ? t("agentic.archetype.deleteBodyWithPlan", {
                    profile: profileToDelete.name,
                    plan: planOfDeleted.name,
                  })
                : t("dialog.message.deleteTargetProfile", {
                    profile: profileToDelete.name,
                  }))
            }
            confirmBtnLabel={t("actions.delete")}
            confirmBtnVariant={ButtonVariant.danger}
            cancelBtnLabel={t("actions.cancel")}
            onCancel={closeRowModal}
            onClose={closeRowModal}
            onConfirm={() => {
              if (!archetype || !profileToDelete) return;
              deleteTargetProfile(archetype, profileToDelete);
              closeRowModal();
            }}
          />
        </>
      )}
    </>
  );
};

export default TargetProfilesPage;
