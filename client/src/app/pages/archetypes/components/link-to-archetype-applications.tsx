import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, parsePath } from "react-router-dom";
import { Content } from "@patternfly/react-core";

import { Paths } from "@app/Paths";
import type { Archetype } from "@app/api/models";
import { serializeFilterUrlParams } from "@app/hooks/table-controls";
import { LinkTarget } from "@app/hooks/useBreadcrumbs";

const getApplicationsUrl = (archetypeName?: string) => {
  if (!archetypeName) return "";

  const filterValues = {
    archetypes: [archetypeName],
  };

  const serializedParams = serializeFilterUrlParams(filterValues);

  const queryString = serializedParams.filters
    ? `filters=${serializedParams.filters}`
    : "";
  return `${Paths.applications}?${queryString}`;
};

const LinkToArchetypeApplications: React.FC<{
  archetype: Archetype | null | undefined;
  /** A link that keeps the page's trail; a plain link without it. */
  linkTo?: (pathname: string) => LinkTarget;
  noApplicationsMessage?: React.ReactNode;
}> = ({ archetype, linkTo, noApplicationsMessage }) => {
  const { t } = useTranslation();

  const hasApplications = (archetype?.applications?.length ?? 0) > 0;
  const destination = getApplicationsUrl(archetype?.name);
  const target: LinkTarget = linkTo?.(destination) ?? { to: destination };
  const path = typeof target.to === "string" ? parsePath(target.to) : target.to;

  return !hasApplications && noApplicationsMessage ? (
    <>{noApplicationsMessage}</>
  ) : !hasApplications && !noApplicationsMessage ? (
    <Content component="p">{t("message.archetypeNoApplications")}</Content>
  ) : (
    <Link
      to={{ ...path, search: parsePath(destination).search }}
      state={target.state}
    >
      {t("message.archetypeApplicationCount", {
        count: archetype?.applications?.length ?? 0,
      })}
    </Link>
  );
};

export default LinkToArchetypeApplications;
