import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router";
import { Skeleton } from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import { AgentUse, EntityId } from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";

import { CountLink } from "../../components/count-link";
import { USED_BY_AGENTS_ID, getAgentsUsingCollection } from "../skill-usage";

export interface CollectionAgentsCellProps {
  collectionId: EntityId;
  /** Undefined while the agents are unknown (loading or failed). */
  agentUses: AgentUse[] | undefined;
  isLoading: boolean;
}

/** One agent by name, several as a count that links to the collection's own list. */
export const CollectionAgentsCell: React.FC<CollectionAgentsCellProps> = ({
  collectionId,
  agentUses,
  isLoading,
}) => {
  const { t } = useTranslation();
  if (isLoading) {
    return <Skeleton screenreaderText={t("terms.loading")} />;
  }
  if (agentUses == null) {
    return <EmptyTextMessage message={t("agentic.common.unavailable")} />;
  }
  const using = getAgentsUsingCollection(collectionId, agentUses);
  if (using.length === 0) {
    return <EmptyTextMessage message={t("terms.none")} />;
  }
  if (using.length === 1) {
    const [{ id, name, isListed }] = using;
    return isListed ? (
      <Link to={generatePath(DevPaths.agentDetails, { agentId: String(id) })}>
        {name}
      </Link>
    ) : (
      name
    );
  }
  return (
    <CountLink
      to={`${generatePath(DevPaths.skillCollectionDetails, {
        collectionId: String(collectionId),
      })}#${USED_BY_AGENTS_ID}`}
    >
      {t("agentic.skillCollection.agentCount", { count: using.length })}
    </CountLink>
  );
};
