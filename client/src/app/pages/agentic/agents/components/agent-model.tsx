import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Content,
  Flex,
  FlexItem,
  Icon,
  Skeleton,
  Tooltip,
} from "@patternfly/react-core";
import { ExclamationTriangleIcon } from "@patternfly/react-icons";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { EntityRef, Model, agentHasNoModel } from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";

export interface AgentModelProps {
  /**
   * The agent's model reference: its name is always shown. An empty id is an
   * agent with no model (an Agent with no gateway), shown as None.
   */
  model: EntityRef;
  /** The model record, once the models query has it: adds the provider and the verification marker. */
  gateway?: Model;
  /** Provider inline after the name (a fact) instead of stacked under it (a table cell). */
  isInline?: boolean;
  /** The models query failed: say so instead of looking verified. */
  isGatewayUnavailable?: boolean;
  /** The models query is still loading: a skeleton holds the provider's place. */
  isGatewayLoading?: boolean;
}

/**
 * An agent's model: the name, the provider as subtle text, and a warning
 * marker with the reason when the model is not verified, because agents
 * cannot use it then. Plain text: models have no detail page.
 */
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
  const isUnverified =
    gateway != null && gateway.verificationStatus !== "verified";
  const name = isUnverified ? (
    <Flex
      spaceItems={{ default: "spaceItemsSm" }}
      flexWrap={{ default: "nowrap" }}
    >
      <FlexItem>{model.name}</FlexItem>
      <FlexItem>
        <Tooltip
          content={gateway.statusReason ?? t("agentic.agent.modelNotVerified")}
        >
          <Icon
            status="warning"
            role="img"
            aria-label={t("agentic.agent.modelNotVerifiedLabel")}
            tabIndex={0}
          >
            <ExclamationTriangleIcon />
          </Icon>
        </Tooltip>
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
