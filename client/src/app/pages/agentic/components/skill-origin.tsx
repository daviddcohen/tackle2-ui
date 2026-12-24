import * as React from "react";
import { Trans, useTranslation } from "react-i18next";
import { generatePath } from "react-router";
import { Button, List, ListItem, Popover } from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { DevPaths } from "@app/Paths";
import { SkillOrigin } from "@app/agentic";
import {
  TargetProfileLink,
  targetProfileName,
} from "@app/pages/agentic/plans/components/target-profiles";
import { applicationSkillsPath } from "@app/pages/applications/paths";
import { archetypePath, targetProfilePath } from "@app/pages/archetypes/paths";

import { TransLink, TransText } from "./trans-text";

interface FormattedSkillOrigin {
  /** A `Trans` key: the name goes in its `<nameLink/>` tag. */
  i18nKey: string;
  name: string;
  archetype?: string;
  path: string;
}

/**
 * Where a skill comes from, as "Agent: {name}", with the page where that object
 * is edited.
 */
export const formatSkillOrigin = (
  origin: SkillOrigin
): FormattedSkillOrigin => {
  const key = "agentic.stageSkills.origin";
  switch (origin.kind) {
    case "agent":
      return {
        i18nKey: `${key}.agent`,
        name: origin.agent.name,
        path: generatePath(DevPaths.agentDetails, {
          agentId: origin.agent.id,
        }),
      };
    case "collection":
      return {
        i18nKey: `${key}.collection`,
        name: origin.collection.name,
        path: generatePath(DevPaths.skillCollectionDetails, {
          collectionId: origin.collection.id,
        }),
      };
    case "archetype":
      return {
        i18nKey: `${key}.archetype`,
        name: origin.archetype.name,
        path: archetypePath(origin.archetype.id),
      };
    case "targetProfile": {
      const path = targetProfilePath(
        origin.archetype.id,
        origin.targetProfile.id
      );
      return {
        i18nKey: `${key}.targetProfileWithArchetype`,
        name: origin.targetProfile.name,
        archetype: origin.archetype.name,
        path,
      };
    }
    case "application":
      return {
        i18nKey: `${key}.application`,
        name: origin.application.name,
        path: applicationSkillsPath(origin.application.id),
      };
  }
};

interface SkillOriginTextProps {
  origin: SkillOrigin;
  hasLinks?: boolean;
}

const SkillOriginText: React.FC<SkillOriginTextProps> = ({
  origin,
  hasLinks = false,
}) => {
  const { t } = useTranslation();
  if (origin.kind === "targetProfile" && hasLinks) {
    return (
      <Trans
        t={t}
        i18nKey="agentic.stageSkills.origin.targetProfile"
        components={{
          profile: (
            <TargetProfileLink
              archetype={origin.archetype}
              targetProfile={origin.targetProfile}
            />
          ),
        }}
      />
    );
  }
  const { i18nKey, name, archetype, path } = formatSkillOrigin(origin);
  return (
    <Trans
      t={t}
      i18nKey={i18nKey}
      components={{
        nameLink: hasLinks ? (
          <TransLink to={path} text={name} />
        ) : (
          <TransText text={name} />
        ),
        archetype: <TransText text={archetype} />,
      }}
    />
  );
};

/** A count of target profiles that opens the list of them. */
const TargetProfileOrigins: React.FC<{
  origins: Extract<SkillOrigin, { kind: "targetProfile" }>[];
  hasLinks?: boolean;
}> = ({ origins, hasLinks }) => {
  const { t } = useTranslation();
  return (
    <Popover
      headerContent={t("terms.targetProfiles")}
      bodyContent={
        <List isPlain>
          {origins.map(({ archetype, targetProfile }) => (
            <ListItem key={targetProfile.id}>
              {hasLinks ? (
                <TargetProfileLink
                  archetype={archetype}
                  targetProfile={targetProfile}
                />
              ) : (
                targetProfileName(t, targetProfile, archetype)
              )}
            </ListItem>
          ))}
        </List>
      }
    >
      <Button variant="link" isInline className={textStyles.textNowrap}>
        {t("message.targetProfileCount", { count: origins.length })}
      </Button>
    </Popover>
  );
};

/**
 * One line for each origin. Two or more target profiles share a line, because a
 * plan can have many.
 */
export const SkillOriginList: React.FC<{
  origins: SkillOrigin[];
  hasLinks?: boolean;
}> = ({ origins, hasLinks }) => {
  const profiles = origins.filter(
    (origin): origin is Extract<SkillOrigin, { kind: "targetProfile" }> =>
      origin.kind === "targetProfile"
  );
  const isCounted = profiles.length > 1;
  if (origins.length === 0) return null;
  return (
    <List isPlain>
      {origins.map((origin, index) => {
        if (isCounted && origin.kind === "targetProfile") {
          return origin === profiles[0] ? (
            <ListItem key="targetProfiles">
              <TargetProfileOrigins origins={profiles} hasLinks={hasLinks} />
            </ListItem>
          ) : null;
        }
        return (
          <ListItem key={`${origin.kind}-${index}`}>
            <SkillOriginText origin={origin} hasLinks={hasLinks} />
          </ListItem>
        );
      })}
    </List>
  );
};
