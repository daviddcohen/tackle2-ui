import * as React from "react";
import { yupResolver } from "@hookform/resolvers/yup";
import { AxiosError } from "axios";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { array, object, string } from "yup";
import {
  Alert,
  Button,
  ButtonVariant,
  Form,
  ModalBody,
  ModalFooter,
  Skeleton,
} from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";

import {
  SkillCollection,
  SkillCollectionRequest,
  toResourceName,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { agenticErrorReason } from "@app/agentic/errors";
import { useHasSomeScopes } from "@app/auth";
import { FilterSelectOptionProps } from "@app/components/FilterToolbar/FilterToolbar";
import { MultiSelect } from "@app/components/FilterToolbar/components/MultiSelect";
import {
  HookFormPFGroupController,
  HookFormPFTextArea,
  HookFormPFTextInput,
} from "@app/components/HookFormPFFields";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { FormModal } from "@app/pages/agentic/components/form-modal";
import {
  PICKER_MENU_HEIGHT,
  PICKER_MENU_POPPER,
} from "@app/pages/agentic/components/picker-menu";
import { saveFieldError } from "@app/pages/agentic/components/save-field-error";
import {
  useCreateSkillCollectionMutation,
  useFetchAgentSkillUses,
  useFetchAgents,
  useFetchSkillCollections,
  useFetchSkills,
  useUpdateSkillCollectionAgentsMutation,
  useUpdateSkillCollectionMutation,
} from "@app/queries/agentic";
import { agenticAgentsWriteScopes } from "@app/scopes";
import { duplicateNameCheck, getAxiosErrorMessage } from "@app/utils/utils";

import { countAgentsUsingCollection } from "../skill-usage";

import {
  MembershipMultiSelect,
  useReverseMembershipField,
} from "./membership-field";

const FORM_ID = "skill-collection-form";
const AGENTS_TOGGLE_ID = "skill-collection-agents";

/**
 * The fields a refused save can name. An error on Skills shows under the
 * picker but cannot take focus (the shared MultiSelect takes no ref), so
 * focus stays where the save started.
 */
const SERVER_CHECKED_FIELDS = ["name", "description", "skills"] as const;

interface FormValues {
  name: string;
  description: string;
  skills: string[];
  agents: string[];
}

export interface SkillCollectionFormProps {
  /** The collection to edit; create when null. */
  collection: SkillCollection | null;
  onClose: () => void;
  /** Shown above the form: what an edit changes. */
  notice?: React.ReactNode;
  /** Told when a save starts and ends, so the modal can stay open. */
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

/**
 * How many agents an edit reaches, those the Agents list leaves out too.
 * Until the agents are known it never looks like "not used": a skeleton while
 * they load, a usage-unchecked warning if they fail.
 */
const UsageNotice: React.FC<{ collection: SkillCollection }> = ({
  collection,
}) => {
  const { t } = useTranslation();
  const { agentSkillUses, isLoading } = useFetchAgentSkillUses();
  if (isLoading) {
    return (
      <Skeleton
        width="50%"
        className={spacing.mbLg}
        screenreaderText={t("terms.loading")}
      />
    );
  }
  const count =
    agentSkillUses == null
      ? undefined
      : countAgentsUsingCollection(collection.id, agentSkillUses);
  if (count === 0) return null;
  return (
    <Alert
      variant="warning"
      isInline
      isPlain
      // Below the modal title (h1) in the heading order.
      component="h2"
      title={
        count == null
          ? t("agentic.skillCollection.editUsageUnchecked")
          : t("agentic.skillCollection.editWarning", { count })
      }
      className={spacing.mbLg}
    />
  );
};

/** Create or edit a skill collection, from the list and the collection page. */
export const SkillCollectionModal: React.FC<SkillCollectionModalProps> = ({
  isOpen,
  formKey,
  collection,
  onClose,
}) => {
  const { t } = useTranslation();
  // Escape and the close button wait for the save: the collection and its
  // agents are two writes, and the second must not run out of sight.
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
      description={
        capabilities.skillExclusions
          ? t("agentic.skillCollection.formDescription")
          : t("agentic.skillCollection.formDescriptionNoExclusions")
      }
      onClose={() => {
        if (!isSaving) onClose();
      }}
    >
      <SkillCollectionForm
        collection={collection}
        onClose={onClose}
        onSavingChange={setIsSaving}
        notice={collection != null && <UsageNotice collection={collection} />}
      />
    </FormModal>
  );
};

/** The skill collection modal's body and footer. */
export const SkillCollectionForm: React.FC<SkillCollectionFormProps> = ({
  collection,
  onClose,
  notice,
  onSavingChange,
}) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const submitRef = React.useRef<HTMLButtonElement>(null);
  const { skills } = useFetchSkills();
  const { skillCollections } = useFetchSkillCollections();
  const {
    agents,
    isLoading: isLoadingAgents,
    isFetching: isFetchingAgents,
    fetchError: agentsError,
  } = useFetchAgents();
  // Using a collection is stored on each agent, so the Agents field needs
  // agent write access. Without it nothing is sent.
  const canManageAgents = useHasSomeScopes(agenticAgentsWriteScopes);
  // Names the Hub refused as taken: they fail the duplicate check from now on.
  const [takenNames, setTakenNames] = React.useState<string[]>([]);

  const options: FilterSelectOptionProps[] = skills.map((skill) => ({
    value: skill.id,
    label: skill.name,
  }));
  // Entries that name a repository or image are kept on save, and count as
  // the entry the collection needs.
  const entryNames = (collection?.sourceEntries ?? []).map(({ name }) => name);

  const schema = object({
    // The name cannot change once created, so an edit does not validate it.
    name:
      collection != null
        ? string().defined()
        : string()
            .trim()
            .required(t("agentic.skillCollection.validation.nameRequired"))
            .max(120, t("agentic.skillCollection.validation.nameMaximum"))
            // The Hub names the collection from its letters and digits.
            .test(
              "resource-name",
              t("agentic.common.nameNoLetters"),
              (value) => value == null || toResourceName(value) !== ""
            )
            .test(
              "duplicate-name",
              t("agentic.skillCollection.validation.nameDuplicate"),
              (value = "") =>
                duplicateNameCheck(skillCollections, null, value) &&
                !takenNames.includes(value.trim())
            ),
    // Optional: shown and sent only with `entityDescriptions`.
    description: string()
      .trim()
      .max(500, t("agentic.skillCollection.validation.descriptionMaximum")),
    skills: array()
      .of(string().required())
      .min(
        entryNames.length > 0 ? 0 : 1,
        t("agentic.skillCollection.validation.skillsRequired")
      )
      .defined(),
    agents: array().of(string().required()).defined(),
  });

  const {
    control,
    handleSubmit,
    setValue,
    setError,
    getFieldState,
    resetField,
    formState: { dirtyFields, isValid, isSubmitting },
  } = useForm<FormValues>({
    defaultValues: {
      name: collection?.name ?? "",
      description: collection?.description ?? "",
      skills: collection?.skills.map((s) => s.id) ?? [],
      // The agents that use the collection, once read (`onKnown`).
      agents: [],
    },
    mode: "all",
    resolver: yupResolver(schema),
  });

  // The operator reconciles managed agents, so they cannot be changed here.
  const agentsField = useReverseMembershipField({
    holders: agents,
    isLoading: isLoadingAgents,
    isFetching: isFetchingAgents,
    error: agentsError,
    holds: (agent) =>
      collection != null &&
      (agent.skillCollections ?? []).some(({ id }) => id === collection.id),
    canManage: canManageAgents,
    lockOf: (agent) =>
      agent.operatorManaged ? "managedByKonveyor" : undefined,
    locks: [
      {
        id: "managedByKonveyor",
        description: t("agentic.common.managedByKonveyor"),
        helper: (names) =>
          t("agentic.skillCollection.agentsLocked", {
            count: names.length,
            names,
          }),
      },
    ],
    onKnown: (initial) => resetField("agents", { defaultValue: initial }),
  });

  const selectedSkills = useWatch({ control, name: "skills" });
  const selectedAgents = useWatch({ control, name: "agents" });
  // Save turns on for what the submit writes: a picker that is back to its
  // starting set in another order is no change.
  const hasChanges =
    Object.keys(dirtyFields).some((name) => name !== "agents") ||
    agentsField.isChanged(selectedAgents);

  const fieldErrorOf = (error: unknown) =>
    saveFieldError(
      error,
      capabilities.entityDescriptions
        ? SERVER_CHECKED_FIELDS
        : SERVER_CHECKED_FIELDS.filter((name) => name !== "description"),
      { name: t("agentic.skillCollection.validation.nameDuplicate") }
    );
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
  const { mutateAsync: updateAgents, isPending: isUpdatingAgents } =
    useUpdateSkillCollectionAgentsMutation(onWritten, (error) =>
      pushNotification({
        title: t("agentic.skillCollection.agentsSaveFailed"),
        message: t(
          collection
            ? "agentic.skillCollection.agentsSaveFailedUpdated"
            : "agentic.skillCollection.agentsSaveFailedCreated",
          { reason: getAxiosErrorMessage(error) }
        ),
        variant: "warning",
      })
    );

  const save = async (values: FormValues) => {
    const payload: SkillCollectionRequest = {
      name: values.name.trim(),
      // Without `entityDescriptions` the field is hidden: the collection
      // keeps what it has.
      description: capabilities.entityDescriptions
        ? values.description.trim()
        : (collection?.description ?? ""),
      skills: values.skills.map((id) => ({ id })),
    };
    // The collection must exist before agents can use it: write it first,
    // then the agents if they changed. A new collection is checked against
    // its agents before it is created.
    // When only the agents changed, the collection is not rewritten.
    const agentsToWrite = agentsField.isChanged(values.agents)
      ? values.agents.map((id) => ({ id }))
      : undefined;
    const isCollectionChanged = (
      ["name", "description", "skills"] as const
    ).some((name) => getFieldState(name).isDirty);
    let collectionId: string;
    try {
      if (collection) {
        if (isCollectionChanged) {
          await updateCollection({ id: collection.id, ...payload });
        }
        collectionId = collection.id;
      } else {
        collectionId = (
          await createCollection({ ...payload, agents: agentsToWrite })
        ).id;
      }
    } catch (error) {
      // The modal stays open to retry; the hook showed any other failure.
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

    if (agentsToWrite != null) {
      try {
        await updateAgents({
          collectionId,
          agents: agentsToWrite,
          isNew: collection == null,
        });
      } catch {
        // The collection is saved and the hook showed a warning. Close
        // anyway: a retry from a create form would create a second one.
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
        {notice}
        <Form id={FORM_ID} onSubmit={handleSubmit(onSubmit)}>
          <HookFormPFTextInput
            control={control}
            name="name"
            label={t("terms.name")}
            fieldId="skill-collection-name"
            isRequired
            // The Hub keeps a resource's name: it is set at create.
            isDisabled={collection != null}
            helperText={
              collection != null ? t("agentic.common.nameReadOnly") : undefined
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
          <HookFormPFGroupController
            control={control}
            name="skills"
            label={t("agentic.skillCollection.members")}
            fieldId="skill-collection-skills"
            helperText={
              entryNames.length > 0
                ? t("agentic.skillCollection.skillsHelperEntries", {
                    count: entryNames.length,
                    names: entryNames,
                  })
                : t("agentic.skillCollection.skillsHelper")
            }
            isRequired={entryNames.length === 0}
            renderInput={() => (
              <MultiSelect
                toggleId="skill-collection-skills-select"
                toggleAriaLabel={t("agentic.skillCollection.selectSkills")}
                ariaLabel={t("agentic.skillCollection.members")}
                inputAriaLabel={t("agentic.skillCollection.members")}
                inputAriaDescribedBy="skill-collection-skills-helper"
                maxMenuHeight={PICKER_MENU_HEIGHT}
                popperProps={PICKER_MENU_POPPER}
                values={selectedSkills}
                options={options}
                hasCheckbox
                hasBadge
                hasChips
                onSelect={(selection) => {
                  if (!selection) return;
                  setValue(
                    "skills",
                    selectedSkills.includes(selection)
                      ? selectedSkills.filter((s) => s !== selection)
                      : [...selectedSkills, selection],
                    { shouldDirty: true, shouldValidate: true }
                  );
                }}
                onClear={() =>
                  setValue("skills", [], {
                    shouldDirty: true,
                    shouldValidate: true,
                  })
                }
                placeholderText={t("agentic.skillCollection.selectSkills")}
              />
            )}
          />
          {/* Named like the detail page section; last, after the members. */}
          <HookFormPFGroupController
            control={control}
            name="agents"
            label={t("agentic.skillCollection.agents")}
            fieldId={`${AGENTS_TOGGLE_ID}-input`}
            renderInput={({ field: { value, onChange } }) => (
              <MembershipMultiSelect
                membership={agentsField}
                toggleId={AGENTS_TOGGLE_ID}
                label={t("agentic.skillCollection.agents")}
                placeholder={t("agentic.skillCollection.selectAgents")}
                value={value}
                onChange={onChange}
                helperText={{
                  loading: t("agentic.skillCollection.agentsLoading"),
                  unavailable: t("agentic.skillCollection.agentsUnavailable"),
                  editable: capabilities.skillExclusions
                    ? t("agentic.skillCollection.agentsHelper")
                    : t("agentic.skillCollection.agentsHelperNoExclusions"),
                  readOnly: t("agentic.skill.agentsReadOnly"),
                }}
              />
            )}
          />
        </Form>
      </ModalBody>
      <ModalFooter>
        <Button
          ref={submitRef}
          type="submit"
          form={FORM_ID}
          variant={ButtonVariant.primary}
          isDisabled={!hasChanges || !isValid}
          // Still focusable while saving, so focus stays in the dialog.
          isAriaDisabled={isSaving}
          isLoading={isSaving || undefined}
        >
          {collection ? t("actions.save") : t("actions.create")}
        </Button>
        <Button
          type="button"
          variant={ButtonVariant.link}
          isDisabled={isSaving}
          onClick={onClose}
        >
          {t("actions.cancel")}
        </Button>
      </ModalFooter>
    </>
  );
};
