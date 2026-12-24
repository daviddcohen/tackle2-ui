import * as React from "react";
import { yupResolver } from "@hookform/resolvers/yup";
import { AxiosError } from "axios";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { array, object, string } from "yup";
import {
  Alert,
  Form,
  FormGroup,
  List,
  ListItem,
  ModalBody,
  ToggleGroup,
  ToggleGroupItem,
} from "@patternfly/react-core";

import { SkillCollection, SkillLoadPolicy, toResourceName } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { agenticErrorReason } from "@app/agentic/errors";
import { OwnerWritesError, RefusedError } from "@app/api/rest/agentic";
import { useHasSomeScopes } from "@app/auth";
import {
  HookFormPFGroupController,
  HookFormPFTextArea,
  HookFormPFTextInput,
} from "@app/components/HookFormPFFields";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { FormModalFooter } from "@app/components/form-modal-footer";
import { FormModal } from "@app/pages/agentic/components/form-modal";
import {
  changesOf,
  withSavedOptions,
} from "@app/pages/agentic/components/picker-menu";
import { PickerMultiSelect } from "@app/pages/agentic/components/picker-multi-select";
import { saveFieldError } from "@app/pages/agentic/components/save-field-error";
import {
  useCreateSkillCollectionMutation,
  useFetchAgentUses,
  useFetchAgents,
  useFetchSkillCollections,
  useFetchSkills,
  useUpdateSkillCollectionAgentsMutation,
  useUpdateSkillCollectionMutation,
} from "@app/queries/agentic";
import { agenticAgentsWriteScopes } from "@app/scopes";
import { duplicateNameCheck, getAxiosErrorMessage } from "@app/utils/utils";

import {
  failureLines,
  failureReason,
  namedList,
} from "../skill-detail/skill-owners";
import { generatedSkillsInUse } from "../skill-usage";

import { LoadPolicyField } from "./load-policy-field";
import { OwnerMultiSelect } from "./owner-multi-select";

const FORM_ID = "skill-collection-form";
const AGENTS_TOGGLE_ID = "skill-collection-agents";

const SERVER_CHECKED_FIELDS = ["name", "description", "skills"] as const;

interface FormValues {
  name: string;
  description: string;
  source: "skills" | "image";
  skills: string[];
  image: string;
  loadPolicy: SkillLoadPolicy;
}

export interface SkillCollectionFormProps {
  /** The collection to edit; create when null. */
  collection: SkillCollection | null;
  onClose: () => void;
  onSavingChange?: (isSaving: boolean) => void;
}

export interface SkillCollectionModalProps {
  isOpen: boolean;
  /** Changes on every opening, so each one mounts a fresh form (`useFormModalState`). */
  formKey: React.Key;
  /** The collection to edit; create when null. */
  collection: SkillCollection | null;
  onClose: () => void;
}

export const SkillCollectionModal: React.FC<SkillCollectionModalProps> = ({
  isOpen,
  formKey,
  collection,
  onClose,
}) => {
  const { t } = useTranslation();
  // The collection and its agents are two writes: the dialog stays for both.
  const [isSaving, setIsSaving] = React.useState(false);
  return (
    <FormModal
      id="skill-collection-modal"
      isOpen={isOpen}
      formKey={formKey}
      title={
        collection
          ? t("agentic.skillCollection.edit")
          : t("agentic.skillCollection.create")
      }
      onClose={() => {
        if (!isSaving) onClose();
      }}
    >
      <SkillCollectionForm
        collection={collection}
        onClose={onClose}
        onSavingChange={setIsSaving}
      />
    </FormModal>
  );
};

