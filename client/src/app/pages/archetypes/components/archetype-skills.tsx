import * as React from "react";
import { Trans, useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import {
  Button,
  DescriptionListTermHelpText,
  Popover,
  Split,
  SplitItem,
} from "@patternfly/react-core";
import { RhUiQuestionMarkCircleIcon } from "@patternfly/react-icons";
import flex from "@patternfly/react-styles/css/utilities/Flex/flex";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { attachedSkillsFor } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { Archetype } from "@app/api/models";
import { LinkTarget } from "@app/hooks/useBreadcrumbs";
import {
  AttachedSkillLabels,
  ManageSkillsButton,
} from "@app/pages/agentic/components/attached-skill-labels";
import {
  ManageSkillsTarget,
  useCanManageSkills,
} from "@app/pages/agentic/components/manage-skills-modal";
import { targetProfilesPath } from "@app/pages/archetypes/paths";
import { useFetchSkills } from "@app/queries/agentic";

/**
 * The help on the Skills term: archetype skills reach every migration path,
 * and each target profile adds its own skills only when a run uses it, so
 * the drawer does not list them.
 */
const ArchetypeSkillsHelp: React.FC<{
  archetype: Archetype;
  linkTo: (pathname: string) => LinkTarget;
}> = ({ archetype, linkTo }) => {
  const { t } = useTranslation();
  return (
    <Popover
      headerContent={t("agentic.archetype.skills")}
      bodyContent={
        <Trans
          i18nKey="agentic.attachedSkills.archetypeHelp"
          components={{
            targetProfilesLink: (
              <Link {...linkTo(targetProfilesPath(archetype.id))} />
            ),
          }}
        />
      }
      closeBtnAriaLabel={t("actions.close")}
    >
      <Button
        variant="plain"
        hasNoPadding
        aria-label={t("agentic.attachedSkills.archetypeHelpLabel")}
        icon={<RhUiQuestionMarkCircleIcon />}
      />
    </Popover>
  );
};

export interface ArchetypeSkillsProps {
  archetype: Archetype;
  linkTo: (pathname: string) => LinkTarget;
}

/**
 * The Skills term of the archetype drawer's Details tab: "Skills" with its
 * help, and Manage skills at the end of the line for those who can edit
 * them, as a section heading carries its actions (`DetailSection`).
 * PatternFly's term has no actions slot, and `DescriptionListTerm` wraps its
 * children in an inline text span, so a Split in it cannot stretch.
 * `DescriptionListTermHelpText` (the term with help, as this one has)
 * renders its children straight in the `dt`, so the Split grows to the
 * term's full width. A unit test pins that structure.
 */
export const ArchetypeSkillsTerm: React.FC<
  ArchetypeSkillsProps & {
    /** Opens the page's Manage skills modal for the archetype. */
    onManageSkills: (target: ManageSkillsTarget) => void;
  }
> = ({ archetype, linkTo, onManageSkills }) => {
  const { t } = useTranslation();
  const canManageSkills = useCanManageSkills();
  const target: ManageSkillsTarget = {
    scope: "archetype",
    id: archetype.id,
    name: archetype.name,
  };
  return (
    <DescriptionListTermHelpText>
      <Split hasGutter className={flex.flexGrow_1}>
        <SplitItem isFilled>
          {t("agentic.archetype.skills")}{" "}
          <ArchetypeSkillsHelp archetype={archetype} linkTo={linkTo} />
        </SplitItem>
        {canManageSkills && (
          // The term is bold; the action reads as a link, as elsewhere.
          <SplitItem className={textStyles.fontWeightNormal}>
            <ManageSkillsButton
              target={target}
              onClick={() => onManageSkills(target)}
            />
          </SplitItem>
        )}
      </Split>
    </DescriptionListTermHelpText>
  );
};

/**
 * The Skills value of the archetype drawer's Details tab: the skills attached
 * to the archetype, which every application in it inherits, as link labels
 * like the tags below it. Target profile skills are not listed: they belong
 * to one migration path each (`ArchetypeSkillsHelp`).
 */
export const ArchetypeSkills: React.FC<ArchetypeSkillsProps> = ({
  archetype,
  linkTo,
}) => {
  const { t } = useTranslation();
  const { skills, isLoading, fetchError } = useFetchSkills({
    enabled: capabilities.hubScopeSkills,
  });
  return (
    <AttachedSkillLabels
      attached={attachedSkillsFor(skills, "archetype", archetype.id)}
      aria-label={t("agentic.skill.skillsOf", { name: archetype.name })}
      linkTo={linkTo}
      isLoading={isLoading}
      isError={fetchError != null}
    />
  );
};
