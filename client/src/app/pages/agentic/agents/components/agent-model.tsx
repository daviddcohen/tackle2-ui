import * as React from "react";
import { useTranslation } from "react-i18next";
import { Content, Flex, FlexItem, Skeleton } from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import {
  Agent,
  EntityId,
  EntityRef,
  Model,
  agentHasNoModel,
  isUsableModel,
} from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { useFetchModels } from "@app/queries/agentic";

import { VerificationStatusText } from "../../components/agentic-status";

export interface AgentModelProps {
  model: EntityRef;
  /** The model itself, once the models are loaded. */
  gateway?: Model;
  /** The provider after the name instead of under it. */
  isInline?: boolean;
  isGatewayUnavailable?: boolean;
  isGatewayLoading?: boolean;
}

/** An agent's model and provider, with its status when agents cannot use it. */
export const AgentModel: React.FC<AgentModelProps> = ({
  model,
  gateway,
  isInline = false,
  isGatewayUnavailable = false,
  isGatewayLoading = false,
}) => {
  const { t } = useTranslation();
  if (agentHasNoModel({ model })) {
    return <EmptyTextMessage message={t("terms.none")} />;
  }
  const isUnverified = gateway != null && !isUsableModel(gateway);
  const name = isUnverified ? (
    <Flex
      spaceItems={{ default: "spaceItemsSm" }}
      flexWrap={{ default: "nowrap" }}
    >
      <FlexItem>{model.name}</FlexItem>
      <FlexItem>
        <VerificationStatusText
          status={gateway.verificationStatus}
          reason={gateway.statusReason ?? t("agentic.agent.modelNotVerified")}
        />
      </FlexItem>
    </Flex>
  ) : (
    model.name
  );
  const provider = gateway?.provider.name;
  // Until the models are known the name alone would read as verified.
  let unavailable: React.ReactNode = null;
  if (provider == null && isGatewayLoading) {
    unavailable = (
      <Skeleton
        width="8rem"
        fontSize="sm"
        screenreaderText={t("terms.loading")}
      />
    );
  } else if (provider == null && isGatewayUnavailable) {
    unavailable = (
      <EmptyTextMessage message={t("agentic.agent.modelDetailsUnavailable")} />
    );
  }

  if (isInline) {
    return (
      <Flex spaceItems={{ default: "spaceItemsSm" }}>
        <FlexItem>{name}</FlexItem>
        {provider != null && (
          <FlexItem>
            <span className={textStyles.textColorSubtle}>{provider}</span>
          </FlexItem>
        )}
        {unavailable && <FlexItem>{unavailable}</FlexItem>}
      </Flex>
    );
  }
  return (
    <div>
      {name}
      {provider != null && (
        <Content component="small" className={textStyles.textColorSubtle}>
          {provider}
        </Content>
      )}
      {unavailable}
    </div>
  );
};

/** Every model an agent names: most have one. */
export const AgentModels: React.FC<
  Omit<AgentModelProps, "model" | "gateway"> & {
    agent: Agent;
    gateways: Model[];
  }
> = ({ agent, gateways, ...props }) => (
  <>
    {[agent.model, ...(agent.otherModels ?? [])].map((model) => (
      <AgentModel
        {...props}
        key={model.id}
        model={model}
        gateway={gateways.find(({ id }) => id === model.id)}
      />
    ))}
  </>
);

/** The model a run named. One deleted since shows as its id. */
export const RunModel: React.FC<{ modelId: EntityId }> = ({ modelId }) => {
  const { t } = useTranslation();
  const { models, isLoading } = useFetchModels();
  if (isLoading) return <Skeleton screenreaderText={t("terms.loading")} />;
  const gateway = models.find(({ id }) => id === modelId);
  return (
    <AgentModel
      model={gateway ?? { id: modelId, name: modelId }}
      gateway={gateway}
      isInline
    />
  );
};
