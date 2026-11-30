import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router-dom";
import { Skeleton } from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import { Agent, EntityId } from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { LinkTarget } from "@app/hooks/useBreadcrumbs";

import { CountLink } from "../../components/count-link";
import { USED_BY_AGENTS_ID, getAgentsUsingCollection } from "../skill-usage";

export interface CollectionAgentsCellProps {
  collectionId: EntityId;
  /** Undefined while the agents are unknown (loading or failed). */
  agents: Agent[] | undefined;
  isLoading: boolean;
  /** A link with the page's breadcrumb trail; `search` is the target's own query and hash. */
  linkTo: (pathname: string, search: string) => LinkTarget;
}

/**
 * The agents that use a skill collection: the agent's name when there is
 * one, else a count linking to the collection's "Used by agents" section.
 */
export const CollectionAgentsCell: React.FC<CollectionAgentsCellProps> = ({
  collectionId,
  agents,
  isLoading,
  linkTo,
}) => {
  const { t } = useTranslation();
  if (isLoading) {
    return <Skeleton screenreaderText={t("terms.loading")} />;
  }
  if (agents == null) {
    return <EmptyTextMessage message={t("agentic.common.unavailable")} />;
  }
  const using = getAgentsUsingCollection(collectionId, agents);
  if (using.length === 0) {
    return <EmptyTextMessage message={t("terms.none")} />;
  }
  if (using.length === 1) {
    return (
      <Link
        {...linkTo(
          generatePath(DevPaths.agentDetails, { agentId: String(using[0].id) }),
          ""
        )}
      >
        {using[0].name}
      </Link>
    );
  }
  return (
    <CountLink
      to={linkTo(
        generatePath(DevPaths.skillCollectionDetails, {
          collectionId: String(collectionId),
        }),
        `#${USED_BY_AGENTS_ID}`
      )}
    >
      {t("agentic.skillCollection.agentCount", { count: using.length })}
    </CountLink>
  );
};
