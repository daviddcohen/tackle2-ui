import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router-dom";
import { Icon, Stack, StackItem, Tooltip } from "@patternfly/react-core";
import { ExclamationTriangleIcon } from "@patternfly/react-icons";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { DevPaths } from "@app/Paths";
import { ConfigurationCheck, MigrationPlan } from "@app/agentic";
import { LinkTarget } from "@app/hooks/useBreadcrumbs";

/**
 * The plan name linking to its page, with the attention marker: a warning
 * icon after the name whose tooltip names each failing check. The icon is
 * focusable, so keyboard users can open the tooltip, and is joined to the
 * name with non-breaking spaces in one nowrap span, so it wraps with the
 * last word.
 */
export const PlanNameCell: React.FC<{
  plan: MigrationPlan;
  /** The failing configuration checks; none: no marker. */
  issues: ConfigurationCheck[];
  linkTo: (pathname: string) => LinkTarget;
}> = ({ plan, issues, linkTo }) => {
  const { t } = useTranslation();
  const details = issues.map((check) => t(check.detailKey, check.detailValues));
  return (
    <>
      <Link
        {...linkTo(
          generatePath(DevPaths.migrationPlanDetails, { planId: plan.id })
        )}
      >
        {plan.name}
      </Link>
      {details.length > 0 && (
        <span className={textStyles.textNowrap}>
          {"  "}
          <Tooltip
            position="right"
            content={
              details.length === 1 ? (
                details[0]
              ) : (
                <Stack>
                  {details.map((detail) => (
                    <StackItem key={detail}>{detail}</StackItem>
                  ))}
                </Stack>
              )
            }
          >
            <Icon
              status="warning"
              isInline
              role="img"
              aria-label={details.join(". ")}
              tabIndex={0}
            >
              <ExclamationTriangleIcon />
            </Icon>
          </Tooltip>
        </span>
      )}
    </>
  );
};
