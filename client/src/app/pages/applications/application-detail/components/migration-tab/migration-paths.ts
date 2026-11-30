import {
  ApplicationMigrationPath,
  ApplicationMigrationView,
} from "@app/agentic";

/** The application's migration paths whose target profile has a plan. */
export const runnablePaths = (migration: ApplicationMigrationView) =>
  (migration.migrationPaths ?? []).filter(({ plan }) => plan != null);

/**
 * The migration path the Target profile and Migration plan facts show: the
 * default path, else the only path (without a plan). Undefined when the
 * application has several paths and no default: the Target profiles fact
 * lists them instead.
 */
export const shownPath = (
  migration: ApplicationMigrationView
): ApplicationMigrationPath | undefined => {
  if (migration.targetProfile != null && migration.archetype != null) {
    return {
      archetype: migration.archetype,
      targetProfile: migration.targetProfile,
      plan: migration.plan,
    };
  }
  const paths = migration.migrationPaths ?? [];
  return paths.length === 1 ? paths[0] : undefined;
};
