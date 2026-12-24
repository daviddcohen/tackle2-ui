import * as React from "react";
import { useTranslation } from "react-i18next";

import { Agent } from "@app/agentic";
import { FormModal } from "@app/pages/agentic/components/form-modal";

import { AgentForm } from "./agent-form";

export interface AgentFormModalProps {
  /** The agent to edit; null creates one. */
  agent: Agent | null;
  isOpen: boolean;
  /** Changes on every opening, so each one mounts a fresh form (`useFormModalState`). */
  formKey: React.Key;
  onClose: () => void;
}

export const AgentFormModal: React.FC<AgentFormModalProps> = ({
  agent,
  isOpen,
  formKey,
  onClose,
}) => {
  const { t } = useTranslation();
  return (
    <FormModal
      id="agent-form-modal"
      isOpen={isOpen}
      formKey={formKey}
      title={agent ? t("agentic.agent.edit") : t("agentic.agent.create")}
      onClose={onClose}
    >
      <AgentForm agent={agent} onClose={onClose} />
    </FormModal>
  );
};
