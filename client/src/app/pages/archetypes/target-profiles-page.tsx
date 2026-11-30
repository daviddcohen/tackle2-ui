import { useState } from "react";
import * as React from "react";
import { isAxiosError } from "axios";
import { useTranslation } from "react-i18next";
import { useLocation, useParams } from "react-router-dom";
import {
  Button,
  ButtonVariant,
  Content,
  PageSection,
  Toolbar,
  ToolbarContent,
  ToolbarItem,
} from "@patternfly/react-core";
import {
  ActionsColumn,
  Table,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
} from "@patternfly/react-table";

import { DevPaths } from "@app/Paths";
import type { TargetProfile } from "@app/api/models";
import { useHasSomeScopes } from "@app/auth";
import { ConfirmDialog } from "@app/components/ConfirmDialog";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { NoDataEmptyState } from "@app/components/NoDataEmptyState";
import { PageHeader } from "@app/components/PageHeader";
import { ConditionalTableBody } from "@app/components/TableControls";
import { EntityDetailUnavailable } from "@app/components/entity-detail/entity-detail";
import { LabelsFromItems } from "@app/components/labels/labels-from-items/labels-from-items";
import { useFetchArchetypeById } from "@app/queries/archetypes";
import { archetypesWriteScopes } from "@app/scopes";

import { AssignAnalysisProfileModal } from "./components/assign-analysis-profile-modal";
import { ManageGeneratorsModal } from "./components/manage-generators-modal";
import {
  CreateTargetProfileModal,
  EditTargetProfileModal,
} from "./components/target-profile-form";
import { useArchetypeMutations } from "./hooks/useArchetypeMutations";
import {
  CREATE_BUTTON_ID,
  EMPTY_STATE_CREATE_BUTTON_ID,
  TargetProfileRowAction,
  rowActionsCellId,
  rowKebabSelector,
  targetProfileRowActions,
} from "./target-profiles/target-profile-row-actions";
import { useAgenticTargetProfiles } from "./target-profiles/use-agentic-target-profiles";
import { useRowModal } from "./target-profiles/use-row-modal";
import { useTargetProfilesBreadcrumbs } from "./target-profiles/use-target-profiles-breadcrumbs";

/** The row a `#target-profile-{id}` link selects, scrolled to and focused. */
const useSelectedProfile = (profiles: TargetProfile[]) => {
  const { hash } = useLocation();
  const selected = profiles.find(
    (profile) => hash === `#target-profile-${profile.id}`
  );
  const selectedId = selected?.id;
  React.useEffect(() => {
    if (selectedId == null) return;
    const row = document.getElementById(`target-profile-${selectedId}`);
    row?.scrollIntoView({ block: "center" });
    row?.focus({ preventScroll: true });
  }, [selectedId]);
  return selected;
};

/**
 * An archetype's target profiles: where its applications are going, each
 * with its generators and analysis profile, edited from the row's actions.
 */
