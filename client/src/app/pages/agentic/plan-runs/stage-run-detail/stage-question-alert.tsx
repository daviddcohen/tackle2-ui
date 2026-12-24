import * as React from "react";
import { useTranslation } from "react-i18next";
import { MarkdownContent } from "@patternfly/chatbot";
import {
  ActionGroup,
  Alert,
  Button,
  Form,
  FormGroup,
  Radio,
  Stack,
  StackItem,
  TextArea,
} from "@patternfly/react-core";

import { ElicitationOutcome, ElicitationProperty } from "@app/api/agentic/acp";
import { LiveSessionQuestion } from "@app/queries/agentic";

import { useFocusOnLeave } from "../../components/stage-attention-alert";

/** What the user has typed so far, by field name. */
export type QuestionDraft = Readonly<Record<string, string | undefined>>;

const isBlank = (value?: string) => !value?.trim();

/**
 * The choices of a field, without empty or repeated ones. A field with a choice
 * that is not text has none and takes free text.
 */
const optionsOf = ({ enum: options }: ElicitationProperty): string[] =>
  Array.isArray(options) &&
  options.every((option) => typeof option === "string")
    ? [...new Set(options)].filter((option) => !isBlank(option))
    : [];

const QuestionField: React.FC<{
  label: string;
  options: string[];
  isRequired: boolean;
  value?: string;
  onChange: (value: string) => void;
}> = ({ label, options, isRequired, value = "", onChange }) => {
  const fieldId = React.useId();
  if (options.length > 0) {
    return (
      <FormGroup
        fieldId={fieldId}
        role="radiogroup"
        label={label}
        isRequired={isRequired}
        isStack
      >
        {options.map((option, index) => (
          <Radio
            key={option}
            id={`${fieldId}-${index}`}
            name={fieldId}
            label={option}
            isChecked={value === option}
            onChange={() => onChange(option)}
          />
        ))}
      </FormGroup>
    );
  }
  return (
    <FormGroup fieldId={fieldId} label={label} isRequired={isRequired}>
      <TextArea
        id={fieldId}
        resizeOrientation="vertical"
        isRequired={isRequired}
        value={value}
        onChange={(_event, next) => onChange(next)}
      />
    </FormGroup>
  );
};

/**
 * A question of the agent with its form. The run fails if nobody answers in
 * time, so the alert says that.
 */
export const StageQuestionAlert: React.FC<{
  question: LiveSessionQuestion;
  /**
   * What the user typed, by question id. The page keeps it, because the alert
   * goes away while the connection is down.
   */
  drafts: Map<string, QuestionDraft>;
  onAnswer: (id: string, outcome: ElicitationOutcome) => void;
  onLeave?: () => void;
}> = ({ question, drafts, onAnswer, onLeave }) => {
  const { t } = useTranslation();
  const focusProps = useFocusOnLeave(onLeave);
  const { id, message } = question;
  const { properties, required } = question.requestedSchema;
  const [draft, setDraft] = React.useState<QuestionDraft>(
    () => drafts.get(id) ?? {}
  );
  const change = (name: string, value: string) => {
    const next = { ...draft, [name]: value };
    drafts.set(id, next);
    setDraft(next);
  };
  // MarkdownContent creates new component types on each render, which would
  // take the focus from a link in the text.
  const copyLabel = t("agentic.agentRun.transcript.copyCode");
  const text = React.useMemo(
    () => (
      <MarkdownContent
        content={message}
        // Loading an image could send what the agent read to its address.
        hasNoImages
        // The linked site must not learn this page's address or control its
        // tab.
        linkProps={{ rel: "noopener noreferrer" }}
        codeBlockProps={{ "aria-label": copyLabel }}
      />
    ),
    [message, copyLabel]
  );
  const fields = Object.entries(properties);
  const isComplete = fields.every(
    ([name]) => !required.includes(name) || !isBlank(draft[name])
  );
  const answer = () =>
    onAnswer(id, {
      action: "accept",
      content: Object.fromEntries(
        fields
          .filter(([name]) => !isBlank(draft[name]))
          .map(([name]) => [name, draft[name]])
      ),
    });

  return (
    <Alert
      variant="warning"
      isInline
      isLiveRegion
      component="h2"
      title={t("agentic.stageAttention.liveQuestionTitle")}
      {...focusProps}
    >
      <Stack hasGutter>
        <StackItem>{text}</StackItem>
        <StackItem>{t("agentic.stageAttention.liveQuestionBody")}</StackItem>
        {/* A screen reader announces the question, but not what the user
            types. */}
        <StackItem aria-live="off">
          <Form
            isWidthLimited
            onSubmit={(event) => {
              event.preventDefault();
              if (isComplete) answer();
            }}
          >
            {fields.map(([name, property]) => (
              <QuestionField
                key={name}
                label={property.title || name}
                options={optionsOf(property)}
                isRequired={required.includes(name)}
                value={draft[name]}
                onChange={(value) => change(name, value)}
              />
            ))}
            <ActionGroup>
              <Button type="submit" isDisabled={!isComplete}>
                {t("agentic.stageAttention.answerQuestion")}
              </Button>
              <Button
                variant="secondary"
                onClick={() => onAnswer(id, { action: "decline" })}
              >
                {t("agentic.stageAttention.declineQuestion")}
              </Button>
            </ActionGroup>
          </Form>
        </StackItem>
      </Stack>
    </Alert>
  );
};
