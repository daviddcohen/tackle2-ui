import * as React from "react";
import { yupResolver } from "@hookform/resolvers/yup";
import { AxiosError } from "axios";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { generatePath } from "react-router-dom";
import { array, object, string } from "yup";
import {
  Alert,
  Button,
  Content,
  Form,
  FormHelperText,
  HelperText,
  HelperTextItem,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
} from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import {
  Agent,
  ApplicationRunBlocker,
  Skill,
  agentHasNoModel,
  applicationRunBlocker,
  defaultTargetBranch,
} from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { useHasSomeScopes } from "@app/auth";
import { FilterSelectOptionProps } from "@app/components/FilterToolbar/FilterToolbar";
import { MultiSelect } from "@app/components/FilterToolbar/components/MultiSelect";
import TypeaheadSelect from "@app/components/FilterToolbar/components/TypeaheadSelect";
import {
  HookFormPFGroupController,
  HookFormPFTextArea,
} from "@app/components/HookFormPFFields";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { useLinkComponent } from "@app/hooks/useLinkComponent";
import {
  useFetchAgents,
  useFetchModels,
  useStartAgentTestRunMutation,
} from "@app/queries/agentic";
import { useFetchApplications } from "@app/queries/applications";
import { useFetchIdentities } from "@app/queries/identities";
import { agenticAgentsWriteScopes } from "@app/scopes";
import { getAxiosErrorMessage } from "@app/utils/utils";

import {
  PICKER_MENU_HEIGHT,
  PICKER_MENU_POPPER,
} from "../../components/picker-menu";
import { useTargetBranchCheck } from "../../components/target-branch";
import { TargetBranchField } from "../../components/target-branch-field";

import {
  includedSkillReasons,
  useAddedSkillsOptions,
} from "./use-added-skills-options";

const MODAL_ID = "agent-test-modal";
const TITLE_ID = `${MODAL_ID}-title`;
const DESCRIPTION_ID = `${MODAL_ID}-description`;
const AGENT_HELPER_ID = "agent-test-agent-helper";
const APPLICATION_HELPER_ID = "agent-test-application-helper";
const ADDED_SKILLS_ID = "agent-test-added-skills";
const ADDED_SKILLS_HELPER_ID = `${ADDED_SKILLS_ID}-input-helper`;
const TARGET_BRANCH_ID = "agent-test-target-branch";

/**
 * What the test starts from: an agent (Agents list, agent page), or a skill
 * to try on an agent the user picks (skill page).
 */
export type AgentTestTarget = { agent: Agent } | { skill: Skill };

interface AgentTestModalProps {
  /** Closed when null. */
  target: AgentTestTarget | null;
  onClose: () => void;
}

interface FormValues {
  agentId: string;
  applicationId: string;
  task: string;
  targetBranch: string;
  addedSkillIds: string[];
}

/** Why a run cannot target the application, in the Run migration plan dialog's words. */
const APPLICATION_BLOCK_REASONS: Record<ApplicationRunBlocker["kind"], string> =
  {
    noRepository: "agentic.execution.preflightReason.noRepository",
    unsupportedRepository:
      "agentic.execution.preflightReason.unsupportedRepository",
    noCredential: "agentic.execution.preflightReason.noCredential",
  };

const targetKey = (target: AgentTestTarget) =>
  "agent" in target ? `agent-${target.agent.id}` : `skill-${target.skill.id}`;

/** A link to `to` in a toast, which keeps the element it is given. */
const ToastLink: React.FC<{ to: string; children: React.ReactNode }> = ({
  to,
  children,
}) => {
  const link = useLinkComponent(to);
  return (
    <Button variant="link" isInline component={link}>
      {children}
    </Button>
  );
};

/**
 * The form lives in a child keyed by the target, so each opening (and each
 * agent or skill) starts from a fresh form instead of the previous input.
 */
export const AgentTestModal: React.FC<AgentTestModalProps> = ({
  target,
  onClose,
}) => (
  <Modal
    id={MODAL_ID}
    isOpen={target != null}
    onClose={onClose}
    variant="medium"
    aria-labelledby={TITLE_ID}
    aria-describedby={DESCRIPTION_ID}
  >
    {target != null && (
      <AgentTestModalContent
        key={targetKey(target)}
        target={target}
        onClose={onClose}
      />
    )}
  </Modal>
);