const TargetProfilesPage: React.FC = () => {
  const { t } = useTranslation();
  const { archetypeId } = useParams<"archetypeId">();
  const canWriteProfiles = useHasSomeScopes(archetypesWriteScopes);

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const rowModal = useRowModal<TargetProfileRowAction, TargetProfile>(
    rowKebabSelector,
    CREATE_BUTTON_ID
  );
  const profileToEdit = rowModal.itemFor("edit");
  const profileForGenerators = rowModal.itemFor("generators");
  const profileForAnalysis = rowModal.itemFor("analysisProfile");
  const profileToDelete = rowModal.itemFor("delete");

  // Polling stops by itself once the archetype cannot be read at all.
  const {
    archetype,
    isFetching: isArchetypeLoading,
    fetchError,
  } = useFetchArchetypeById(archetypeId);
  const isNotFound =
    isAxiosError(fetchError) && fetchError.response?.status === 404;

  const { breadcrumbs, linkTo } = useTargetProfilesBreadcrumbs(archetype);
  const profiles = archetype?.profiles ?? [];
  const selectedProfile = useSelectedProfile(profiles);
  const { deleteTargetProfile } = useArchetypeMutations();
  const numericArchetypeId = Number(archetypeId);
  const agentic = useAgenticTargetProfiles({
    archetype,
    archetypeId: Number.isInteger(numericArchetypeId)
      ? numericArchetypeId
      : undefined,
    linkTo,
  });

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

  const leaf = t("terms.targetProfiles");
  const hasRowActions = canWriteProfiles || !!agentic?.hasRowActions;
  // In the toolbar, and also in the empty state when there are no rows.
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
        <PageHeader
          title={leaf}
          description={
            <Content component="p">
              {agentic?.description ?? t("message.targetProfilesDescription")}
            </Content>
          }
          breadcrumbs={breadcrumbs}
        />
      </PageSection>

      <PageSection>
        {agentic?.alert}
        {canWriteProfiles && (
          <Toolbar>
            <ToolbarContent>
              <ToolbarItem>{createButton(CREATE_BUTTON_ID)}</ToolbarItem>
            </ToolbarContent>
          </Toolbar>
        )}

        <Table aria-label={leaf}>
          <Thead>
            <Tr>
              <Th>{t("terms.name")}</Th>
              <Th>{t("terms.generators")}</Th>
              <Th>{t("terms.analysisProfile")}</Th>
              {agentic?.headerCells}
              {hasRowActions && (
                <Th screenReaderText={t("actions.rowActions")} />
              )}
            </Tr>
          </Thead>
          <ConditionalTableBody
            isLoading={isArchetypeLoading || !!agentic?.isLoading}
            isError={!!fetchError && !archetype}
            isNoData={profiles.length === 0}
            noDataEmptyState={
              <NoDataEmptyState
                title={t("message.targetProfilesEmptyTitle")}
                description={
                  canWriteProfiles
                    ? (agentic?.emptyCreateDescription ??
                      t("message.targetProfilesEmptyCreate"))
                    : t("message.targetProfilesEmptyReadOnly")
                }
                actions={createButton(EMPTY_STATE_CREATE_BUTTON_ID)}
              />
            }
            numRenderedColumns={
              3 + (agentic?.columnCount ?? 0) + (hasRowActions ? 1 : 0)
            }
          >
            <Tbody>
              {profiles.map((profile) => (
                <Tr
                  key={profile.id}
                  id={`target-profile-${profile.id}`}
                  tabIndex={-1}
                  isRowSelected={selectedProfile?.id === profile.id}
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
                  {agentic?.rowCells(profile)}
                  {hasRowActions && (
                    <Td isActionCell id={rowActionsCellId(profile.id)}>
                      <ActionsColumn
                        items={targetProfileRowActions({
                          t,
                          profile,
                          canWriteProfiles,
                          open: rowModal.open,
                          extraActions: agentic?.rowActions(profile),
                          deleteBlocker: agentic?.deleteBlocker,
                        })}
                      />
                    </Td>
                  )}
                </Tr>
              ))}
            </Tbody>
          </ConditionalTableBody>
        </Table>
      </PageSection>

      {archetype && (
        <>
          {isCreateModalOpen && (
            <CreateTargetProfileModal
              archetype={archetype}
              description={agentic?.formDescription}
              onClose={() => setIsCreateModalOpen(false)}
            />
          )}
          {profileToEdit && (
            <EditTargetProfileModal
              key={profileToEdit.id}
              archetype={archetype}
              profile={profileToEdit}
              onClose={rowModal.close}
            />
          )}
          {profileForGenerators && (
            <ManageGeneratorsModal
              key={profileForGenerators.id}
              archetype={archetype}
              profile={profileForGenerators}
              linkTo={linkTo}
              onClose={rowModal.close}
            />
          )}
          {profileForAnalysis && (
            <AssignAnalysisProfileModal
              key={profileForAnalysis.id}
              archetype={archetype}
              profile={profileForAnalysis}
              linkTo={linkTo}
              onClose={rowModal.close}
            />
          )}
          {agentic?.modals}
          <ConfirmDialog
            isOpen={!!profileToDelete}
            title={t("dialog.title.deleteTargetProfile")}
            message={
              profileToDelete &&
              (agentic?.deleteMessage(profileToDelete) ??
                t("dialog.message.deleteTargetProfile", {
                  profile: profileToDelete.name,
                }))
            }
            confirmBtnLabel={t("actions.delete")}
            confirmBtnVariant={ButtonVariant.danger}
            cancelBtnLabel={t("actions.cancel")}
            onCancel={rowModal.close}
            onClose={rowModal.close}
            onConfirm={() => {
              if (!archetype || !profileToDelete) return;
              deleteTargetProfile(archetype, profileToDelete);
              rowModal.closeAfterDelete();
            }}
          />
        </>
      )}
    </>
  );
};

export default TargetProfilesPage;
