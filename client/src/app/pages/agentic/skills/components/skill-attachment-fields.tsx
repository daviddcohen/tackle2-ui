import * as React from "react";
import { useTranslation } from "react-i18next";
import { FormGroup } from "@patternfly/react-core";

import { EntityId } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { SkillOwner, SkillOwnerType } from "@app/api/rest/agentic";
import { targetProfileName } from "@app/pages/agentic/plans/components/target-profiles";
import { useFetchAgents, useFetchSkillCollections } from "@app/queries/agentic";
import { useFetchApplications } from "@app/queries/applications";
import { useFetchArchetypes } from "@app/queries/archetypes";
import { universalComparator } from "@app/utils/utils";

import {
  OwnerRow,
  candidateRows,
  failureLines,
  useOwnerWriteAccess,
} from "../skill-detail/skill-owners";
import { OWNER_KEYS, archetypeMembers } from "../skill-usage";

import { OwnerMultiSelect } from "./owner-multi-select";

/** With more picks than this, "N more" opens the menu instead of the chips. */
const MAX_EXPANDED_CHIPS = 30;

/** Each picker's toggle id and the key of its placeholder. */
const FIELDS: Record<
  SkillOwnerType,
  { toggleId: string; placeholder: string }
> = {
  agent: {
    toggleId: "skill-agents",
    placeholder: "agentic.skillCollection.selectAgents",
  },
  skillCollection: {
    toggleId: "skill-skill-collections",
    placeholder: "agentic.agent.selectSkillCollections",
  },
  archetype: {
    toggleId: "skill-archetypes",
    placeholder: "agentic.skill.associationFields.archetype.placeholder",
  },
  targetProfile: {
    toggleId: "skill-target-profiles",
    placeholder: "agentic.plan.targetProfilesField.placeholder",
  },
  application: {
    toggleId: "skill-applications",
    placeholder: "agentic.skill.associationFields.application.placeholder",
  },
};

interface AttachmentFieldsProps {
  owners: SkillOwner[];
  onChange: (owners: SkillOwner[]) => void;
  /** The skill's attachments could not be read: their pickers cannot change. */
  isUnknown: boolean;
}

interface AttachmentPickerProps extends Pick<
  AttachmentFieldsProps,
  "owners" | "onChange"
> {
  type: SkillOwnerType;
  rows: OwnerRow[];
  isLoading: boolean;
  isUnavailable: boolean;
  canManage: boolean;
  helperText: { unavailable: string; editable: string; readOnly: string };
}

const AttachmentPicker: React.FC<AttachmentPickerProps> = ({
  type,
  rows,
  owners,
  onChange,
  isLoading,
  isUnavailable,
  canManage,
  helperText,
}) => {
  const { t } = useTranslation();
  const { toggleId, placeholder } = FIELDS[type];
  const label = t(`terms.${OWNER_KEYS[type]}`);
  const isDisabled = isLoading || isUnavailable || !canManage;

  const picked = owners.filter((owner) => owner.type === type);
  const pickedIds = new Set(picked.map(({ id }) => String(id)));
  const locked = isDisabled
    ? []
    : rows.filter(
        ({ owner, refusal }) =>
          refusal != null && pickedIds.has(String(owner.id))
      );

  // A pick that is not in the list (yet) keeps the name the skill has.
  const missing = picked
    .filter(({ id }) => !rows.some(({ owner }) => owner.id === id))
    .map((owner): OwnerRow => ({ owner, name: owner.name }));
  const allRows = [...rows, ...missing];
  const ownerById = new Map(
    allRows.map(({ owner }) => [String(owner.id), owner])
  );
  const options = allRows
    .map(({ owner, name, archetypes, refusal }) => {
      const archetypeNames = archetypes?.join(", ");
      const applicationArchetypes =
        type === "application" ? archetypeNames : undefined;
      return {
        value: String(owner.id),
        label:
          type === "targetProfile" && archetypeNames
            ? targetProfileName(t, { name }, { name: archetypeNames })
            : name,
        // Typing an archetype's name finds its applications.
        matchText: applicationArchetypes,
        optionProps: {
          isAriaDisabled: refusal != null,
          description:
            refusal != null
              ? t(`agentic.skillAttach.refused.${refusal}`)
              : applicationArchetypes,
        },
      };
    })
    .sort((a, b) => universalComparator(a.label, b.label));

  return (
    <FormGroup label={label} fieldId={`${toggleId}-input`}>
      <OwnerMultiSelect
        toggleId={toggleId}
        label={label}
        placeholder={t(placeholder)}
        options={options}
        value={options
          .map(({ value }) => value)
          .filter((value) => pickedIds.has(value))}
        onChange={(ids) =>
          onChange([
            ...owners.filter((owner) => owner.type !== type),
            ...ids.flatMap((id) => ownerById.get(id) ?? []),
          ])
        }
        lockedValues={locked.map(({ owner }) => String(owner.id))}
        lockedHelpers={failureLines(
          t,
          locked.map(({ owner, refusal }) => ({ owner, refusal, message: "" }))
        )}
        maxExpandedChips={MAX_EXPANDED_CHIPS}
        isLoading={isLoading}
        isUnavailable={isUnavailable}
        canManage={canManage}
        helperText={helperText}
      />
    </FormGroup>
  );
};

