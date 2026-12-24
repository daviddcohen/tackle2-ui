import * as React from "react";
import { yupResolver } from "@hookform/resolvers/yup";
import { AxiosError } from "axios";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { mixed, object, string } from "yup";
import {
  Alert,
  Form,
  FormSection,
  List,
  ListItem,
  ModalBody,
} from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";

import {
  Skill,
  SkillLoadPolicy,
  SkillRequest,
  SkillSourceType,
  toResourceName,
} from "@app/agentic";
import { editableContent } from "@app/agentic/adapters";
import { capabilities } from "@app/agentic/capabilities";
import { agenticErrorReason } from "@app/agentic/errors";
import {
  SkillAttachmentFailure,
  SkillOwner,
  skillOwnerKey,
} from "@app/api/rest/agentic";
import {
  HookFormPFTextArea,
  HookFormPFTextInput,
} from "@app/components/HookFormPFFields";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { FormModalFooter } from "@app/components/form-modal-footer";
import { saveFieldError } from "@app/pages/agentic/components/save-field-error";
import {
  useChangeSkillAttachmentsMutation,
  useCreateSkillMutation,
  useFetchSkillCollections,
  useFetchSkills,
  useUpdateSkillMutation,
} from "@app/queries/agentic";
import {
  MAX_SKILL_FILE_BYTES,
  SKILL_DESCRIPTION_MAX_LENGTH,
  frontmatterResourceName,
  inlineSkillContentError,
  lacksFrontmatter,
  parseSkillFrontmatter,
  skillBody,
  withSkillFrontmatter,
} from "@app/utils/skills";
import {
  duplicateNameCheck,
  getAxiosErrorMessage,
  hasUrlUserInfo,
  isValidGitUrl,
} from "@app/utils/utils";

import { NotReadyAlert } from "../../components/not-ready-alert";
import {
  failureLines,
  failureReason,
  ownerSummary,
} from "../skill-detail/skill-owners";
import { servedAssociations } from "../skill-usage";

import { LOAD_POLICIES, LoadPolicyField } from "./load-policy-field";
import {
  AgentAndCollectionFields,
  HubScopeAttachmentFields,
} from "./skill-attachment-fields";
import { SkillSourceFields } from "./skill-source-fields";

const FORM_ID = "skill-form";

/** Not the load policy: a radio group shows no field error. */
const SERVER_CHECKED_FIELDS = [
  "name",
  "description",
  "content",
  "repoUrl",
  "repoBranch",
  "repoPath",
  "imageRef",
] as const;

const SOURCE_FIELD = {
  inline: "content",
  git: "repoUrl",
  oci: "imageRef",
} as const satisfies Record<SkillSourceType, keyof SkillFormValues>;

/** The skill loader clones without credentials, so an ssh URL never works. */
const isPublicGitUrl = (url: string) =>
  /^https?:\/\//i.test(url) && isValidGitUrl(url);

/** The controller counts characters, not UTF-16 units. */
const isDescriptionTooLong = (description: string) =>
  Array.from(description.trim()).length > SKILL_DESCRIPTION_MAX_LENGTH;

/** Inline content with the frontmatter the save adds. */
const savedContent = (
  skill: Skill | null,
  {
    name,
    description,
    content,
  }: Pick<SkillFormValues, "name" | "description" | "content">
) =>
  withSkillFrontmatter(content.trim(), {
    name: toResourceName(skill?.id ?? name),
    description: description.trim() || name,
  });

/** What the skill's own associations name; collections name their skills. */
const ownersOf = (skill: Skill | null): SkillOwner[] =>
  (servedAssociations(skill ?? {}) ?? []).map(
    ({ scope, resource }) =>
      ({ type: scope, id: resource.id, name: resource.name }) as SkillOwner
  );

