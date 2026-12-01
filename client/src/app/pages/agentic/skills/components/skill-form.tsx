import * as React from "react";
import { yupResolver } from "@hookform/resolvers/yup";
import { AxiosError } from "axios";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { array, mixed, object, string } from "yup";
import {
  Button,
  ButtonVariant,
  Form,
  FormGroup,
  FormSection,
  ModalBody,
  ModalFooter,
  Radio,
} from "@patternfly/react-core";

import {
  Skill,
  SkillAssociationRequest,
  SkillLoadPolicy,
  SkillRequest,
  SkillSourceType,
  toResourceName,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { agenticErrorReason } from "@app/agentic/errors";
import { useHasSomeScopes } from "@app/auth";
import {
  HookFormPFGroupController,
  HookFormPFTextArea,
  HookFormPFTextInput,
} from "@app/components/HookFormPFFields";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { saveFieldError } from "@app/pages/agentic/components/save-field-error";
import {
  useCreateSkillMutation,
  useFetchAgents,
  useFetchSkillCollections,
  useFetchSkills,
  useUpdateSkillCollectionMembershipsMutation,
  useUpdateSkillMutation,
} from "@app/queries/agentic";
import { agenticSkillCollectionsWriteScopes } from "@app/scopes";
import {
  SKILL_DESCRIPTION_MAX_LENGTH,
  frontmatterResourceName,
  inlineSkillContentError,
  lacksFrontmatter,
  ownedFrontmatterBody,
} from "@app/utils/skills";
import {
  duplicateNameCheck,
  getAxiosErrorMessage,
  isValidGitUrl,
} from "@app/utils/utils";

import { NotReadyAlert } from "../../components/not-ready-alert";

import {
  MembershipMultiSelect,
  useReverseMembershipField,
} from "./membership-field";
import {
  AgentAttachmentField,
  HubScopeAttachmentFields,
} from "./skill-attachment-fields";
import { SkillSourceFields } from "./skill-source-fields";

const FORM_ID = "skill-form";
const COLLECTIONS_TOGGLE_ID = "skill-skill-collections";

/**
 * The text fields a refused save can name. Not the load policy: its radio
 * group shows no field error, so a refused load policy is a notification.
 */
const SERVER_CHECKED_FIELDS = [
  "name",
  "description",
  "content",
  "repoUrl",
  "repoBranch",
  "repoPath",
  "imageRef",
] as const;

/** The default first: absent means "skill" (the CRD default). */
const LOAD_POLICIES: SkillLoadPolicy[] = ["skill", "rule"];

/**
 * The skill loader clones without credentials, so only an http or https URL
 * of a public repository works: an ssh URL never does.
 */
const isPublicGitUrl = (url: string) =>
  /^https?:\/\//i.test(url) && isValidGitUrl(url);

/**
 * Inline content writes the Description as its SKILL.md frontmatter
 * description, whose limit the controller counts in characters.
 */
const isDescriptionTooLong = (description: string) =>
  Array.from(description.trim()).length > SKILL_DESCRIPTION_MAX_LENGTH;

/**
 * The content the form edits. A frontmatter block that only repeats the
 * skill's name and description, as the save writes it, is left out: the
 * save writes it again from the fields, so a changed Description reaches the
 * description agents read.
 */
const editableContent = (skill: Skill | null): string => {
  if (skill?.content == null) return "";
  return (
    ownedFrontmatterBody(skill.content, {
      name: toResourceName(skill.id),
      description: skill.description.trim() || skill.name,
    }) ?? skill.content
  );
};

/** The pickers of what the skill is attached to, one per scope. */
export type SkillAttachmentField =
  | "agents"
  | "archetypes"
  | "targetProfiles"
  | "applications";

export interface SkillFormValues {
  name: string;
  description: string;
  loadPolicy: SkillLoadPolicy;
  sourceType: SkillSourceType;
  content: string;
  repoUrl: string;
  repoBranch: string;
  repoPath: string;
  imageRef: string;
  agents: string[];
  archetypes: string[];
  targetProfiles: string[];
  applications: string[];
  skillCollections: string[];
}

export interface SkillFormProps {
  /** The skill to edit; create when null. */
  skill: Skill | null;
  onClose: () => void;
  /** Shown above the form: what an edit changes. */
  notice?: React.ReactNode;
  /** Told when a save starts and ends, so the modal can stay open. */
  onSavingChange?: (isSaving: boolean) => void;
}

/** The skill modal's body and footer. */
export const SkillForm: React.FC<SkillFormProps> = ({
  skill,
  onClose,
  notice,
  onSavingChange,
}) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const submitRef = React.useRef<HTMLButtonElement>(null);

  const { skills } = useFetchSkills();
  const {
    skillCollections,
    isLoading: isLoadingCollections,
    isFetching: isFetchingCollections,
    fetchError: collectionsError,
  } = useFetchSkillCollections();
  const canManageCollections = useHasSomeScopes(
    agenticSkillCollectionsWriteScopes
  );
  // Names the Hub refused as taken: they fail the duplicate check from now on.
  const [takenNames, setTakenNames] = React.useState<string[]>([]);
  // Without the attachments (the server left them out) the pickers would
  // read as "attached to nothing" and the save would detach everything.
  const isAttachmentsUnknown = skill != null && skill.associations == null;
  // The save checks the agents against a fresh read and writes the
  // attachments with them, so while the agents cannot be read it leaves every
  // attachment as it is. Once read with the form open, a later refetch that
  // fails changes nothing.
  const {
    isLoading: isLoadingAgents,
    isFetching: isFetchingAgents,
    fetchError: agentsError,
  } = useFetchAgents();
  const isAgentsRead =
    !isLoadingAgents && !isFetchingAgents && agentsError == null;
  const [hasReadAgents, setHasReadAgents] = React.useState(false);
  React.useEffect(() => {
    if (isAgentsRead) setHasReadAgents(true);
  }, [isAgentsRead]);
  const isAgentsUnavailable = !hasReadAgents && agentsError != null;

  const idsOf = (scope: SkillAssociationRequest["scope"]) =>
    (skill?.associations ?? [])
      .filter((association) => association.scope === scope)
      .map((association) => String(association.resource.id));

  const validationSchema = object().shape({
    name: string()
      .trim()
      .required(t("agentic.skill.validation.nameRequired"))
      .min(3, t("agentic.skill.validation.nameMinimum"))
      .max(120, t("agentic.skill.validation.nameMaximum"))
      // A new skill is named from these letters and digits unless it is
      // inline and its frontmatter names it.
      .test(
        "resource-name",
        t("agentic.common.nameNoLetters"),
        (value, context) =>
          skill != null ||
          value == null ||
          (context.parent.sourceType === "inline" &&
            frontmatterResourceName(context.parent.content ?? "") != null) ||
          toResourceName(value) !== ""
      )
      .test(
        "Duplicate name",
        t("agentic.skill.validation.nameDuplicate"),
        (value = "") =>
          duplicateNameCheck(skills, skill, value) &&
          !takenNames.includes(value.trim())
      ),
    description: string()
      .trim()
      .test(
        "description-length",
        t("agentic.skill.validation.descriptionMaximum", {
          max: SKILL_DESCRIPTION_MAX_LENGTH,
        }),
        (value = "") => !isDescriptionTooLong(value)
      ),
    loadPolicy: mixed<SkillLoadPolicy>().oneOf(LOAD_POLICIES).required(),
    sourceType: mixed<SkillSourceType>()
      .oneOf(["inline", "git", "oci"])
      .required(),
    content: string().when("sourceType", {
      is: "inline",
      then: (schema) =>
        schema
          .trim()
          .required(t("agentic.skill.validation.contentRequired"))
          // A frontmatter block the controller would refuse; content
          // without one gets one from the name and description.
          .test("skill-markdown", (value = "", context) => {
            const issue = inlineSkillContentError(value);
            return (
              issue == null ||
              context.createError({
                message: t(`agentic.skills.validation.${issue.code}`, {
                  ...issue.params,
                }),
              })
            );
          }),
      otherwise: (schema) => schema.optional(),
    }),
    repoUrl: string().when("sourceType", {
      is: "git",
      then: (schema) =>
        schema
          .trim()
          .required(t("agentic.skill.validation.repositoryRequired"))
          .test(
            "git-url",
            t("agentic.skill.validation.repositoryUrl"),
            (value) => value == null || isPublicGitUrl(value.trim())
          ),
      otherwise: (schema) => schema.optional(),
    }),
    repoBranch: string().optional(),
    repoPath: string().optional(),
    imageRef: string().when("sourceType", {
      is: "oci",
      then: (schema) =>
        schema.trim().required(t("agentic.skill.validation.imageRequired")),
      otherwise: (schema) => schema.optional(),
    }),
    agents: array().of(string().required()).defined(),
    archetypes: array().of(string().required()).defined(),
    targetProfiles: array().of(string().required()).defined(),
    applications: array().of(string().required()).defined(),
    skillCollections: array().of(string().required()).defined(),
  });

  const {
    handleSubmit,
    formState: { isSubmitting, isValidating, isValid, dirtyFields },
    control,
    setValue,
    setError,
    getFieldState,
    resetField,
    trigger,
  } = useForm<SkillFormValues>({
    defaultValues: {
      name: skill?.name ?? "",
      description: skill?.description ?? "",
      loadPolicy: skill?.loadPolicy ?? "skill",
      sourceType: skill?.sourceType ?? "inline",
      content: editableContent(skill),
      repoUrl: skill?.repoUrl ?? "",
      // As stored: an empty branch clones the repository's default branch.
      repoBranch: skill?.repoBranch ?? "",
      // Empty: the skill is at the root of its repository or image.
      repoPath: skill?.repoPath ?? "",
      imageRef: skill?.imageRef ?? "",
      agents: idsOf("agent"),
      archetypes: idsOf("archetype"),
      targetProfiles: idsOf("targetProfile"),
      applications: idsOf("application"),
      // The collections that contain the skill, once read (`onKnown`).
      skillCollections: [],
    },
    resolver: yupResolver(validationSchema),
    mode: "all",
  });

  // Membership is stored on each collection, so the field needs collection
  // write access. The skill cannot join or leave a collection the operator
  // reconciles or one whose skills come from an image, and cannot leave one
  // it is the only entry of (a collection needs at least one; an entry that
  // names a repository or image counts).
  const collections = useReverseMembershipField({
    holders: skillCollections,
    isLoading: isLoadingCollections,
    isFetching: isFetchingCollections,
    error: collectionsError,
    holds: (collection) =>
      skill != null &&
      collection.skills.some((member) => member.id === skill.id),
    canManage: canManageCollections,
    lockOf: (collection) =>
      collection.operatorManaged
        ? "managedByKonveyor"
        : collection.image != null
          ? "fromImage"
          : skill != null &&
              collection.skills.length === 1 &&
              collection.skills[0].id === skill.id &&
              (collection.sourceEntries ?? []).length === 0
            ? "onlySkill"
            : undefined,
    locks: [
      {
        id: "managedByKonveyor",
        description: t("agentic.common.managedByKonveyor"),
        helper: (names) =>
          t("agentic.skill.skillCollectionsLocked.managedByKonveyor", {
            count: names.length,
            names,
          }),
      },
      {
        id: "fromImage",
        description: t("agentic.skill.collectionFromImage"),
        helper: (names) =>
          t("agentic.skill.skillCollectionsLocked.fromImage", {
            count: names.length,
            names,
          }),
      },
      {
        id: "onlySkill",
        description: t("agentic.skill.onlySkillOfCollection"),
        helper: (names) =>
          t("agentic.skill.skillCollectionsLocked.onlySkill", {
            count: names.length,
            names,
          }),
      },
    ],
    onKnown: (initial) =>
      resetField("skillCollections", { defaultValue: initial }),
  });

  // Whether the content names the skill decides the name's rule.
  const [watchedContent, watchedSourceType] = useWatch({
    control,
    name: ["content", "sourceType"],
  });
  React.useEffect(() => {
    if (getFieldState("name").isTouched) void trigger("name");
  }, [watchedContent, watchedSourceType, getFieldState, trigger]);

  // A stored URL the loader cannot clone (an ssh one) shows why Save is off
  // as soon as the form opens.
  const storedRepoUrl = skill?.sourceType === "git" ? skill.repoUrl : undefined;
  React.useEffect(() => {
    if (storedRepoUrl && !isPublicGitUrl(storedRepoUrl.trim())) {
      setValue("repoUrl", storedRepoUrl, {
        shouldTouch: true,
        shouldValidate: true,
      });
    }
  }, [storedRepoUrl, setValue]);

  // So does a stored description over the limit (one applied outside the
  // Hub).
  const storedDescription = skill?.description;
  React.useEffect(() => {
    if (storedDescription != null && isDescriptionTooLong(storedDescription)) {
      setValue("description", storedDescription, {
        shouldTouch: true,
        shouldValidate: true,
      });
    }
  }, [storedDescription, setValue]);

  const selectedLoadPolicy = useWatch({ control, name: "loadPolicy" });
  const selectedCollections = useWatch({ control, name: "skillCollections" });
  // Save turns on for what the submit writes: a picker that is back to its
  // starting set in another order is no change.
  const hasChanges =
    Object.keys(dirtyFields).some((name) => name !== "skillCollections") ||
    collections.isChanged(selectedCollections);
  // Not Ready because its stored inline content has no frontmatter (the
  // controller refuses it): a save adds the block from the fields, so Save
  // fixes the skill as it is, without an edit.
  const needsFrontmatter =
    skill?.readiness?.ready === false &&
    skill.sourceType === "inline" &&
    skill.content != null &&
    lacksFrontmatter(skill.content);

  const fieldErrorOf = (error: unknown) =>
    saveFieldError(error, SERVER_CHECKED_FIELDS, {
      name: t("agentic.skill.validation.nameDuplicate"),
      // The Hub names an inline skill after its frontmatter name.
      content: t("agentic.skill.validation.frontmatterNameDuplicate"),
    });
  const notifyError = (title: string) => (error: AxiosError) => {
    // A failure about one field is shown on that field instead.
    if (fieldErrorOf(error) != null) return;
    pushNotification({
      title,
      message: getAxiosErrorMessage(error),
      variant: "danger",
    });
  };
  // The submit handler sequences the writes and shows the success toast once
  // every write is done; the hooks only report their own failure.
  const onWritten = () => undefined;

  const { mutateAsync: createSkill, isPending: isCreating } =
    useCreateSkillMutation(
      onWritten,
      notifyError(t("agentic.skill.createFailed"))
    );
  const { mutateAsync: updateSkill, isPending: isUpdating } =
    useUpdateSkillMutation(
      onWritten,
      notifyError(t("agentic.skill.updateFailed"))
    );
  const { mutateAsync: updateMemberships, isPending: isUpdatingMemberships } =
    useUpdateSkillCollectionMembershipsMutation(onWritten, (error) =>
      pushNotification({
        title: t("agentic.skill.collectionsSaveFailed"),
        message: t(
          skill
            ? "agentic.skill.collectionsSaveFailedUpdated"
            : "agentic.skill.collectionsSaveFailedCreated",
          { reason: getAxiosErrorMessage(error) }
        ),
        variant: "warning",
      })
    );

  const toRequest = (values: SkillFormValues): SkillRequest => {
    const hubScopeAssociations = (
      [
        ["archetype", values.archetypes],
        ["targetProfile", values.targetProfiles],
        ["application", values.applications],
      ] as const
    ).flatMap(([scope, ids]) =>
      ids
        .map(Number)
        .filter(Number.isFinite)
        .map((id): SkillAssociationRequest => ({ scope, resource: { id } }))
    );
    const associations: SkillAssociationRequest[] = [
      ...values.agents.map(
        (id): SkillAssociationRequest => ({ scope: "agent", resource: { id } })
      ),
      // Without `hubScopeSkills` the Hub stores no such attachment.
      ...(capabilities.hubScopeSkills ? hubScopeAssociations : []),
    ];
    const { sourceType } = values;
    return {
      name: values.name.trim(),
      description: values.description.trim(),
      loadPolicy: values.loadPolicy,
      sourceType,
      content: sourceType === "inline" ? values.content.trim() : undefined,
      repoUrl: sourceType === "git" ? values.repoUrl.trim() : undefined,
      repoBranch: sourceType === "git" ? values.repoBranch.trim() : undefined,
      repoPath:
        sourceType === "git" || sourceType === "oci"
          ? values.repoPath.trim()
          : undefined,
      imageRef: sourceType === "oci" ? values.imageRef.trim() : undefined,
      // Unknown attachments, or attachments without the agents, are left as
      // they are.
      associations:
        isAttachmentsUnknown || isAgentsUnavailable ? undefined : associations,
    };
  };

  const save = async (values: SkillFormValues) => {
    const payload = toRequest(values);
    // The skill must exist before it can join a collection: write it first,
    // then the memberships if they changed.
    // When only the memberships changed, the skill is not rewritten: its
    // update time stays and its associations are not written again.
    const isSkillChanged =
      needsFrontmatter ||
      (Object.keys(values) as (keyof SkillFormValues)[]).some(
        (name) => name !== "skillCollections" && getFieldState(name).isDirty
      );
    let skillId: string;
    try {
      if (skill) {
        if (isSkillChanged) await updateSkill({ id: skill.id, ...payload });
        skillId = skill.id;
      } else {
        skillId = (await createSkill(payload)).id;
      }
    } catch (error) {
      // The modal stays open to retry; the hook showed any other failure.
      const fieldError = fieldErrorOf(error);
      if (fieldError == null) {
        submitRef.current?.focus();
        return;
      }
      if (
        agenticErrorReason(error) === "AlreadyExists" &&
        fieldError.field === "name"
      ) {
        setTakenNames((names) => [...names, payload.name]);
      }
      setError(
        fieldError.field,
        { type: "server", message: fieldError.message },
        { shouldFocus: true }
      );
      return;
    }

    if (collections.isChanged(values.skillCollections)) {
      try {
        await updateMemberships({
          skillId,
          collections: values.skillCollections.map((id) => ({ id })),
        });
      } catch {
        // The skill is saved and the hook showed a warning. Close anyway: a
        // retry from a create form would create a second skill.
        onClose();
        return;
      }
    }

    pushNotification({
      title: skill ? t("agentic.skill.updated") : t("agentic.skill.created"),
      variant: "success",
    });
    onClose();
  };

  const onSubmit = async (values: SkillFormValues) => {
    onSavingChange?.(true);
    try {
      await save(values);
    } finally {
      onSavingChange?.(false);
    }
  };

  const isSaving = isCreating || isUpdating || isUpdatingMemberships;

  return (
    <>
      <ModalBody>
        {notice}
        {skill?.readiness?.ready === false && (
          <NotReadyAlert
            title={t("agentic.skill.notReadyTitle")}
            body={
              needsFrontmatter
                ? t("agentic.skill.notReadySaveAddsFrontmatter")
                : t("agentic.skill.notReadyBody")
            }
            message={skill.readiness.message}
          />
        )}
        <Form id={FORM_ID} onSubmit={handleSubmit(onSubmit)}>
          <FormSection title={t("terms.general")}>
            <HookFormPFTextInput
              control={control}
              name="name"
              label={t("terms.name")}
              fieldId="skill-name"
              isRequired
            />
            <HookFormPFTextArea
              control={control}
              name="description"
              label={t("terms.description")}
              fieldId="skill-description"
              rows={2}
              resizeOrientation="vertical"
            />
            <FormGroup
              role="radiogroup"
              isStack
              fieldId="skill-load-policy"
              label={t("agentic.skill.loadPolicy.label")}
            >
              {LOAD_POLICIES.map((policy) => (
                <Radio
                  key={policy}
                  id={`skill-load-policy-${policy}`}
                  name="skill-load-policy"
                  label={t(`agentic.skill.loadPolicy.${policy}`)}
                  description={t(
                    `agentic.skill.loadPolicy.${policy}Description`
                  )}
                  isChecked={selectedLoadPolicy === policy}
                  onChange={() =>
                    setValue("loadPolicy", policy, {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                />
              ))}
            </FormGroup>
          </FormSection>

          <SkillSourceFields control={control} />

          {/* Always visible on create and edit. */}
          <FormSection title={t("agentic.skill.usage")}>
            {/* Agents, then skill collections: both decide what a stage's
                agent gets; then the context owners. */}
            <AgentAttachmentField
              control={control}
              skill={skill}
              isUnavailable={isAttachmentsUnknown}
              isAgentsUnavailable={isAgentsUnavailable}
            />
            <HookFormPFGroupController
              control={control}
              name="skillCollections"
              label={t(
                "agentic.skill.associationFields.skillCollections.label"
              )}
              fieldId={`${COLLECTIONS_TOGGLE_ID}-input`}
              renderInput={({ field: { value, onChange } }) => (
                <MembershipMultiSelect
                  membership={collections}
                  toggleId={COLLECTIONS_TOGGLE_ID}
                  label={t(
                    "agentic.skill.associationFields.skillCollections.label"
                  )}
                  placeholder={t(
                    "agentic.skill.associationFields.skillCollections.placeholder"
                  )}
                  value={value}
                  onChange={onChange}
                  helperText={{
                    loading: t("agentic.skill.skillCollectionsLoading"),
                    unavailable: t("agentic.skill.skillCollectionsUnavailable"),
                    editable: capabilities.skillExclusions
                      ? t(
                          "agentic.skill.associationFields.skillCollections.helper"
                        )
                      : t(
                          "agentic.skill.associationFields.skillCollections.helperNoExclusions"
                        ),
                    readOnly: t("agentic.skill.skillCollectionsReadOnly"),
                  }}
                />
              )}
            />
            {capabilities.hubScopeSkills && (
              <HubScopeAttachmentFields
                control={control}
                skill={skill}
                isUnavailable={isAttachmentsUnknown}
                isAgentsUnavailable={isAgentsUnavailable}
              />
            )}
          </FormSection>
        </Form>
      </ModalBody>
      <ModalFooter>
        <Button
          ref={submitRef}
          type="submit"
          form={FORM_ID}
          variant={ButtonVariant.primary}
          isDisabled={!isValid || (!hasChanges && !needsFrontmatter)}
          // Still focusable while saving, so focus stays in the dialog.
          isAriaDisabled={isSubmitting || isValidating || isSaving}
          isLoading={isSaving || undefined}
        >
          {skill ? t("actions.save") : t("actions.create")}
        </Button>
        <Button
          type="button"
          variant={ButtonVariant.link}
          isDisabled={isSubmitting || isValidating}
          onClick={onClose}
        >
          {t("actions.cancel")}
        </Button>
      </ModalFooter>
    </>
  );
};
