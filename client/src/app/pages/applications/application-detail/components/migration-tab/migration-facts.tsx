import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import {
  ApplicationMigrationView,
  getMigrationDisplayStatus,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { Ref } from "@app/api/models";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { MigrationStatus } from "@app/pages/agentic/components/agentic-status";
import {
  DetailFacts,
  LinkLabels,
} from "@app/pages/agentic/components/detail-section";
import { linkToPath } from "@app/pages/agentic/components/skill-origin";
import { archetypePath, targetProfilePath } from "@app/pages/archetypes/paths";
import { universalComparator } from "@app/utils/utils";

import { planTo } from "./links";
import { shownPath } from "./migration-paths";
import { MigrationPathsFact } from "./migration-paths-fact";
import { Fact, LinkTo } from "./types";

/**
 * The application's facts: Status, then the chain that decides the plan
 * (Archetype, Target profile, Migration plan; or, for several target
 * profiles and no default, Target profiles with the plan each uses). Each
 * name links where it is edited. The latest run's facts are its section's.
 * Without target profile plans the server cannot say which target profile
 * and plan the application runs: the Target profile fact is hidden, and the
 * plan is the latest run's (Unavailable before a run).
 */
export const MigrationFacts: React.FC<{
  migration: ApplicationMigrationView;
  /** The application's archetypes; the target profile's comes first. */
  archetypes: Ref[];
  linkTo: LinkTo;
}> = ({ migration, archetypes, linkTo }) => {
  const { t } = useTranslation();
  const none = <EmptyTextMessage message={t("terms.none")} />;
  const unavailable = (
    <EmptyTextMessage message={t("agentic.common.unavailable")} />
  );
  const to = (path: string) => linkToPath(linkTo, path);

  const chainPath = shownPath(migration);
  const paths = migration.migrationPaths ?? [];
  // The target profile's archetype first, then the others by name.
  const chainArchetype = chainPath?.archetype;
  const orderedArchetypes: Ref[] = [
    ...(chainArchetype != null ? [chainArchetype] : []),
    ...[...archetypes]
      .filter((archetype) => archetype.id !== chainArchetype?.id)
      .sort((a, b) => universalComparator(a.name, b.name)),
  ];

  const statusFact: Fact = [
    t("terms.status"),
    // Polling changes the status: screen readers hear the new one. A run
    // that waits to start or is held says why.
    <span key="status" aria-live="polite" aria-atomic="true">
      <MigrationStatus
        status={getMigrationDisplayStatus(migration)}
        supportingText={
          migration.heldReason != null
            ? t("agentic.common.heldReason", { reason: migration.heldReason })
            : migration.waitingReason != null
              ? t("agentic.common.waitingToStartReason", {
                  reason: migration.waitingReason,
                })
              : undefined
        }
      />
    </span>,
  ];
  const archetypeFact: Fact = [
    orderedArchetypes.length > 1 ? t("terms.archetypes") : t("terms.archetype"),
    orderedArchetypes.length === 0 ? (
      none
    ) : orderedArchetypes.length === 1 ? (
      <Link {...to(archetypePath(orderedArchetypes[0].id))}>
        {orderedArchetypes[0].name}
      </Link>
    ) : (
      <LinkLabels
        items={orderedArchetypes.map((archetype) => ({
          id: archetype.id,
          name: archetype.name,
          to: to(archetypePath(archetype.id)),
        }))}
      />
    ),
  ];
  const chainFacts: Fact[] =
    chainPath == null && paths.length > 1
      ? [
          [
            t("terms.targetProfiles"),
            <MigrationPathsFact
              key="paths"
              paths={paths}
              to={to}
              linkTo={linkTo}
            />,
          ],
        ]
      : [
          ...(capabilities.targetProfilePlans
            ? [
                [
                  t("terms.targetProfile"),
                  chainPath != null ? (
                    <Link
                      {...to(
                        targetProfilePath(
                          chainPath.archetype.id,
                          chainPath.targetProfile.id
                        )
                      )}
                    >
                      {chainPath.targetProfile.name}
                    </Link>
                  ) : migration.targetProfile != null ? (
                    // A profile without a known archetype stays text.
                    migration.targetProfile.name
                  ) : (
                    none
                  ),
                ] as Fact,
              ]
            : []),
          [
            t("agentic.entity.migrationPlan"),
            !capabilities.targetProfilePlans ? (
              // No plan is the application's own: the latest run's, when
              // there is one.
              migration.planRunPlan != null ? (
                <Link {...planTo(migration.planRunPlan.id, linkTo)}>
                  {migration.planRunPlan.name}
                </Link>
              ) : (
                unavailable
              )
            ) : migration.plan ? (
              <Link {...planTo(migration.plan.id, linkTo)}>
                {migration.plan.name}
              </Link>
            ) : (
              <EmptyTextMessage message={t("terms.notAssigned")} />
            ),
          ],
        ];

  return (
    <DetailFacts
      facts={[statusFact, archetypeFact, ...chainFacts]}
      isTwoColumn
    />
  );
};
