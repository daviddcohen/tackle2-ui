import * as React from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import { ApplicationMigrationView } from "@app/agentic";
import { Ref } from "@app/api/models";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import {
  DetailSection,
  SectionEmpty,
} from "@app/pages/agentic/components/detail-section";
import { targetProfilesPath } from "@app/pages/archetypes/paths";

import { LinkTo } from "./types";

/**
 * No migration plan resolves for the application. Plans come from the
 * archetype's target profiles, so the body names the missing link of that
 * chain (no archetype, no target profile, no plan on its target profile or
 * on any of them) and the action goes where it is fixed.
 */
export const NoMigrationPlan: React.FC<{
  migration: ApplicationMigrationView;
  archetype?: Ref;
  linkTo: LinkTo;
}> = ({ migration, archetype, linkTo }) => {
  const { t } = useTranslation();
  const link = useLinkComponent(
    linkTo(
      archetype != null ? targetProfilesPath(archetype.id) : DevPaths.archetypes
    )
  );
  // The archetype's target profiles; without the paths, the server's own.
  const profiles =
    migration.migrationPaths != null
      ? migration.migrationPaths
          .filter((path) => path.archetype.id === archetype?.id)
          .map((path) => path.targetProfile)
      : migration.targetProfile != null
        ? [migration.targetProfile]
        : [];
  const body =
    archetype == null
      ? t("agentic.execution.noArchetypeBody")
      : profiles.length === 0
        ? t("agentic.execution.noTargetProfileBody", {
            archetype: archetype.name,
          })
        : profiles.length === 1
          ? t("agentic.execution.noPlanForProfileBody", {
              profile: profiles[0].name,
              archetype: archetype.name,
            })
          : t("agentic.execution.noPlanForProfilesBody", {
              archetype: archetype.name,
            });
  return (
    <DetailSection title={t("agentic.execution.noMigrationPathTitle")}>
      <SectionEmpty
        action={
          <Button variant="link" isInline component={link}>
            {archetype != null
              ? t("agentic.execution.viewTargetProfiles")
              : t("agentic.execution.goToArchetypes")}
          </Button>
        }
      >
        {body}
      </SectionEmpty>
    </DetailSection>
  );
};
