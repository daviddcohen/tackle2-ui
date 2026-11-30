import * as React from "react";
import { useTranslation } from "react-i18next";
import { generatePath } from "react-router-dom";
import { Button, Skeleton } from "@patternfly/react-core";

import { DevPaths } from "@app/Paths";
import type { AttachedSkill } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { LinkTarget } from "@app/hooks/useBreadcrumbs";
import { universalComparator } from "@app/utils/utils";

import { LinkLabels } from "./detail-section";
import { useLoadPolicyMarker } from "./load-policy-marker";
import {
  ManageSkillsTarget,
  manageSkillsButtonId,
} from "./manage-skills-modal";

export interface AttachedSkillLabelsProps {
  /** The skills attached to one archetype, target profile or application. */
  attached: AttachedSkill[];
  /** Names the label group, such as "Skills of Quarkus 3.x". */
  "aria-label": string;
  linkTo: (pathname: string) => LinkTarget;
  isLoading?: boolean;
  /** The skills query failed: never read that as "None". */
  isError?: boolean;
}

/**
 * The skills attached to an archetype, a target profile or an application,
 * as link labels sorted by name, with a pin on the ones agents always
 * follow. "Unavailable" when the server keeps no such attachments or they
 * could not be read, "None" when there are none.
 */
export const AttachedSkillLabels: React.FC<AttachedSkillLabelsProps> = ({
  attached,
  "aria-label": ariaLabel,
  linkTo,
  isLoading,
  isError,
}) => {
  const { t } = useTranslation();
  const markerOf = useLoadPolicyMarker();
  if (!capabilities.hubScopeSkills || isError)
    return <EmptyTextMessage message={t("agentic.common.unavailable")} />;
  if (isLoading)
    return (
      <Skeleton
        width="40%"
        screenreaderText={t("agentic.plan.loadingSkillsShort")}
      />
    );
  if (attached.length === 0)
    return <EmptyTextMessage message={t("terms.none")} />;
  return (
    <LinkLabels
      aria-label={ariaLabel}
      items={[...attached]
        .sort((a, b) => universalComparator(a.skill.name, b.skill.name))
        .map(({ skill, loadPolicy }) => ({
          id: skill.id,
          name: skill.name,
          marker: markerOf(loadPolicy),
          to: linkTo(
            generatePath(DevPaths.skillDetails, { skillId: skill.id })
          ),
        }))}
    />
  );
};

/**
 * The inline Manage skills link button of a section or term that shows an
 * owner's attached skills. Its id is where the modal returns focus when the
 * element that opened it is gone. Render it only where `useCanManageSkills`
 * allows.
 */
export const ManageSkillsButton: React.FC<{
  target: ManageSkillsTarget;
  onClick: () => void;
}> = ({ target, onClick }) => {
  const { t } = useTranslation();
  return (
    <Button
      id={manageSkillsButtonId(target)}
      variant="link"
      isInline
      aria-label={t("agentic.skill.manageSkills.titleFor", {
        name: target.name,
      })}
      onClick={onClick}
    >
      {t("agentic.skill.manageSkills.title")}
    </Button>
  );
};