const without = (from: SkillOwner[], other: SkillOwner[]) => {
  const keys = new Set(other.map(skillOwnerKey));
  return from.filter((owner) => !keys.has(skillOwnerKey(owner)));
};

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
}

export interface SkillFormProps {
  /** The skill to edit; create when null. */
  skill: Skill | null;
  onClose: () => void;
  onCreated?: (skill: Skill) => void;
  /** The skill was created, but an attachment failed: the form stays open to retry. */
  onCreatedInPart?: () => void;
  /** Shown above the form: what an edit changes. */
  notice?: React.ReactNode;
  onSavingChange?: (isSaving: boolean) => void;
  /** The file picked with Import skill file. */
  file?: SkillFile;
}

export interface SkillFile {
  name: string;
  content: string;
}

/** The frontmatter's name, else the first heading, else the file's name. */
export const skillNameFromFile = (filename: string, content: string) => {
  const parsed = parseSkillFrontmatter(content);
  if (parsed.ok && parsed.frontmatter.name != null) {
    return parsed.frontmatter.name;
  }
  const heading = skillBody(content)
    .split("\n")
    .find((line) => /^\s*#\s/.test(line));
  if (heading != null) return heading.replace(/^\s*#+\s*/, "").trim();
  return filename.replace(/\.[^.]+$/, "").trim();
};

export const SkillForm: React.FC<SkillFormProps> = ({
  skill: skillToEdit,
  file,
  onClose,
  onCreated,
  onCreatedInPart,
  notice,
  onSavingChange,
}) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const submitRef = React.useRef<HTMLButtonElement>(null);

  // Set when an attachment failed after the create: a retry edits this skill.
  const [created, setCreated] = React.useState<Skill | null>(null);
  const skill = skillToEdit ?? created;

  const { skills } = useFetchSkills();
  // Names the Hub refused as taken: they fail the duplicate check from now on.
  const [takenNames, setTakenNames] = React.useState<string[]>([]);

  // An agent with two skills of one frontmatter name fails at start. The name
  // inside a Git or image skill is not known here.
  const isFrontmatterNameTaken = (name: string | undefined) =>
    name != null &&
    skills.some(
      ({ id, content }) =>
        id !== skill?.id &&
        content != null &&
        frontmatterResourceName(content) === name
    );

  // What the Hub has, and what the user picked: the save writes the difference.
  const [attached, setAttached] = React.useState(() => ownersOf(skillToEdit));
  const [owners, setOwners] = React.useState(attached);
  const [isUnknown] = React.useState(
    skillToEdit != null && skillToEdit.associations == null
  );
  const toAttach = without(owners, attached);
  const toDetach = without(attached, owners);

  // The first read of the collections sets the picks; a later one does not.
  const { skillCollections, isSuccess } = useFetchSkillCollections();
  const [hasReadCollections, setHasReadCollections] = React.useState(
    skillToEdit == null
  );
  // Offline, a read neither loads nor fails.
  const isCollectionsRead = isSuccess || skillCollections.length > 0;
  if (!hasReadCollections && isCollectionsRead) {
    const holders = skillCollections
      .filter(({ skills }) => skills.some(({ id }) => id === skillToEdit?.id))
      .map(({ id, name }): SkillOwner => ({
        type: "skillCollection",
        id,
        name,
      }));
    setHasReadCollections(true);
    setAttached([...attached, ...holders]);
    setOwners([...owners, ...holders]);
  }

  const validationSchema = object().shape({
    name: string()
      .trim()
      .required(t("agentic.skill.validation.nameRequired"))
      .min(3, ({ min }) => t("agentic.common.nameMinimum", { min }))
      .max(120, ({ max }) => t("agentic.common.nameMaximum", { max }))
      // The resource name comes from the frontmatter, else from these letters.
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
          duplicateNameCheck(
            skills.filter(({ id }) => id !== skill?.id),
            skill,
            value
          ) && !takenNames.includes(value.trim())
      )
      .test(
        "frontmatter-name",
        t("agentic.skill.validation.nameDuplicate"),
        (value = "", { parent }) =>
          skill != null ||
          parent.sourceType !== "inline" ||
          !lacksFrontmatter(parent.content) ||
          !isFrontmatterNameTaken(toResourceName(value))
      ),
    description: string()
      .trim()
      .test(
        "description-length",
        t("agentic.common.descriptionMaximum", {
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
          .test(
            "content-size",
            t("agentic.skill.validation.contentMaximum"),
            (_value, { parent }) =>
              new TextEncoder().encode(savedContent(skill, parent)).length <=
              MAX_SKILL_FILE_BYTES
          )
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
          })
          // A skill stored with a taken name stays editable.
          .test(
            "frontmatter-name",
            t("agentic.skill.validation.frontmatterNameDuplicate"),
            (value = "", { parent }) => {
              const name = frontmatterResourceName(
                skill == null ? value : savedContent(skill, parent)
              );
              const storedName =
                skill?.content != null
                  ? frontmatterResourceName(
                      savedContent(skill, { ...skill, content: skill.content })
                    )
                  : undefined;
              return name === storedName || !isFrontmatterNameTaken(name);
            }
          ),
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
          )
          .test(
            "no-user-info",
            t("agentic.common.urlUserInfo"),
            (value) => value == null || !hasUrlUserInfo(value.trim())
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
  });

  const {
    handleSubmit,
    formState: { isSubmitting, isValid, dirtyFields },
    control,
    setValue,
    setError,
    getValues,
    reset,
    trigger,
  } = useForm<SkillFormValues>({
    defaultValues: {
      name: skill?.name ?? "",
      description: skill?.description ?? "",
      loadPolicy: skill?.loadPolicy ?? "skill",
      sourceType: skill?.sourceType ?? "inline",
      content: editableContent(skill),
      repoUrl: skill?.repoUrl ?? "",
      repoBranch: skill?.repoBranch ?? "",
      repoPath: skill?.repoPath ?? "",
      imageRef: skill?.imageRef ?? "",
    },
    resolver: yupResolver(validationSchema),
    mode: "all",
  });

  // The rules of the Name and the Content also read these other fields.
  const [watchedContent, watchedSourceType, watchedName, watchedDescription] =
    useWatch({
      control,
      name: ["content", "sourceType", "name", "description"],
    });
  React.useEffect(() => {
    void trigger(["name", "content"]);
  }, [
    watchedContent,
    watchedSourceType,
    watchedName,
    watchedDescription,
    trigger,
  ]);

  const onFileLoaded = (filename: string, content: string) => {
    const options = { shouldDirty: true, shouldValidate: true };
    if (getValues("name").trim() === "") {
      const name = skillNameFromFile(filename, content);
      if (name !== "") setValue("name", name, options);
    }
    const parsed = parseSkillFrontmatter(content);
    const description = parsed.ok ? parsed.frontmatter.description : undefined;
    if (description != null && getValues("description").trim() === "") {
      setValue("description", description, options);
    }
  };

  const [importedFile] = React.useState(file);
  React.useEffect(() => {
    if (importedFile == null) return;
    setValue("sourceType", "inline", { shouldDirty: true });
    setValue("content", importedFile.content, {
      shouldDirty: true,
      shouldValidate: true,
    });
    onFileLoaded(importedFile.name, importedFile.content);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [importedFile]);

  // A skill made outside the UI can hold values this form refuses: the reason
  // shows as soon as the form opens.
  const [opened] = React.useState(skillToEdit);
  React.useEffect(() => {
    if (opened == null) return;
    const stored = [
      "name",
      "description",
      SOURCE_FIELD[opened.sourceType],
    ] as const;
    stored.forEach((name) =>
      setValue(name, getValues(name), {
        shouldTouch: true,
        shouldValidate: true,
      })
    );
  }, [opened, getValues, setValue]);

  const selectedLoadPolicy = useWatch({ control, name: "loadPolicy" });
  const isSkillChanged = Object.keys(dirtyFields).length > 0;
  const isAttachmentChanged = toAttach.length > 0 || toDetach.length > 0;
  // The controller refuses content without frontmatter. A save adds it, so Save
  // is on without an edit.
  const needsFrontmatter =
    skill?.readiness?.ready === false &&
    skill.sourceType === "inline" &&
    skill.content != null &&
    lacksFrontmatter(skill.content);
  // A skill stored with values this form refuses can still be attached.
  const isSkillToWrite =
    skill == null || isSkillChanged || (needsFrontmatter && isValid);
  const canSave = isSkillToWrite ? isValid : isAttachmentChanged;

  const fieldErrorOf = (error: unknown) => {
    const { sourceType, content } = getValues();
    // An inline skill is named after its frontmatter name.
    const isNamedByContent =
      sourceType === "inline" &&
      frontmatterResourceName(content.trim()) != null;
    return saveFieldError(
      error,
      SERVER_CHECKED_FIELDS,
      isNamedByContent
        ? {
            field: "content",
            message: t("agentic.skill.validation.frontmatterNameDuplicate"),
          }
        : {
            field: "name",
            message: t("agentic.skill.validation.nameDuplicate"),
          }
    );
  };
  const notifyError = (title: string) => (error: AxiosError) => {
    // A failure about one field is shown on that field instead.
    if (fieldErrorOf(error) != null) return;
    pushNotification({
      title,
      message: getAxiosErrorMessage(error),
      variant: "danger",
    });
  };
  // The submit handler shows the success toast.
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
  const { mutateAsync: changeAttachments, isPending: isAttaching } =
    useChangeSkillAttachmentsMutation();

  // The alert is above the form, so it is scrolled into view.
  const [failures, setFailures] = React.useState<SkillAttachmentFailure[]>([]);
  const failuresRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (failures.length === 0) return;
    failuresRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [failures]);
  const failureAlerts = [
    { key: "agentic.skillAttach.attachFailed", pending: toAttach },
    { key: "agentic.skillAttach.detachFailed", pending: toDetach },
  ].flatMap(({ key, pending }) => {
    const pendingKeys = new Set(pending.map(skillOwnerKey));
    const unsaved = failures.filter(({ owner }) =>
      pendingKeys.has(skillOwnerKey(owner))
    );
    if (unsaved.length === 0) return [];
    return [
      {
        title: t(key, {
          owners: ownerSummary(
            t,
            unsaved.map(({ owner }) => owner)
          ),
        }),
        lines:
          unsaved.length === 1
            ? unsaved.map((failure) => failureReason(t, failure))
            : failureLines(t, unsaved),
      },
    ];
  });

  /** False when some were not written. */
  const saveAttachments = async (skillId: string): Promise<boolean> => {
    if (!isAttachmentChanged) return true;
    const { failed } = await changeAttachments({
      skillId,
      attach: toAttach,
      detach: toDetach,
    });
    if (failed.length === 0) return true;

    const ownersIn = (failures: SkillAttachmentFailure[]) =>
      failures.map(({ owner }) => owner);
    const notAttached = failed.filter(({ owner }) => toAttach.includes(owner));
    const notDetached = failed.filter(({ owner }) => toDetach.includes(owner));
    // The next Save tries only what failed.
    setAttached([
      ...without(owners, ownersIn(notAttached)),
      ...ownersIn(notDetached),
    ]);
    setFailures(failed);
    return false;
  };

  const toRequest = (values: SkillFormValues): SkillRequest => {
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
    };
  };

  const save = async (values: SkillFormValues) => {
    const payload = toRequest(values);
    let saved: Skill;
    try {
      if (skill == null) {
        saved = await createSkill(payload);
      } else {
        if (isSkillToWrite) {
          // Only what the user changed, so that another user's changes stay. A
          // source type and its fields belong together.
          const { name, description, loadPolicy, ...source } = payload;
          const isSourceChanged = Object.keys(source).some(
            (field) => field in dirtyFields
          );
          await updateSkill({
            id: skill.id,
            ...(dirtyFields.name && { name }),
            ...(dirtyFields.description && { description }),
            ...(dirtyFields.loadPolicy && { loadPolicy }),
            ...(isSourceChanged && source),
          });
        }
        saved = skill;
      }
    } catch (error) {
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

    const notifySaved = () =>
      pushNotification({
        title: skill ? t("agentic.skill.updated") : t("agentic.skill.created"),
        variant: "success",
      });
    if (!(await saveAttachments(saved.id))) {
      if (skill == null) {
        setCreated(saved);
        onCreatedInPart?.();
      }
      if (isSkillToWrite) {
        notifySaved();
        // What was just written is the start of the next Save.
        reset(values, { keepValues: true, keepTouched: true });
      }
      submitRef.current?.focus();
      return;
    }
    notifySaved();
    onClose();
    if (skillToEdit == null) onCreated?.(saved);
  };

  const onSubmit = async (values: SkillFormValues) => {
    onSavingChange?.(true);
    setFailures([]);
    try {
      await save(values);
    } finally {
      onSavingChange?.(false);
    }
  };

  // `handleSubmit` would check every field.
  const submitAttachments = (event: React.FormEvent) => {
    event.preventDefault();
    void onSubmit(getValues());
  };

  const isSaving = isSubmitting || isCreating || isUpdating || isAttaching;

  return (
    <>
      <ModalBody>
        {failureAlerts.length > 0 && (
          <div ref={failuresRef}>
            {failureAlerts.map(({ title, lines }) => (
              <Alert
                key={title}
                isInline
                isLiveRegion
                variant="warning"
                component="h2"
                title={title}
                className={spacing.mbLg}
              >
                <List isPlain>
                  {lines.map((line) => (
                    <ListItem key={line}>{line}</ListItem>
                  ))}
                </List>
              </Alert>
            ))}
          </div>
        )}
        {notice}
        {skill?.readiness?.ready === false && (
          <NotReadyAlert
            title={t("agentic.skill.notReadyTitle")}
            message={skill.readiness.message}
            action={
              needsFrontmatter && (isSkillToWrite || !isAttachmentChanged)
                ? t("agentic.skill.notReadySaveAddsFrontmatter")
                : undefined
            }
          />
        )}
        <Form
          id={FORM_ID}
          onSubmit={isSkillToWrite ? handleSubmit(onSubmit) : submitAttachments}
        >
          <FormSection title={t("terms.general")} titleElement="h2">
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
            <LoadPolicyField
              value={selectedLoadPolicy}
              onChange={(policy) =>
                setValue("loadPolicy", policy, {
                  shouldDirty: true,
                  shouldValidate: true,
                })
              }
            />
          </FormSection>

          <SkillSourceFields
            control={control}
            initialFilename={file?.name}
            onFileLoaded={onFileLoaded}
          />

          <FormSection title={t("agentic.skill.usage")} titleElement="h2">
            <AgentAndCollectionFields
              skillId={skill?.id}
              owners={owners}
              onChange={setOwners}
              isUnknown={isUnknown}
              isLoadingCollections={!hasReadCollections}
            />
            {capabilities.hubScopeSkills && (
              <HubScopeAttachmentFields
                owners={owners}
                onChange={setOwners}
                isUnknown={isUnknown}
              />
            )}
          </FormSection>
        </Form>
      </ModalBody>
      <FormModalFooter
        formId={FORM_ID}
        submitLabel={skill ? undefined : t("actions.create")}
        submitRef={submitRef}
        canSubmit={canSave}
        isSaving={isSaving}
        onCancel={onClose}
      />
    </>
  );
};