export interface AgentAndCollectionFieldsProps extends AttachmentFieldsProps {
  skillId?: EntityId;
  /** The collections that hold the skill are not known yet. */
  isLoadingCollections: boolean;
}

export const AgentAndCollectionFields: React.FC<
  AgentAndCollectionFieldsProps
> = ({ skillId, owners, onChange, isUnknown, isLoadingCollections }) => {
  const { t } = useTranslation();
  const access = useOwnerWriteAccess();
  const {
    agents,
    isLoading: isLoadingAgents,
    fetchError: agentsError,
  } = useFetchAgents();
  const {
    skillCollections,
    isLoading: isLoadingOptions,
    fetchError: collectionsError,
  } = useFetchSkillCollections();

  return (
    <>
      <AttachmentPicker
        type="agent"
        rows={candidateRows("agent", { agents })}
        owners={owners}
        onChange={onChange}
        isLoading={!isUnknown && isLoadingAgents}
        // A refetch that fails after a first read keeps the options.
        isUnavailable={agentsError != null && agents.length === 0}
        canManage={!isUnknown && access.agent}
        helperText={{
          unavailable: t("agentic.skill.agentsUnavailable"),
          editable: t("agentic.skill.associationFields.agent.helper"),
          readOnly: isUnknown
            ? t("agentic.skill.attachmentsUnavailable")
            : t("agentic.skill.agentsReadOnly"),
        }}
      />
      <AttachmentPicker
        type="skillCollection"
        rows={candidateRows("skillCollection", {
          collections: skillCollections,
          skillId,
        })}
        owners={owners}
        onChange={onChange}
        isLoading={isLoadingOptions || isLoadingCollections}
        isUnavailable={
          collectionsError != null && skillCollections.length === 0
        }
        canManage={access.skillCollection}
        helperText={{
          unavailable: t("agentic.skill.skillCollectionsUnavailable"),
          editable: t("agentic.skill.associationFields.skillCollection.helper"),
          readOnly: t("agentic.skill.skillCollectionsReadOnly"),
        }}
      />
    </>
  );
};

/**
 * Memoized: hundreds of applications are slow to render, and typing in the
 * form's other fields changes none.
 */
export const HubScopeAttachmentFields = React.memo(function HubScopeFields({
  owners,
  onChange,
  isUnknown,
}: AttachmentFieldsProps) {
  const { t } = useTranslation();
  const {
    archetypes,
    isFetching: isLoadingArchetypes,
    error: archetypesError,
  } = useFetchArchetypes(false);
  const {
    data: applications,
    isLoading: isLoadingApplications,
    error: applicationsError,
  } = useFetchApplications(false);
  // Target profiles are read with their archetypes.
  const archetypesRead = {
    isLoading: isLoadingArchetypes,
    isUnavailable: archetypesError != null && archetypes.length === 0,
  };
  const reads = {
    archetype: archetypesRead,
    targetProfile: archetypesRead,
    application: {
      isLoading: isLoadingApplications,
      isUnavailable: applicationsError != null && applications.length === 0,
    },
  };

  const pickedArchetypeIds = owners.flatMap((owner) =>
    owner.type === "archetype" ? [owner.id] : []
  );
  const count = archetypeMembers(pickedArchetypeIds, archetypes).length;
  const helpers = {
    archetype:
      count === 0
        ? t("agentic.skill.associationFields.archetype.helper")
        : pickedArchetypeIds.length === 1
          ? t("agentic.skill.associationFields.archetype.helperOfOne", {
              count,
            })
          : t("agentic.skill.associationFields.archetype.helperOfSeveral", {
              count,
            }),
    targetProfile: t("agentic.skill.associationFields.targetProfile.helper"),
    application: capabilities.skillExclusions
      ? t("agentic.skill.associationFields.application.helper")
      : t("agentic.skill.associationFields.application.helperNoExclusions"),
  };

  return (
    <>
      {(["archetype", "targetProfile", "application"] as const).map((type) => (
        <AttachmentPicker
          key={type}
          type={type}
          rows={candidateRows(type, { archetypes, applications })}
          owners={owners}
          onChange={onChange}
          isLoading={!isUnknown && reads[type].isLoading}
          isUnavailable={reads[type].isUnavailable}
          canManage={!isUnknown}
          helperText={{
            unavailable: t("agentic.skill.attachmentsUnavailable"),
            editable: helpers[type],
            readOnly: t("agentic.skill.attachmentsUnavailable"),
          }}
        />
      ))}
    </>
  );
});
