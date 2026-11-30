import { MigrationPlan } from "@app/agentic";
import { FilterSelectOptionProps } from "@app/components/FilterToolbar";
import { universalComparator } from "@app/utils/utils";

/** Archetype filter value of the plans no target profile uses. */
export const NOT_ASSIGNED = "notAssigned";

/** The value the name filter and the name sort read. */
export const planNameValue = (plan: MigrationPlan) => plan.name;

/**
 * The archetype filter options: the archetypes of the target profiles that
 * use the listed plans, by name (the filter matches what the Target profiles
 * column shows), then "Not assigned".
 */
export const archetypeFilterOptions = (
  plans: MigrationPlan[],
  notAssignedLabel: string
): FilterSelectOptionProps[] => [
  ...[
    ...new Map(
      plans.flatMap((plan) =>
        (plan.migrationPaths ?? []).map(({ archetype }) => [
          archetype.id,
          archetype,
        ])
      )
    ).values(),
  ]
    .sort((a, b) => universalComparator(a.name, b.name))
    .map((archetype) => ({
      value: String(archetype.id),
      label: archetype.name,
    })),
  { value: NOT_ASSIGNED, label: notAssignedLabel },
];

/**
 * Whether `plan` matches one archetype filter value. Unknown paths (not
 * reported) match neither an archetype nor Not assigned.
 */
export const matchesArchetypeFilter = (
  filter: string,
  plan: MigrationPlan
): boolean => {
  const paths = plan.migrationPaths;
  if (paths == null) return false;
  return filter === NOT_ASSIGNED
    ? paths.length === 0
    : paths.some(({ archetype }) => String(archetype.id) === filter);
};