const AgentTestModalContent: React.FC<{
  target: AgentTestTarget;
  onClose: () => void;
}> = ({ target, onClose }) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const targetSkill = "skill" in target ? target.skill : undefined;
  const isSkillMode = targetSkill != null;

  // Added skills only where a test run can take them.
  const hasAddedSkills = capabilities.agentTestRunAddedSkills;

  const {
    data: applications,
    isLoading: isLoadingApplications,
    error: applicationsError,
  } = useFetchApplications();
  // A failed refresh keeps the applications already listed.
  const isApplicationsUnavailable =
    applicationsError != null && applications.length === 0;
  const {
    agents,
    isLoading: isLoadingAgents,
    fetchError: agentsError,
  } = useFetchAgents({ enabled: isSkillMode });

  const schema = object({
    agentId: isSkillMode
      ? string().required(t("agentic.agent.testAgentRequired"))
      : string(),
    applicationId: string().required(
      t("agentic.agent.testApplicationRequired")
    ),
    task: string().trim().required(t("agentic.agent.testTaskRequired")),
    targetBranch: string()
      .trim()
      .required(t("agentic.execution.targetBranchRequired")),
    addedSkillIds: array(string().required()).required(),
  });
  const {
    control,
    handleSubmit,
    setValue,
    formState: { isValid, isSubmitting },
  } = useForm<FormValues>({
    defaultValues: {
      agentId: "",
      applicationId: "",
      task: "",
      // A fresh branch, as the Run migration plan dialog proposes: the
      // harness pushes the agent's commits to it, so a test run never
      // reuses a pushed branch.
      targetBranch: defaultTargetBranch(),
      addedSkillIds: targetSkill != null ? [targetSkill.id] : [],
    },
    mode: "onChange",
    resolver: yupResolver(schema),
  });
  const agentId = useWatch({ control, name: "agentId" });
  const addedSkillIds = useWatch({ control, name: "addedSkillIds" });
  const applicationId = useWatch({ control, name: "applicationId" });
  const targetBranch = useWatch({ control, name: "targetBranch" });

  const agent =
    "agent" in target
      ? target.agent
      : agents.find((candidate) => candidate.id === agentId);
  // A test run needs a model: the agent's own, else the organization default.
  // While the models load or fail, the default is not known to be missing.
  const { models, isSuccess: hasModels } = useFetchModels({
    enabled:
      capabilities.defaultModel && agent != null && agentHasNoModel(agent),
  });
  const mayUseDefaultModel =
    capabilities.defaultModel &&
    (!hasModels || models.some((model) => model.isOrganizationDefault));
  const hasNoModel =
    agent != null && agentHasNoModel(agent) && !mayUseDefaultModel;
  // A run of an Agent the Hub reports not Ready waits without starting.
  const isNotReady = agent?.readiness?.ready === false;
  // The fix the no-model alert offers: Edit only where the Agents list and
  // the agent page offer it (the agents write scope, and not an Agent the
  // operator manages); otherwise who can give the test run a model.
  const canManageAgents = useHasSomeScopes(agenticAgentsWriteScopes);
  const noModelHelp =
    canManageAgents && !agent?.operatorManaged
      ? t("agentic.agent.testNoModelHelp")
      : capabilities.defaultModel
        ? t("agentic.agent.testNoModelHelpDefault")
        : t("agentic.agent.testNoModelHelpAdmin");
  const {
    options: skillOptions,
    isSelectable,
    includedReasons,
    knownCollections,
    isLoading: isSkillsLoading,
    isUnavailable: isSkillsUnavailable,
    hasNoSkills,
    isCollectionsUnavailable,
  } = useAddedSkillsOptions(agent, targetSkill, { enabled: hasAddedSkills });
  const isAddedSkillsDisabled =
    isSkillsLoading || isSkillsUnavailable || hasNoSkills;
  // A skill the chosen agent already has is hidden from the selection (its
  // option says why) but kept in the form, so choosing another agent that
  // lacks it brings it back.
  const selectedSkillIds = addedSkillIds.filter(isSelectable);

  const agentOptions = React.useMemo<FilterSelectOptionProps[]>(
    () =>
      targetSkill == null
        ? []
        : [...agents]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((candidate) => ({
              value: candidate.id,
              label: candidate.name,
              optionProps: includedSkillReasons(
                candidate,
                knownCollections,
                t
              ).has(targetSkill.id)
                ? {
                    description: t("agentic.agent.testAgentHasSkill", {
                      skill: targetSkill.name,
                    }),
                  }
                : undefined,
            })),
    [agents, knownCollections, targetSkill, t]
  );

  // The branch must not be the chosen application's source branch.
  const selectedApplication = applications.find(
    (application) => String(application.id) === applicationId
  );
  const branchCheck = useTargetBranchCheck(
    targetBranch,
    selectedApplication != null ? [selectedApplication] : []
  );
  // A test run clones the application and pushes to the target branch, so
  // it fails as a plan run does without a Git repository or a credential to
  // push with: the Run migration plan dialog's check. Start waits for the
  // Hub's credentials; when they cannot be read, only a linked one counts,
  // and none is not reported.
  const {
    identities,
    isSuccess: hasIdentities,
    isFetching: isLoadingIdentities,
  } = useFetchIdentities();
  const applicationBlocker =
    selectedApplication != null
      ? applicationRunBlocker(
          selectedApplication,
          hasIdentities ? identities : undefined
        )
      : undefined;
  const applicationBlockReason =
    applicationBlocker != null
      ? t(APPLICATION_BLOCK_REASONS[applicationBlocker.kind])
      : undefined;

  const applicationOptions: FilterSelectOptionProps[] = applications.map(
    (application) => ({
      value: application.id.toString(),
      label: application.name,
    })
  );

  const startRun = useStartAgentTestRunMutation(
    (run) => {
      // The toast names the new run and opens its page.
      pushNotification({
        title: t("agentic.agent.testRunQueued", { name: run.name }),
        message: (
          <ToastLink
            to={generatePath(DevPaths.agentTestRunDetails, {
              agentId: run.agent.id,
              runId: run.id,
            })}
          >
            {t("agentic.agent.viewTestRun")}
          </ToastLink>
        ),
        variant: "success",
      });
      onClose();
    },
    (error: AxiosError) => {
      pushNotification({
        title: getAxiosErrorMessage(error),
        variant: "danger",
      });
    }
  );

  const submit = (values: FormValues) => {
    if (
      agent == null ||
      hasNoModel ||
      isNotReady ||
      branchCheck.error != null
    ) {
      return;
    }
    const added = hasAddedSkills
      ? values.addedSkillIds.filter(isSelectable)
      : [];
    startRun.mutate({
      agentId: agent.id,
      // The model the dialog runs on: an Agent with several Models runs
      // only on the one named. Without one the default applies.
      ...(!agentHasNoModel(agent) && { modelId: agent.model.id }),
      applicationId: Number(values.applicationId),
      task: values.task.trim(),
      targetBranch: values.targetBranch.trim(),
      ...(added.length > 0 && { addedSkills: added.map((id) => ({ id })) }),
    });
  };

  // From a skill, with an agent that already has it: it adds nothing.
  const isTargetSkillIncluded =
    targetSkill != null && includedReasons.has(targetSkill.id);
  const targetSkillIncludedHelper = isTargetSkillIncluded && (
    <HelperTextItem>
      {t("agentic.agent.testTargetSkillIncluded", {
        agent: agent?.name,
        skill: targetSkill.name,
      })}
    </HelperTextItem>
  );
  const addedSkillsHelper = isSkillsUnavailable ? (
    <>
      <HelperTextItem variant="warning">
        {targetSkill != null && !isTargetSkillIncluded
          ? t("agentic.agent.testAddedSkillsUnavailableSkill", {
              skill: targetSkill.name,
            })
          : t("agentic.agent.testAddedSkillsUnavailable")}
      </HelperTextItem>
      {targetSkillIncludedHelper}
    </>
  ) : isSkillsLoading ? (
    <HelperTextItem>{t("agentic.agent.testAddedSkillsLoading")}</HelperTextItem>
  ) : hasNoSkills ? (
    <HelperTextItem>{t("agentic.agent.testAddedSkillsNone")}</HelperTextItem>
  ) : (
    <>
      <HelperTextItem>{t("agentic.agent.testAddedSkillsHelp")}</HelperTextItem>
      {targetSkillIncludedHelper}
      {isCollectionsUnavailable &&
        (agent?.skillCollections ?? []).length > 0 && (
          <HelperTextItem variant="warning">
            {t("agentic.agent.testAddedSkillsCollectionsUnavailable")}
          </HelperTextItem>
        )}
    </>
  );

  return (
    <>
      <ModalHeader
        labelId={TITLE_ID}
        descriptorId={DESCRIPTION_ID}
        title={t("agentic.agent.test")}
        description={
          targetSkill != null && !isTargetSkillIncluded
            ? t("agentic.agent.testDescriptionSkill", {
                skill: targetSkill.name,
              })
            : t("agentic.agent.testDescription", { agent: agent?.name })
        }
      />
      <ModalBody>
        <Form id="agent-test-form" onSubmit={handleSubmit(submit)}>
          {isSkillMode && (
            <HookFormPFGroupController
              control={control}
              name="agentId"
              label={t("agentic.entity.agent")}
              fieldId="agent-test-agent-select-input"
              isRequired
              renderInput={({ field: { value, onChange } }) => (
                <>
                  <TypeaheadSelect
                    toggleId="agent-test-agent-select"
                    toggleAriaLabel={t("agentic.agent.testAgentSelect")}
                    ariaLabel={t("agentic.entity.agent")}
                    inputAriaLabel={t("agentic.entity.agent")}
                    value={value}
                    options={agentOptions}
                    isDisabled={isLoadingAgents || agentsError != null}
                    maxMenuHeight={PICKER_MENU_HEIGHT}
                    popperProps={PICKER_MENU_POPPER}
                    inputAriaDescribedBy={
                      agentsError != null ? AGENT_HELPER_ID : undefined
                    }
                    onSelect={(selection) => onChange(selection ?? "")}
                    placeholderText={t("agentic.agent.testAgentPlaceholder")}
                  />
                  {agentsError != null && (
                    <FormHelperText id={AGENT_HELPER_ID}>
                      <HelperText>
                        <HelperTextItem variant="error">
                          {t("agentic.agent.testAgentsUnavailable")}
                        </HelperTextItem>
                      </HelperText>
                    </FormHelperText>
                  )}
                </>
              )}
            />
          )}
          {hasNoModel && (
            <Alert
              isInline
              variant="warning"
              component="h2"
              title={t("agentic.agent.testNoModel", { agent: agent.name })}
            >
              {noModelHelp}
            </Alert>
          )}
          {!hasNoModel && isNotReady && (
            <Alert
              isInline
              variant="warning"
              component="h2"
              title={t("agentic.agent.testNotReady", { agent: agent.name })}
            >
              <Content>
                <Content component="p">
                  {t("agentic.agent.testNotReadyHelp")}
                </Content>
                {agent.readiness?.message != null && (
                  <Content component="p">{agent.readiness.message}</Content>
                )}
              </Content>
            </Alert>
          )}
          <HookFormPFGroupController
            control={control}
            name="applicationId"
            label={t("terms.application")}
            fieldId="agent-test-application-select-input"
            isRequired
            renderInput={({ field: { value, onChange } }) => (
              <>
                <TypeaheadSelect
                  toggleId="agent-test-application-select"
                  toggleAriaLabel={t("agentic.agent.testApplicationSelect")}
                  ariaLabel={t("terms.application")}
                  inputAriaLabel={t("terms.application")}
                  value={value}
                  options={applicationOptions}
                  isDisabled={
                    isLoadingApplications || isApplicationsUnavailable
                  }
                  inputAriaDescribedBy={
                    isLoadingApplications ||
                    isApplicationsUnavailable ||
                    applicationBlockReason != null
                      ? APPLICATION_HELPER_ID
                      : undefined
                  }
                  onSelect={(selection) => onChange(selection ?? "")}
                  placeholderText={t(
                    "agentic.agent.testApplicationPlaceholder"
                  )}
                />
                {isLoadingApplications ? (
                  <FormHelperText id={APPLICATION_HELPER_ID}>
                    <HelperText>
                      <HelperTextItem>
                        {t("agentic.agent.testApplicationsLoading")}
                      </HelperTextItem>
                    </HelperText>
                  </FormHelperText>
                ) : isApplicationsUnavailable ? (
                  <FormHelperText id={APPLICATION_HELPER_ID}>
                    <HelperText>
                      <HelperTextItem variant="error">
                        {t("agentic.agent.testApplicationsUnavailable")}
                      </HelperTextItem>
                    </HelperText>
                  </FormHelperText>
                ) : applicationBlockReason != null ? (
                  <FormHelperText id={APPLICATION_HELPER_ID}>
                    <HelperText>
                      <HelperTextItem variant="error">
                        {applicationBlockReason}
                      </HelperTextItem>
                    </HelperText>
                  </FormHelperText>
                ) : null}
              </>
            )}
          />
          <HookFormPFTextArea
            control={control}
            name="task"
            label={t("agentic.agent.testTask")}
            fieldId="agent-test-task"
            helperText={t("agentic.agent.testTaskHelp")}
            rows={4}
            resizeOrientation="vertical"
            isRequired
          />
          <TargetBranchField
            control={control}
            name="targetBranch"
            fieldId={TARGET_BRANCH_ID}
            check={branchCheck}
          />
          {hasAddedSkills && (
            <HookFormPFGroupController
              control={control}
              name="addedSkillIds"
              label={t("agentic.agent.testAddedSkills")}
              fieldId={`${ADDED_SKILLS_ID}-input`}
              renderInput={() => (
                <>
                  <MultiSelect
                    toggleId={ADDED_SKILLS_ID}
                    toggleAriaLabel={t("agentic.agent.selectSkills")}
                    ariaLabel={t("agentic.agent.testAddedSkills")}
                    placeholderText={t("agentic.agent.selectSkills")}
                    options={skillOptions}
                    values={selectedSkillIds}
                    isDisabled={isAddedSkillsDisabled}
                    hasCheckbox
                    hasBadge
                    hasChips
                    maxMenuHeight={PICKER_MENU_HEIGHT}
                    popperProps={PICKER_MENU_POPPER}
                    inputAriaLabel={t("agentic.agent.testAddedSkills")}
                    inputAriaDescribedBy={ADDED_SKILLS_HELPER_ID}
                    onSelect={(selection) => {
                      if (
                        selection == null ||
                        isAddedSkillsDisabled ||
                        !isSelectable(selection)
                      ) {
                        return;
                      }
                      setValue(
                        "addedSkillIds",
                        addedSkillIds.includes(selection)
                          ? addedSkillIds.filter((id) => id !== selection)
                          : [...addedSkillIds, selection],
                        { shouldDirty: true, shouldValidate: true }
                      );
                    }}
                    onClear={() => {
                      if (isAddedSkillsDisabled) return;
                      setValue("addedSkillIds", [], {
                        shouldDirty: true,
                        shouldValidate: true,
                      });
                    }}
                  />
                  {/* Own helper: it has a warning variant and a second line. */}
                  <FormHelperText id={ADDED_SKILLS_HELPER_ID}>
                    <HelperText>{addedSkillsHelper}</HelperText>
                  </FormHelperText>
                </>
              )}
            />
          )}
        </Form>
      </ModalBody>
      <ModalFooter>
        <Button
          type="submit"
          form="agent-test-form"
          variant="primary"
          isDisabled={
            agent == null ||
            hasNoModel ||
            isNotReady ||
            isLoadingIdentities ||
            applicationBlocker != null ||
            !isValid ||
            branchCheck.error != null ||
            branchCheck.isPending ||
            isSubmitting ||
            startRun.isPending
          }
          isLoading={startRun.isPending}
        >
          {t("agentic.agent.startTest")}
        </Button>
        <Button variant="link" onClick={onClose}>
          {t("actions.cancel")}
        </Button>
      </ModalFooter>
    </>
  );
};
