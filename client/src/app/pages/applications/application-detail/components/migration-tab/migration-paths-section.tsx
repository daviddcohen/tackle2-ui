import * as React from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@patternfly/react-core";

import { TablePersistenceKeyPrefix } from "@app/Constants";
import { DevPaths } from "@app/Paths";
import { ApplicationMigrationPath, compareMigrationPaths } from "@app/agentic";
import { Ref } from "@app/api/models";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import {
  DetailSection,
  SectionEmpty,
} from "@app/pages/agentic/components/detail-section";
import { TargetProfilesTable } from "@app/pages/agentic/plans/components/target-profiles";
import { targetProfilesPath } from "@app/pages/archetypes/paths";
import { universalComparator } from "@app/utils/utils";

/**
 * The application's target profiles and the plan of each. While none has a
 * plan, a link leads to the page where the user can assign one.
 */
export const MigrationPathsSection: React.FC<{
  /** Absent when the Hub did not report them. */
  paths?: ApplicationMigrationPath[];
  archetypes: Ref[];
}> = ({ paths, archetypes }) => {
  const { t } = useTranslation();
  const [firstArchetype] = [...archetypes].sort((a, b) =>
    universalComparator(a.name, b.name)
  );
  const sortedPaths =
    paths != null ? [...paths].sort(compareMigrationPaths) : [];
  const isRunnable = paths?.some(({ plan }) => plan != null) ?? true;
  const action = isRunnable
    ? undefined
    : paths != null && paths.length > 0
      ? {
          to: targetProfilesPath(sortedPaths[0].archetype.id),
          label: t("agentic.archetype.assignPlan"),
        }
      : firstArchetype != null
        ? {
            to: targetProfilesPath(firstArchetype.id),
            label: t("dialog.title.createTargetProfile"),
          }
        : {
            to: DevPaths.archetypes,
            label: t("agentic.execution.goToArchetypes"),
          };
  const actionLink = useLinkComponent(action?.to);
  const actionButton =
    action != null ? (
      <Button variant="link" isInline component={actionLink}>
        {action.label}
      </Button>
    ) : undefined;

  return (
    <DetailSection title={t("terms.targetProfiles")}>
      {paths == null ? (
        <EmptyTextMessage message={t("agentic.common.unavailable")} />
      ) : paths.length === 0 ? (
        <SectionEmpty action={actionButton}>
          {t("message.targetProfilesEmptyTitle")}
        </SectionEmpty>
      ) : (
        <TargetProfilesTable
          migrationPaths={sortedPaths}
          withPlan
          isCompact
          persistenceKeyPrefix={
            TablePersistenceKeyPrefix.applicationTargetProfiles
          }
          idPrefix="application-target-profiles-table"
        />
      )}
      {sortedPaths.length > 0 && actionButton != null && (
        <span>{actionButton}</span>
      )}
    </DetailSection>
  );
};
