import * as React from "react";
import { yupResolver } from "@hookform/resolvers/yup";
import { AxiosError } from "axios";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { object, string } from "yup";
import {
  Button,
  ButtonVariant,
  FileUpload,
  Form,
  FormGroup,
  FormHelperText,
  HelperText,
  HelperTextItem,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
} from "@patternfly/react-core";

import { SkillRequest, agenticErrorReason, toResourceName } from "@app/agentic";
import { HookFormPFTextInput } from "@app/components/HookFormPFFields";
import { NotificationsContext } from "@app/components/NotificationsContext";
import { saveFieldError } from "@app/pages/agentic/components/save-field-error";
import { useCreateSkillMutation, useFetchSkills } from "@app/queries/agentic";
import {
  frontmatterResourceName,
  inlineSkillContentError,
  parseSkillFrontmatter,
  skillBody,
} from "@app/utils/skills";
import { duplicateNameCheck, getAxiosErrorMessage } from "@app/utils/utils";

const FORM_ID = "import-skill-form";
const TITLE_ID = "import-skill-modal-title";

interface ImportSkillModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface FormValues {
  name: string;
  content: string;
}

/**
 * The first heading after the frontmatter, else the frontmatter `name`, else
 * the file name without its extension. A `#` line inside the frontmatter is a
 * YAML comment, not a heading.
 */
