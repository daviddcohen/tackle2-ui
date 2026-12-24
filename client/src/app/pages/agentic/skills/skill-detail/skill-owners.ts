import { TFunction } from "i18next";

import { Agent, EntityId, SkillCollection } from "@app/agentic";
import { Application, Archetype } from "@app/api/models";
import {
  SkillAttachmentFailure,
  SkillAttachmentRefusal,
  SkillOwner,
  SkillOwnerType,
} from "@app/api/rest/agentic";
import { useHasSomeScopes } from "@app/auth";
import {
  agenticAgentsWriteScopes,
  agenticSkillCollectionsWriteScopes,
} from "@app/scopes";
import { universalComparator } from "@app/utils/utils";

import { ownerCounts } from "../skill-usage";

export interface OwnerRow {
  owner: SkillOwner;
  name: string;
  /** A target profile's archetype; an application's archetypes. */
  archetypes?: string[];
  /** Why the owner refuses to attach or detach the skill. */
  refusal?: SkillAttachmentRefusal;
}

const ownerRow = (owner: SkillOwner, fields: Partial<OwnerRow> = {}) => ({
  owner,
  name: owner.name,
  ...fields,
});

/** Agents and collections hold their own skills, so changing them needs their scopes. */
export const useOwnerWriteAccess = () => ({
  agent: useHasSomeScopes(agenticAgentsWriteScopes),
  skillCollection: useHasSomeScopes(agenticSkillCollectionsWriteScopes),
});

const agentRefusal = (agent: Agent): SkillAttachmentRefusal | undefined =>
  agent.operatorManaged ? "operatorManaged" : undefined;

/** With `skillId`, also why the collection must keep that skill. */
const collectionRefusal = (
  collection: SkillCollection,
  skillId?: EntityId
): SkillAttachmentRefusal | undefined => {
  if (collection.operatorManaged) return "operatorManaged";
  if (collection.image != null) return "fromImage";
  if (skillId == null) return undefined;
  if (collection.controllerOwned?.includes(skillId)) return "fromSource";
  return collection.skills.length === 1 &&
    collection.skills[0].id === skillId &&
    (collection.sourceEntries ?? []).length === 0
    ? "lastSkill"
    : undefined;
};

export interface CandidateData {
  agents?: Agent[];
  collections?: SkillCollection[];
  archetypes?: Archetype[];
  applications?: Application[];
  skillId?: EntityId;
}

export const candidateRows = (
  type: SkillOwnerType,
  data: CandidateData
): OwnerRow[] => {
  const rows = ((): OwnerRow[] => {
    switch (type) {
      case "agent":
        return (data.agents ?? []).map((agent) =>
          ownerRow(
            { type, id: agent.id, name: agent.name },
            { refusal: agentRefusal(agent) }
          )
        );
      case "skillCollection":
        return (data.collections ?? []).map((collection) =>
          ownerRow(
            { type, id: collection.id, name: collection.name },
            { refusal: collectionRefusal(collection, data.skillId) }
          )
        );
      case "archetype":
        return (data.archetypes ?? []).map(({ id, name }) =>
          ownerRow({ type, id, name })
        );
      case "targetProfile":
        return (data.archetypes ?? []).flatMap((archetype) =>
          (archetype.profiles ?? []).map(({ id, name }) =>
            ownerRow({ type, id, name }, { archetypes: [archetype.name] })
          )
        );
      case "application":
        return (data.applications ?? []).map(({ id, name, archetypes }) =>
          ownerRow(
            { type, id, name },
            { archetypes: (archetypes ?? []).map((ref) => ref.name) }
          )
        );
    }
  })();
  return rows.sort((a, b) => universalComparator(a.name, b.name));
};

/** One owner by its name, several by count: "4 applications, 1 archetype". */
export const ownerSummary = (
  t: TFunction,
  owners: Pick<SkillOwner, "type" | "name">[]
): string =>
  owners.length === 1
    ? owners[0].name
    : ownerCounts(
        t,
        owners.map(({ type }) => type)
      ).join(", ");

const NAMED_FAILURES = 5;

/** "A, B, C, D, E, 2 more". */
export const namedList = (t: TFunction, names: string[]): string => {
  const more = names.length - NAMED_FAILURES;
  return [
    ...names.slice(0, NAMED_FAILURES),
    ...(more > 0 ? [t("terms.moreCount", { count: more })] : []),
  ].join(", ");
};

export const failureReason = (
  t: TFunction,
  { refusal, message }: Pick<SkillAttachmentFailure, "refusal" | "message">
): string =>
  refusal != null ? t(`agentic.skillAttach.refused.${refusal}`) : message;

/** One line per reason: "{reason}: {names}". */
export const failureLines = (
  t: TFunction,
  failures: SkillAttachmentFailure[]
): string[] => {
  const byReason = new Map<string, string[]>();
  failures.forEach((failure) => {
    const reason = failureReason(t, failure);
    byReason.set(reason, [...(byReason.get(reason) ?? []), failure.owner.name]);
  });
  return [...byReason].map(([reason, names]) =>
    t("agentic.skillAttach.failure", { reason, names: namedList(t, names) })
  );
};
