import * as React from "react";
import { useTranslation } from "react-i18next";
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
import {
  AttachedSkillLabels,
  ManageSkillsButton,
} from "@app/pages/agentic/components/attached-skill-labels";
import {
  ManageSkillsTarget,
  useCanManageSkills,
} from "@app/pages/agentic/components/manage-skills-modal";
import { useFetchSkills } from "@app/queries/agentic";

const ArchetypeSkillsHelp: React.FC = () => {
  const { t } = useTranslation();
  return (
    <Popover
      headerContent={t("agentic.archetype.skills")}
      bodyContent={t("agentic.attachedSkills.archetypeHelp")}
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
}

/**
 * The Skills term with its Manage skills link. `DescriptionListTermHelpText`
 * lets the link sit at the end of the line; `DescriptionListTerm` puts its
 * children in an inline span.
 */
export const ArchetypeSkillsTerm: React.FC<
  ArchetypeSkillsProps & {
    onManageSkills: (target: ManageSkillsTarget) => void;
  }
> = ({ archetype, onManageSkills }) => {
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
          {t("agentic.archetype.skills")} <ArchetypeSkillsHelp />
        </SplitItem>
        {canManageSkills && (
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

export const ArchetypeSkills: React.FC<ArchetypeSkillsProps> = ({
  archetype,
}) => {
  const { t } = useTranslation();
  const { skills, isLoading, fetchError } = useFetchSkills({
    enabled: capabilities.hubScopeSkills,
  });
  return (
    <AttachedSkillLabels
      attached={attachedSkillsFor(skills, "archetype", archetype.id)}
      aria-label={t("agentic.skill.skillsOf", { name: archetype.name })}
      isLoading={isLoading}
      isError={fetchError != null}
    />
  );
};
