import { useTranslation } from "react-i18next";
import { createPath, parsePath, useLocation } from "react-router-dom";

import { TablePersistenceKeyPrefix } from "@app/Constants";
import { DevPaths } from "@app/Paths";
import type { Archetype } from "@app/api/models";
import { breadcrumbTo } from "@app/hooks/useBreadcrumbs";
import { useEntityBreadcrumbs } from "@app/hooks/useEntityBreadcrumbs";
import { archetypePath } from "@app/pages/archetypes/paths";

/** The archetype whose drawer a crumb opens on the Archetypes list, if any. */
const drawerArchetypeId = (path: string | undefined) => {
  if (!path) return null;
  const { pathname, search } = parsePath(path);
  return pathname === DevPaths.archetypes
    ? new URLSearchParams(search).get(
        `${TablePersistenceKeyPrefix.archetypes}:activeItem`
      )
    : null;
};

/**
 * The trail of an archetype's target profiles page and the links it gives.
 * The leaf is "Target profiles" even when a row is selected, and the owning
 * archetype is always its parent, also when the trail starts elsewhere such
 * as a migration plan. A list link followed while another archetype's drawer
 * was open ends in that drawer, which the owner replaces.
 */
export const useTargetProfilesBreadcrumbs = (
  archetype: Archetype | undefined
) => {
  const { t } = useTranslation();
  const location = useLocation();
  const leaf = t("terms.targetProfiles");
  const { breadcrumbs: incomingCrumbs } = useEntityBreadcrumbs(leaf, [
    { title: t("sidebar.archetypes"), path: DevPaths.archetypes },
  ]);
  const incomingAncestors = incomingCrumbs.slice(0, -1);
  const lastDrawerId = drawerArchetypeId(incomingAncestors.at(-1)?.path);
  const ancestors =
    archetype && lastDrawerId !== String(archetype.id)
      ? [
          ...(lastDrawerId != null
            ? incomingAncestors.slice(0, -1)
            : incomingAncestors),
          { title: archetype.name, path: archetypePath(archetype.id) },
        ]
      : incomingAncestors;
  const linkCrumbs = [
    ...ancestors,
    { title: leaf, path: createPath(location) },
  ];
  return {
    breadcrumbs: [...ancestors, { title: leaf }],
    /** A link from this page that keeps the trail. */
    linkTo: (pathname: string) => breadcrumbTo(pathname, "", linkCrumbs),
  };
};