export const SkillCollectionForm: React.FC<SkillCollectionFormProps> = ({
  collection,
  onClose,
  onSavingChange,
}) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const submitRef = React.useRef<HTMLButtonElement>(null);
  const { skills, fetchError: skillsError } = useFetchSkills();
  const { skillCollections } = useFetchSkillCollections();
  const {
    agents: listedAgents,
    isSuccess: hasReadAgents,
    isFetching: isFetchingAgents,
    fetchError: agentsError,
  } = useFetchAgents();
  // Each agent stores the collections it uses.
  const canManageAgents = useHasSomeScopes(agenticAgentsWriteScopes);
  // Names the Hub refused as taken: they fail the duplicate check from now on.
  const [takenNames, setTakenNames] = React.useState<string[]>([]);

  const options = withSavedOptions(
    skills.map((skill) => ({ value: skill.id, label: skill.name })),
    collection?.skills ?? []
  );
  // Entries that name a repository or image are kept on save.
  const entryNames = (collection?.sourceEntries ?? []).map(({ name }) => name);

  const isNameLocked = collection != null && !capabilities.entityDescriptions;
  const schema = object({
    name: isNameLocked
      ? string().defined()
      : string()
          .trim()
          .required(t("agentic.skillCollection.validation.nameRequired"))
          .max(120, ({ max }) => t("agentic.common.nameMaximum", { max }))
          // Create makes the resource name from these letters; a rename keeps it.
          .test(
            "resource-name",
            t("agentic.common.nameNoLetters"),
            (value) =>
              collection != null ||
              value == null ||
              toResourceName(value) !== ""
          )
          .test(
            "duplicate-name",
            t("agentic.skillCollection.validation.nameDuplicate"),
            (value = "") =>
              duplicateNameCheck(skillCollections, collection ?? null, value) &&
              !takenNames.includes(value.trim())
          ),
    description: string()
      .trim()
      .max(500, ({ max }) => t("agentic.common.descriptionMaximum", { max })),
    skills: array()
      .of(string().required())
      .defined()
      .when("source", {
        is: "skills",
        then: (schema) =>
          schema.min(
            entryNames.length > 0 ? 0 : 1,
            t("agentic.skillCollection.validation.skillsRequired")
          ),
      }),
    image: string().when("source", {
      is: "image",
      then: (schema) =>
        schema
          .trim()
          .required(t("agentic.skillCollection.validation.imageRequired")),
    }),
  });

  // The page can read the collection again while the form is open.
  const [initialSkills] = React.useState(
    () => collection?.skills.map(({ id }) => id) ?? []
  );
  const {
    control,
    handleSubmit,
    setValue,
    setError,
    formState: { dirtyFields, isValid, isSubmitting },
  } = useForm<FormValues>({
    defaultValues: {
      name: collection?.name ?? "",
      description: collection?.description ?? "",
      source: collection?.image != null ? "image" : "skills",
      skills: initialSkills,
      image: collection?.image ?? "",
      loadPolicy: collection?.loadPolicy ?? "skill",
    },
    mode: "all",
    resolver: yupResolver(schema),
  });
  const [source, loadPolicy] = useWatch({
    control,
    name: ["source", "loadPolicy"],
  });

  // Another image may lack skills that are in use.
  const { agentUses } = useFetchAgentUses();
  const imageWarning =
    collection != null && dirtyFields.image
      ? generatedSkillsInUse(t, collection, agentUses ?? [], skillCollections)
      : undefined;

  // The save makes the list load again: the field keeps the names it had.
  const [agents, setAgents] = React.useState(listedAgents);
  if (hasReadAgents && agents !== listedAgents) setAgents(listedAgents);

  // The list sets the start once no read of it is running. Later reads change
  // neither the start nor the picks.
  const [initialAgents, setInitialAgents] = React.useState<string[]>();
  const [pickedAgents, setPickedAgents] = React.useState<string[]>();
  if (
    initialAgents == null &&
    hasReadAgents &&
    !isFetchingAgents &&
    agentsError == null
  ) {
    setInitialAgents(
      listedAgents
        .filter(({ skillCollections }) =>
          (skillCollections ?? []).some(({ id }) => id === collection?.id)
        )
        .map(({ id }) => id)
    );
  }
  const selectedAgents = pickedAgents ?? initialAgents ?? [];
  const agentChanges = changesOf(initialAgents ?? [], selectedAgents);
  const areAgentsChanged =
    agentChanges.add.length > 0 || agentChanges.remove.length > 0;
  const lockedAgents = agents.filter(
    ({ id, operatorManaged }) => operatorManaged && initialAgents?.includes(id)
  );

  const isCollectionChanged = Object.keys(dirtyFields).length > 0;

  // A save is refused before the write when it would leave no entry.
  const fieldErrorOf = (error: unknown) =>
    error instanceof RefusedError
      ? { field: "skills" as const, message: failureReason(t, error) }
      : saveFieldError(error, SERVER_CHECKED_FIELDS, {
          field: "name",
          message: t("agentic.skillCollection.validation.nameDuplicate"),
        });
  const failureMessage = (error: AxiosError, lead: string[] = []) => {
    const lines =
      error instanceof OwnerWritesError
        ? [
            ...(error.result.done.length > 0
              ? [
                  t("agentic.skillCollection.agentsSaved", {
                    names: namedList(
                      t,
                      error.result.done.map(({ name }) => name)
                    ),
                  }),
                ]
              : []),
            ...failureLines(t, error.result.failed),
          ]
        : [getAxiosErrorMessage(error)];
    const all = [...lead, ...lines];
    return all.length === 1 ? (
      all[0]
    ) : (
      <List isPlain>
        {all.map((line) => (
          <ListItem key={line}>{line}</ListItem>
        ))}
      </List>
    );
  };
  const notifyError = (title: string) => (error: AxiosError) => {
    // A failure about one field is shown on that field instead.
    if (fieldErrorOf(error) != null) return;
    pushNotification({
      title,
      message: failureMessage(error),
      variant: "danger",
    });
  };
  // The submit handler shows the success toast, after both writes.
  const onWritten = () => undefined;

  const { mutateAsync: createCollection, isPending: isCreating } =
    useCreateSkillCollectionMutation(
      onWritten,
      notifyError(t("agentic.skillCollection.createFailed"))
    );
  const { mutateAsync: updateCollection, isPending: isUpdating } =
    useUpdateSkillCollectionMutation(
      onWritten,
      notifyError(t("agentic.skillCollection.updateFailed"))
    );
  // The write of the agents reads the collection first, so no agent was written.
  const isDeletedSince = (error: unknown) =>
    collection != null && agenticErrorReason(error) === "NotFound";
  const { mutateAsync: updateAgents, isPending: isUpdatingAgents } =
    useUpdateSkillCollectionAgentsMutation(onWritten, (error) => {
      if (isDeletedSince(error)) {
        notifyError(t("agentic.skillCollection.updateFailed"))(error);
        return;
      }
      pushNotification({
        title: t("agentic.skillCollection.agentsSaveFailed"),
        message: failureMessage(error, [
          t(
            collection
              ? "agentic.skillCollection.agentsSaveFailedUpdated"
              : "agentic.skillCollection.agentsSaveFailedCreated"
          ),
        ]),
        variant: "warning",
      });
    });

  const save = async (values: FormValues) => {
    const payload = {
      name: values.name.trim(),
      description: values.description.trim(),
      ...(values.source === "image" && {
        image: values.image.trim(),
        loadPolicy: values.loadPolicy,
      }),
    };
    let collectionId: string;
    try {
      if (collection) {
        if (isCollectionChanged) {
          await updateCollection({
            id: collection.id,
            ...payload,
            skills: changesOf(initialSkills, values.skills),
          });
        }
        collectionId = collection.id;
      } else {
        collectionId = (
          await createCollection({
            ...payload,
            skills: values.skills.map((id) => ({ id })),
            agents: agentChanges.add,
          })
        ).id;
      }
    } catch (error) {
      const fieldError = fieldErrorOf(error);
      if (fieldError == null) {
        submitRef.current?.focus();
        return;
      }
      if (agenticErrorReason(error) === "AlreadyExists") {
        setTakenNames((names) => [...names, payload.name]);
      }
      setError(
        fieldError.field,
        { type: "server", message: fieldError.message },
        { shouldFocus: true }
      );
      return;
    }

    if (areAgentsChanged) {
      try {
        await updateAgents({ collectionId, ...agentChanges });
      } catch (error) {
        if (isDeletedSince(error)) {
          submitRef.current?.focus();
          return;
        }
        // A retry from a create form would create a second collection.
        onClose();
        return;
      }
    }

    pushNotification({
      title: t(
        collection
          ? "agentic.skillCollection.updated"
          : "agentic.skillCollection.created"
      ),
      variant: "success",
    });
    onClose();
  };

  const onSubmit = async (values: FormValues) => {
    onSavingChange?.(true);
    try {
      await save(values);
    } finally {
      onSavingChange?.(false);
    }
  };

  const isSaving = isSubmitting || isCreating || isUpdating || isUpdatingAgents;

  return (
    <>
      <ModalBody>
        <Form id={FORM_ID} onSubmit={handleSubmit(onSubmit)}>
          <HookFormPFTextInput
            control={control}
            name="name"
            label={t("terms.name")}
            fieldId="skill-collection-name"
            isRequired
            isDisabled={isNameLocked}
            helperText={
              isNameLocked ? t("agentic.common.nameReadOnly") : undefined
            }
          />
          {capabilities.entityDescriptions && (
            <HookFormPFTextArea
              control={control}
              name="description"
              label={t("terms.description")}
              fieldId="skill-collection-description"
              rows={2}
              resizeOrientation="vertical"
            />
          )}
          {/* Not on Edit: the controller deletes the skills of a dropped image. */}
          {collection == null && (
            <HookFormPFGroupController
              control={control}
              name="source"
              label={t("agentic.skill.sourceType")}
              fieldId="skill-collection-source"
              formGroupProps={{ role: "group" }}
              renderInput={({ field: { value, onChange } }) => (
                <ToggleGroup>
                  <ToggleGroupItem
                    text={t("agentic.skillCollection.existingSkills")}
                    buttonId="skill-collection-source-skills"
                    isSelected={value === "skills"}
                    onChange={() => onChange("skills")}
                  />
                  <ToggleGroupItem
                    text={t("agentic.skill.sourceTypes.oci")}
                    buttonId="skill-collection-source-image"
                    isSelected={value === "image"}
                    onChange={() => onChange("image")}
                  />
                </ToggleGroup>
              )}
            />
          )}
          {source === "image" ? (
            <>
              <HookFormPFTextInput
                control={control}
                name="image"
                label={t("agentic.skill.imageReference")}
                fieldId="skill-collection-image"
                helperText={t("agentic.skill.imageHelp")}
                isRequired
              />
              {imageWarning != null && (
                <Alert
                  variant="warning"
                  isInline
                  isPlain
                  isLiveRegion
                  component="h2"
                  title={t("agentic.skillCollection.imageChangeDeletes")}
                >
                  {imageWarning}
                </Alert>
              )}
              <LoadPolicyField
                value={loadPolicy}
                onChange={(policy) =>
                  setValue("loadPolicy", policy, {
                    shouldDirty: true,
                    shouldValidate: true,
                  })
                }
              />
            </>
          ) : (
            <HookFormPFGroupController
              control={control}
              name="skills"
              label={t("agentic.skillCollection.members")}
              fieldId="skill-collection-skills"
              helperText={
                entryNames.length > 0
                  ? t("agentic.skillCollection.skillsHelperEntries", {
                      names: entryNames,
                    })
                  : undefined
              }
              isRequired={entryNames.length === 0}
              renderInput={({ field: { value } }) => (
                <PickerMultiSelect
                  toggleId="skill-collection-skills-select"
                  label={t("agentic.skillCollection.members")}
                  placeholder={t("agentic.skillCollection.selectSkills")}
                  inputAriaDescribedBy={
                    entryNames.length > 0
                      ? "skill-collection-skills-helper"
                      : undefined
                  }
                  options={options}
                  unavailableText={
                    skillsError != null && skills.length === 0
                      ? t("agentic.agent.testAddedSkillsUnavailable")
                      : undefined
                  }
                  value={value}
                  onChange={(ids) =>
                    setValue("skills", ids, {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                />
              )}
            />
          )}
          <FormGroup
            label={t("agentic.skillCollection.agents")}
            fieldId={`${AGENTS_TOGGLE_ID}-input`}
          >
            <OwnerMultiSelect
              toggleId={AGENTS_TOGGLE_ID}
              label={t("agentic.skillCollection.agents")}
              placeholder={t("agentic.skillCollection.selectAgents")}
              options={[...agents]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map(({ id, name, operatorManaged }) => ({
                  value: id,
                  label: name,
                  optionProps: operatorManaged
                    ? {
                        isAriaDisabled: true,
                        description: t("agentic.common.managedByKonveyor"),
                      }
                    : undefined,
                }))}
              value={selectedAgents}
              onChange={setPickedAgents}
              lockedValues={lockedAgents.map(({ id }) => id)}
              lockedHelpers={
                lockedAgents.length > 0
                  ? [
                      t("agentic.skillCollection.agentsLocked", {
                        count: lockedAgents.length,
                        names: lockedAgents.map(({ name }) => name),
                      }),
                    ]
                  : []
              }
              isLoading={initialAgents == null && agentsError == null}
              isUnavailable={initialAgents == null && agentsError != null}
              canManage={canManageAgents}
              helperText={{
                unavailable: t("agentic.skillCollection.agentsUnavailable"),
                readOnly: t("agentic.skill.agentsReadOnly"),
              }}
            />
          </FormGroup>
        </Form>
      </ModalBody>
      <FormModalFooter
        formId={FORM_ID}
        submitLabel={collection ? undefined : t("actions.create")}
        submitRef={submitRef}
        canSubmit={(isCollectionChanged || areAgentsChanged) && isValid}
        isSaving={isSaving}
        onCancel={onClose}
      />
    </>
  );
};
