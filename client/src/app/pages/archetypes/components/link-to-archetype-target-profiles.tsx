import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";

import type { Archetype } from "@app/api/models";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import {
  targetProfilePath,
  targetProfilesPath,
} from "@app/pages/archetypes/paths";

/** One target profile is shown by its name, more of them as a count. */
const LinkToArchetypeTargetProfiles: React.FC<{
  archetype: Archetype;
}> = ({ archetype }) => {
  const { t } = useTranslation();
  const profiles = archetype.profiles ?? [];

  if (profiles.length === 0) {
    return <EmptyTextMessage message={t("terms.none")} />;
  }
  if (profiles.length === 1) {
    return (
      <Link to={targetProfilePath(archetype.id, profiles[0].id)}>
        {profiles[0].name}
      </Link>
    );
  }
  return (
    <Link to={targetProfilesPath(archetype.id)}>
      {t("message.targetProfileCount", { count: profiles.length })}
    </Link>
  );
};

export default LinkToArchetypeTargetProfiles;
