import { uniqBy } from "lodash-es";

import {
  ApplicationMigrationPath,
  EntityId,
  EntityRef,
  StartPlanRunsRun,
  compareMigrationPaths,
} from "@app/agentic";
import { universalComparator } from "@app/utils/utils";

/**
 * The target profile an application's run uses, if any. It only decides which
 * attached skills the run gets.
 */
export interface RunTargetProfile {
  /** The application's target profiles that use the plan, as listed. */
  candidates: ApplicationMigrationPath[];
  /** The one the run uses; undefined: none, and none of their skills. */
  path?: ApplicationMigrationPath;
}

/** The paths through `planId`, one per target profile. */
export const targetProfileCandidates = (
  paths: readonly ApplicationMigrationPath[],
  planId: EntityId
): ApplicationMigrationPath[] =>
  uniqBy(
    paths.filter(({ plan }) => plan?.id === planId),
    ({ targetProfile }) => targetProfile.id
  ).sort(compareMigrationPaths);

/** The plans `paths` lead to, each once, in name order. */
export const plansOf = (
  paths: readonly ApplicationMigrationPath[]
): EntityRef[] =>
  uniqBy(
    paths.flatMap(({ plan }) => (plan != null ? [plan] : [])),
    "id"
  ).sort((a, b) => universalComparator(a.name, b.name));

/**
 * The run's target profile: the only candidate; of several, the first of
 * `preferred` that is one of them (null: none, on purpose). Otherwise
 * none: which of several is meant is never guessed.
 */
export const toRunTargetProfile = (
  candidates: ApplicationMigrationPath[],
  preferred: readonly (number | null | undefined)[]
): RunTargetProfile => {
  if (candidates.length === 1) return { candidates, path: candidates[0] };
  const candidateOf = (id: number | null | undefined) =>
    candidates.find(({ targetProfile }) => targetProfile.id === id);
  const chosenId = preferred.find(
    (id) => id === null || candidateOf(id) != null
  );
  return { candidates, path: candidateOf(chosenId) };
};

/**
 * What a request says of a run's target profile. Null says that the run uses
 * none; without the field, nothing is said.
 */
export const runTargetProfileFields = ({
  path,
}: RunTargetProfile): Pick<StartPlanRunsRun, "targetProfile" | "archetype"> =>
  path != null
    ? {
        targetProfile: { id: path.targetProfile.id },
        archetype: { id: path.archetype.id },
      }
    : { targetProfile: null };
