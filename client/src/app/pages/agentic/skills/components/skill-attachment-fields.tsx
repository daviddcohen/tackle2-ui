import * as React from "react";
import { Control } from "react-hook-form";
import { useTranslation } from "react-i18next";
import {
  FormHelperText,
  HelperText,
  HelperTextItem,
} from "@patternfly/react-core";

import { DEFAULT_REFETCH_INTERVAL } from "@app/Constants";
import { Skill, SkillAssociationScope } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { FilterSelectOptionProps } from "@app/components/FilterToolbar/FilterToolbar";
import { MultiSelect } from "@app/components/FilterToolbar/components/MultiSelect";
import { HookFormPFGroupController } from "@app/components/HookFormPFFields";
import {
  PICKER_MENU_HEIGHT,
  PICKER_MENU_POPPER,
} from "@app/pages/agentic/components/picker-menu";
import { useFetchAgents } from "@app/queries/agentic";
import { useFetchApplications } from "@app/queries/applications";
import { useFetchArchetypes } from "@app/queries/archetypes";
import { agenticAgentsWriteScopes } from "@app/scopes";

import type { SkillAttachmentField, SkillFormValues } from "./skill-form";

interface AttachmentFieldsProps {
  control: Control<SkillFormValues>;
  /** The skill being edited; null on create. */
  skill: Skill | null;
  /** The skill's attachments are unknown: the pickers cannot change and are not sent. */
  isUnavailable: boolean;
  /**
   * The Agents could not be read: the attachments are not sent, since they
   * are saved together, so the pickers cannot change.
   */
  isAgentsUnavailable: boolean;
}

/** The options of a picker, plus the skill's own attachments of `scope` by name while the options load. */
const withCurrent = (
  options: FilterSelectOptionProps[],
  skill: Skill | null,
  scope: SkillAssociationScope
): FilterSelectOptionProps[] => [
  ...options,
  ...(skill?.associations ?? []).flatMap((association) => {
    const value = String(association.resource.id);
    return association.scope === scope &&
      !options.some((option) => option.value === value)
      ? [{ value, label: association.resource.name }]
      : [];
  }),
];

const AttachmentPicker: React.FC<{
  control: Control<SkillFormValues>;
  field: SkillAttachmentField;
  toggleId: string;
  options: FilterSelectOptionProps[];
  /** Why the picker cannot change, in place of its helper; enabled when undefined. */
  disabledReason?: string;
  /** A failed read of its options: the picker's error state, disabled, in place of its helper. */
  errorText?: string;
  /** The helper in place of the field's own. */
  helper?: string;
  /** Selected values that cannot be removed. */
  lockedValues?: string[];
}> = ({
  control,
  field,
  toggleId,
  options,
  disabledReason,
  errorText,
  helper,
  lockedValues = [],
}) => {
  const { t } = useTranslation();
  const isDisabled = disabledReason != null || errorText != null;
  const label = t(`agentic.skill.associationFields.${field}.label`);
  const placeholder = t(`agentic.skill.associationFields.${field}.placeholder`);
  return (
    <HookFormPFGroupController
      control={control}
      name={field}
      label={label}
      fieldId={`${toggleId}-input`}
      helperText={
        errorText != null
          ? undefined
          : (disabledReason ??
            helper ??
            t(`agentic.skill.associationFields.${field}.helper`))
      }
      renderInput={({ field: { value, onChange } }) => (
        <>
          <MultiSelect
            toggleId={toggleId}
            toggleAriaLabel={placeholder}
            ariaLabel={label}
            inputAriaLabel={label}
            inputAriaDescribedBy={`${toggleId}-input-helper`}
            maxMenuHeight={PICKER_MENU_HEIGHT}
            popperProps={PICKER_MENU_POPPER}
            options={options}
            values={value}
            lockedValues={lockedValues}
            isDisabled={isDisabled}
            toggleStatus={errorText != null ? "danger" : undefined}
            hasCheckbox
            hasBadge
            hasChips
            onSelect={(selection) => {
              if (
                !selection ||
                isDisabled ||
                lockedValues.includes(selection)
              ) {
                return;
              }
              onChange(
                value.includes(selection)
                  ? value.filter((id) => id !== selection)
                  : [...value, selection]
              );
            }}
            onClear={() => {
              if (isDisabled) return;
              onChange(value.filter((id) => lockedValues.includes(id)));
            }}
            placeholderText={placeholder}
          />
          {errorText != null && (
            <FormHelperText id={`${toggleId}-input-helper`}>
              <HelperText>
                <HelperTextItem variant="error">{errorText}</HelperTextItem>
              </HelperText>
            </FormHelperText>
          )}
        </>
      )}
    />
  );
};