export const parseSkillName = (filename: string, content: string): string => {
  const parsed = parseSkillFrontmatter(content);
  const heading = skillBody(content)
    .split("\n")
    .find((line) => line.trim().startsWith("# "));
  if (heading) {
    return heading.replace(/^\s*#+\s*/, "").trim();
  }
  if (parsed.ok && parsed.frontmatter.name != null) {
    return parsed.frontmatter.name;
  }
  return filename.replace(/\.[^.]+$/, "").trim();
};

/** The frontmatter `description`, which the skill's Description repeats. */
const frontmatterDescription = (content: string): string => {
  const parsed = parseSkillFrontmatter(content);
  return parsed.ok ? (parsed.frontmatter.description ?? "") : "";
};

/**
 * Creates an inline Skill from a markdown or text file. The name is prefilled
 * from the file and stays editable, with the same rules as the Skill form.
 */
export const ImportSkillModal: React.FC<ImportSkillModalProps> = ({
  isOpen,
  onClose,
}) => (
  <Modal
    id="import-skill-modal"
    variant="medium"
    isOpen={isOpen}
    onClose={onClose}
    aria-labelledby={TITLE_ID}
  >
    {/* mounted only while open, so every opening starts empty */}
    {isOpen && <ImportSkillModalContent onClose={onClose} />}
  </Modal>
);

const ImportSkillModalContent: React.FC<{ onClose: () => void }> = ({
  onClose,
}) => {
  const { t } = useTranslation();
  const { pushNotification } = React.useContext(NotificationsContext);
  const { skills } = useFetchSkills();

  const [filename, setFilename] = React.useState("");
  // FileUpload reads the file asynchronously with the handlers of the render
  // that started the read, so the name travels in a ref, not in state.
  const loadingFileName = React.useRef("");
  const [isFileLoading, setIsFileLoading] = React.useState(false);
  // Names the Hub refused as taken: they fail the duplicate check from now on.
  const [takenNames, setTakenNames] = React.useState<string[]>([]);
  // The same for frontmatter names, which name the skill on the Hub.
  const [takenFrontmatterNames, setTakenFrontmatterNames] = React.useState<
    string[]
  >([]);

  const schema = object({
    name: string()
      .trim()
      .required(t("agentic.skill.validation.nameRequired"))
      .min(3, t("agentic.skill.validation.nameMinimum"))
      .max(120, t("agentic.skill.validation.nameMaximum"))
      // The skill is named from these letters and digits unless its
      // frontmatter names it.
      .test(
        "resource-name",
        t("agentic.common.nameNoLetters"),
        (value, context) =>
          value == null ||
          frontmatterResourceName(context.parent.content ?? "") != null ||
          toResourceName(value) !== ""
      )
      .test(
        "duplicate-name",
        t("agentic.skill.validation.nameDuplicate"),
        (value = "") =>
          duplicateNameCheck(skills, null, value) &&
          !takenNames.includes(value.trim())
      ),
    content: string()
      .trim()
      .required(t("agentic.skill.validation.contentRequired"))
      // A frontmatter block the controller would refuse; a file without one
      // gets one from the name.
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
      .test(
        "duplicate-frontmatter-name",
        t("agentic.skill.validation.frontmatterNameDuplicate"),
        (value = "") => {
          const resourceName = frontmatterResourceName(value);
          return (
            resourceName == null ||
            !takenFrontmatterNames.includes(resourceName)
          );
        }
      ),
  });

  const {
    control,
    handleSubmit,
    reset,
    setValue,
    setError,
    getValues,
    getFieldState,
    trigger,
    formState: { errors, isValid },
  } = useForm<FormValues>({
    defaultValues: { name: "", content: "" },
    resolver: yupResolver(schema),
    mode: "all",
  });
  const content = useWatch({ control, name: "content" });
  // Whether the content names the skill decides the name's rule.
  React.useEffect(() => {
    if (getFieldState("name").isTouched) void trigger("name");
  }, [content, getFieldState, trigger]);

  const onImportSuccess = () => {
    pushNotification({
      title: t("agentic.skill.importSuccess"),
      variant: "success",
    });
    onClose();
  };
  // A name the Hub already has, or a value it rejected, shows on its field.
  const onImportError = (error: AxiosError) => {
    const onField = saveFieldError(error, ["name", "content"] as const, {
      name: t("agentic.skill.validation.nameDuplicate"),
      // The Hub names an inline skill after its frontmatter name.
      content: t("agentic.skill.validation.frontmatterNameDuplicate"),
    });
    if (onField != null) {
      if (agenticErrorReason(error) === "AlreadyExists") {
        if (onField.field === "name") {
          setTakenNames((names) => [...names, getValues("name").trim()]);
        } else {
          const resourceName = frontmatterResourceName(getValues("content"));
          if (resourceName != null) {
            setTakenFrontmatterNames((names) => [...names, resourceName]);
          }
        }
      }
      setError(
        onField.field,
        { type: "server", message: onField.message },
        { shouldFocus: onField.field === "name" }
      );
      return;
    }
    pushNotification({
      title: t("agentic.skill.createFailed"),
      message: getAxiosErrorMessage(error),
      variant: "danger",
    });
  };
  const { mutate: createSkill, isPending: isImporting } =
    useCreateSkillMutation(onImportSuccess, onImportError);

  const onSubmit = (values: FormValues) => {
    const content = values.content.trim();
    const payload: SkillRequest = {
      name: values.name.trim(),
      description: frontmatterDescription(content),
      sourceType: "inline",
      content,
    };
    createSkill(payload);
  };

  const onFileLoaded = (text: string) => {
    setValue("content", text, { shouldDirty: true, shouldValidate: true });
    setValue("name", parseSkillName(loadingFileName.current, text), {
      shouldDirty: true,
      shouldTouch: true,
      shouldValidate: true,
    });
  };

  return (
    <>
      <ModalHeader
        title={t("agentic.skill.importFile")}
        description={t("agentic.skill.importDescription")}
        labelId={TITLE_ID}
      />
      <ModalBody>
        <Form id={FORM_ID} onSubmit={handleSubmit(onSubmit)}>
          <FormGroup
            label={t("agentic.skill.importFileUpload")}
            isRequired
            fieldId="skill-file-upload-filename"
          >
            <FileUpload
              id="skill-file-upload"
              type="text"
              value={content}
              filename={filename}
              filenamePlaceholder={t(
                "agentic.skill.importFileUploadPlaceholder"
              )}
              onFileInputChange={(_event, file) => {
                loadingFileName.current = file.name;
                setFilename(file.name);
              }}
              onDataChange={(_event, value) => onFileLoaded(value)}
              onTextChange={(_event, value) =>
                setValue("content", value, {
                  shouldDirty: true,
                  shouldValidate: true,
                })
              }
              isLoading={isFileLoading}
              onReadStarted={() => setIsFileLoading(true)}
              onReadFinished={() => setIsFileLoading(false)}
              onClearClick={() => {
                setFilename("");
                reset();
              }}
              browseButtonText={t("agentic.skill.importFileUploadBrowse")}
              allowEditingUploadedText
              validated={errors.content != null ? "error" : "default"}
            />
            {/* Read before Name: it says where the name comes from. */}
            <FormHelperText>
              <HelperText>
                {errors.content?.message != null ? (
                  <HelperTextItem variant="error">
                    {errors.content.message}
                  </HelperTextItem>
                ) : (
                  <HelperTextItem>
                    {t("agentic.skill.importFileHelp")}
                  </HelperTextItem>
                )}
              </HelperText>
            </FormHelperText>
          </FormGroup>
          <HookFormPFTextInput
            control={control}
            name="name"
            label={t("terms.name")}
            fieldId="import-skill-name"
            isRequired
          />
        </Form>
      </ModalBody>
      <ModalFooter>
        <Button
          type="submit"
          form={FORM_ID}
          variant={ButtonVariant.primary}
          isDisabled={!isValid || isFileLoading || isImporting}
          isLoading={isImporting || undefined}
        >
          {t("agentic.skill.importConfirm")}
        </Button>
        <Button type="button" variant={ButtonVariant.link} onClick={onClose}>
          {t("actions.cancel")}
        </Button>
      </ModalFooter>
    </>
  );
};
