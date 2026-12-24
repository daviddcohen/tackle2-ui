import * as React from "react";
import { useTranslation } from "react-i18next";

import {
  ApplicationMigrationView,
  getMigrationDisplayStatus,
} from "@app/agentic";
import { Ref } from "@app/api/models";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { MigrationStatus } from "@app/pages/agentic/components/agentic-status";
import {
  DetailFacts,
  DetailFactsProps,
  LinkLabels,
} from "@app/pages/agentic/components/detail-section";
import { archetypePath } from "@app/pages/archetypes/paths";
import { universalComparator } from "@app/utils/utils";

type Fact = DetailFactsProps["facts"][number];

export const MigrationFacts: React.FC<{
  migration: ApplicationMigrationView;
  archetypes: Ref[];
  hasRun: boolean;
}> = ({ migration, archetypes, hasRun }) => {
  const { t } = useTranslation();
  const sortedArchetypes = [...archetypes].sort((a, b) =>
    universalComparator(a.name, b.name)
  );

  const status = getMigrationDisplayStatus(migration);
  const statusFact: Fact = [
    t("terms.status"),
    migration.preflight == null ? (
      <EmptyTextMessage
        key="status"
        message={t("agentic.common.unavailable")}
      />
    ) : (
      // Screen readers announce the status when polling changes it.
      <span key="status" aria-live="polite" aria-atomic="true">
        <MigrationStatus
          status={status}
          reason={
            status === "preflightBlocked" || status === "reviewRequired"
              ? migration.preflightReason
              : undefined
          }
        />
      </span>
    ),
  ];
  const archetypeFact: Fact = [
    t("terms.archetypes"),
    sortedArchetypes.length === 0 ? (
      <EmptyTextMessage key="archetypes" message={t("terms.none")} />
    ) : (
      <LinkLabels
        key="archetypes"
        aria-label={t("terms.archetypes")}
        items={sortedArchetypes.map((archetype) => ({
          id: archetype.id,
          name: archetype.name,
          to: archetypePath(archetype.id),
        }))}
      />
    ),
  ];

  return (
    <DetailFacts facts={[...(hasRun ? [] : [statusFact]), archetypeFact]} />
  );
};