/**
 * The Agents picker. Attaching a skill to an agent writes the agent's skills,
 * so it needs agent write access; without it the picker is disabled and its
 * values are sent back unchanged. The operator reconciles managed agents, so
 * the skill cannot be added to one or removed from one here. When the agents
 * cannot be read, it shows its error state and is not sent.
 */
export const AgentAttachmentField: React.FC<AttachmentFieldsProps> = ({
  control,
  skill,
  isUnavailable,
  isAgentsUnavailable,
}) => {
  const { t } = useTranslation();
  const { agents } = useFetchAgents();
  const canManageAgents = useHasSomeScopes(agenticAgentsWriteScopes);
  const options = withCurrent(
    agents.map((agent) => ({
      value: agent.id,
      label: agent.name,
      optionProps: agent.operatorManaged
        ? {
            isAriaDisabled: true,
            description: t("agentic.common.managedByKonveyor"),
          }
        : undefined,
    })),
    skill,
    "agent"
  );
  const lockedAgents = agents.filter(
    (agent) =>
      agent.operatorManaged &&
      (skill?.associations ?? []).some(
        (association) =>
          association.scope === "agent" &&
          String(association.resource.id) === agent.id
      )
  );
  const helper = capabilities.skillExclusions
    ? t("agentic.skill.associationFields.agents.helper")
    : t("agentic.skill.associationFields.agents.helperNoExclusions");
  return (
    <AttachmentPicker
      control={control}
      field="agents"
      toggleId="skill-agents"
      options={options}
      lockedValues={lockedAgents.map((agent) => agent.id)}
      helper={
        lockedAgents.length > 0
          ? `${helper} ${t("agentic.skill.agentsLocked", {
              count: lockedAgents.length,
              names: lockedAgents.map((agent) => agent.name),
            })}`
          : helper
      }
      errorText={
        isAgentsUnavailable ? t("agentic.skill.agentsUnavailable") : undefined
      }
      disabledReason={
        isUnavailable
          ? t("agentic.skill.attachmentsUnavailable")
          : !canManageAgents
            ? t("agentic.skill.agentsReadOnly")
            : undefined
      }
    />
  );
};

/**
 * The archetype, target profile and application pickers, in resolution
 * order. Shown only while the Hub serves these attachments
 * (`hubScopeSkills`).
 */
export const HubScopeAttachmentFields: React.FC<AttachmentFieldsProps> = ({
  control,
  skill,
  isUnavailable,
  isAgentsUnavailable,
}) => {
  const { t } = useTranslation();
  const disabledReason = isUnavailable
    ? t("agentic.skill.attachmentsUnavailable")
    : isAgentsUnavailable
      ? t("agentic.skill.attachmentsSavedWithAgents")
      : undefined;
  // Disabled pickers show the skill's own attachments, so their options are
  // not read.
  const { archetypes } = useFetchArchetypes(
    DEFAULT_REFETCH_INTERVAL,
    disabledReason == null
  );
  const { data: applications } = useFetchApplications(false);

  const fields: {
    field: SkillAttachmentField;
    scope: SkillAssociationScope;
    toggleId: string;
    options: FilterSelectOptionProps[];
  }[] = [
    {
      field: "archetypes",
      scope: "archetype",
      toggleId: "skill-archetypes",
      options: archetypes.map((archetype) => ({
        value: String(archetype.id),
        label: archetype.name,
      })),
    },
    {
      field: "targetProfiles",
      scope: "targetProfile",
      toggleId: "skill-target-profiles",
      // From the archetypes, so a profile no plan uses is offered too.
      options: archetypes.flatMap((archetype) =>
        (archetype.profiles ?? []).map((profile) => ({
          value: String(profile.id),
          label: t("agentic.skill.targetProfileOption", {
            profile: profile.name,
            archetype: archetype.name,
          }),
        }))
      ),
    },
    {
      field: "applications",
      scope: "application",
      toggleId: "skill-applications",
      options: applications
        .filter((application) => application.id != null)
        .map((application) => ({
          value: String(application.id),
          label: application.name,
        })),
    },
  ];

  return (
    <>
      {fields.map(({ field, scope, toggleId, options }) => (
        <AttachmentPicker
          key={field}
          control={control}
          field={field}
          toggleId={toggleId}
          options={withCurrent(options, skill, scope)}
          disabledReason={disabledReason}
        />
      ))}
    </>
  );
};
