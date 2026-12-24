import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Content,
  FormGroup,
  MenuToggle,
  Select,
  SelectList,
  SelectOption,
} from "@patternfly/react-core";

import { EntityId, ModelProjection } from "@app/agentic";

/** The model a run names. Text once it is fixed (run again, a retry). */
export const RunModelField: React.FC<{
  id: string;
  options: ModelProjection[];
  value?: ModelProjection;
  isFixed?: boolean;
  isFullWidth?: boolean;
  maxMenuHeight: string;
  /** Inside the dialog: a pick outside it would end its focus trap. */
  menuAppendTo: () => HTMLElement;
  onSelect: (modelId: EntityId) => void;
}> = ({
  id,
  options,
  value,
  isFixed = false,
  isFullWidth = false,
  maxMenuHeight,
  menuAppendTo,
  onSelect,
}) => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = React.useState(false);
  const label = t("terms.model");
  const nameOf = ({ name, provider }: ModelProjection) =>
    t("agentic.agent.modelOption", { model: name, provider: provider.name });
  const text = value != null ? nameOf(value) : t("agentic.agent.selectModel");
  if (isFixed) {
    return (
      <FormGroup label={label} role="group">
        <Content component="p">{text}</Content>
      </FormGroup>
    );
  }
  return (
    <FormGroup label={label} fieldId={id} isRequired>
      <Select
        id={`${id}-select`}
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        selected={value?.id}
        onSelect={(_event, modelId) => {
          setIsOpen(false);
          onSelect(String(modelId));
        }}
        shouldFocusToggleOnSelect
        shouldFocusFirstItemOnOpen
        maxMenuHeight={maxMenuHeight}
        isScrollable
        popperProps={{ appendTo: menuAppendTo, preventOverflow: true }}
        toggle={(ref) => (
          <MenuToggle
            ref={ref}
            id={id}
            aria-label={t("agentic.runWizard.selectValue", {
              label,
              value: text,
            })}
            onClick={() => setIsOpen(!isOpen)}
            isExpanded={isOpen}
            isFullWidth={isFullWidth}
            isPlaceholder={value == null}
          >
            {text}
          </MenuToggle>
        )}
      >
        <SelectList aria-label={label}>
          {options.map((model) => (
            <SelectOption
              key={model.id}
              value={model.id}
              description={
                model.isOrganizationDefault
                  ? t("agentic.agent.modelDefault")
                  : undefined
              }
            >
              {nameOf(model)}
            </SelectOption>
          ))}
        </SelectList>
      </Select>
    </FormGroup>
  );
};
