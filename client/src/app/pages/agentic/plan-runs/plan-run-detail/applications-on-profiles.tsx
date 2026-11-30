import * as React from "react";
import { Trans, useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Button, List, ListItem } from "@patternfly/react-core";

import { PlanRun } from "@app/agentic";
import { LinkTarget } from "@app/hooks/useBreadcrumbs";
import { targetProfilePath } from "@app/pages/archetypes/paths";

import { MAX_LABELS } from "../../components/detail-section";

/**
 * The run's applications, each with the target profile it ran on
 * (`PlanRun.targetProfiles`): "Claims Processing (Quarkus 3.x)", the
 * profile linked to its archetype's target profiles page when the
 * archetype is known. An application the run does not report a profile
 * for is its link alone.
 */
export const ApplicationsOnProfiles: React.FC<{
  planRun: PlanRun;
  targetProfiles: NonNullable<PlanRun["targetProfiles"]>;
  applicationTo: (applicationId: number) => LinkTarget;
  linkTo: (pathname: string) => LinkTarget;
}> = ({ planRun, targetProfiles, applicationTo, linkTo }) => {
  const { t } = useTranslation();
  const [isExpanded, setIsExpanded] = React.useState(false);
  const byApplication = new Map(
    targetProfiles.map((entry) => [entry.application.id, entry])
  );
  // The first few, then "{n} more", like the labels of other set facts.
  const hidden = planRun.applications.length - MAX_LABELS;
  const shown =
    isExpanded || hidden <= 0
      ? planRun.applications
      : planRun.applications.slice(0, MAX_LABELS);
  return (
    <List isPlain>
      {shown.map((application) => {
        const applicationLink = (
          <Link {...applicationTo(application.id)}>{application.name}</Link>
        );
        const entry = byApplication.get(application.id);
        const { targetProfile, archetype } = entry ?? {};
        return (
          <ListItem key={application.id}>
            {entry == null ? (
              applicationLink
            ) : targetProfile == null ? (
              <Trans
                i18nKey="agentic.planRun.applicationNoProfile"
                values={{ application: application.name }}
                components={{ applicationLink }}
              />
            ) : (
              <Trans
                i18nKey="agentic.planRun.applicationOnProfile"
                values={{
                  application: application.name,
                  profile: targetProfile.name,
                }}
                components={{
                  applicationLink,
                  profileLink:
                    archetype != null ? (
                      <Link
                        {...linkTo(
                          targetProfilePath(archetype.id, targetProfile.id)
                        )}
                      />
                    ) : (
                      <span />
                    ),
                }}
              />
            )}
          </ListItem>
        );
      })}
      {hidden > 0 && (
        <ListItem>
          <Button
            variant="link"
            isInline
            onClick={() => setIsExpanded(!isExpanded)}
          >
            {isExpanded
              ? t("terms.showLess")
              : t("terms.moreCount", { count: hidden })}
          </Button>
        </ListItem>
      )}
    </List>
  );
};
