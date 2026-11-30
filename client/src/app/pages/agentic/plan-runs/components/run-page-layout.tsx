import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router-dom";
import { Flex, FlexItem, PageSection } from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { DevPaths } from "@app/Paths";
import { HubRef, RunStatus as RunStatusValue } from "@app/agentic";
import { BreadcrumbEntry, breadcrumbTo } from "@app/hooks/useBreadcrumbs";

import { RunStatus } from "../../components/agentic-status";
import { DetailSections } from "../../components/detail-section";

import {
  RunApplicationSelect,
  RunApplicationSelectProps,
} from "./run-application-select";

/** One line of the run page header, under the title. */
const HeaderLine: React.FC<{
  className?: string;
  children: React.ReactNode;
}> = ({ className, children }) => (
  <Flex spaceItems={{ default: "spaceItemsMd" }} className={className}>
    {children}
  </Flex>
);

/**
 * The run page status line under the title: the status, then
 * where the run or stage is and when it started, in subtle text. The status
 * alone is a polite live region, so a change that polling brings is
 * announced (never the started time). With `focusRef` the line can take
 * focus from a script, after a decision changed the run.
 */
export const RunStatusLine: React.FC<{
  status: RunStatusValue;
  /** A stage of a run that has ended: a Pending stage reads "Not run". */
  runEnded?: boolean;
  children?: React.ReactNode;
  focusRef?: React.Ref<HTMLDivElement>;
}> = ({ status, runEnded, children, focusRef }) => (
  <div
    ref={focusRef}
    className={spacing.mtSm}
    tabIndex={focusRef != null ? -1 : undefined}
  >
    <HeaderLine>
      <FlexItem aria-live="polite" aria-atomic="true">
        <RunStatus status={status} runEnded={runEnded} />
      </FlexItem>
      {children != null && (
        <FlexItem>
          <span className={textStyles.textColorSubtle}>{children}</span>
        </FlexItem>
      )}
    </HeaderLine>
  </div>
);

/** Up to this many applications are named; more read as a count. */
const MAX_NAMED_APPLICATIONS = 5;

/**
 * The stage page's application row, first under the title:
 * "Application: {link}" for one application, "Applications: {link}, {link}"
 * for up to five, and only "{n} applications" linking to the plan run
 * (which lists them) for more. Subtle text with the links in the link
 * color; the links keep the trail (`linkCrumbs`). Nothing renders for an
 * empty list.
 *
 * With `selection`, a run on several applications shows the application
 * Select instead of the links: every tab of the stage page
 * shows the selected application's agent run. A run on one application
 * keeps its link.
 */
export const StageApplicationRow: React.FC<{
  applications: HubRef[];
  /** The run the stage belongs to: the count links to it. */
  runId: string;
  /** The trail the links carry (the stage page's child crumbs). */
  linkCrumbs: BreadcrumbEntry[];
  /** The selected application and how to change it (several applications). */
  selection?: Omit<RunApplicationSelectProps, "applications">;
}> = ({ applications, runId, linkCrumbs, selection }) => {
  const { t } = useTranslation();
  if (applications.length === 0) return null;
  if (applications.length > 1 && selection != null) {
    return (
      <HeaderLine className={spacing.mtSm}>
        <FlexItem>
          <RunApplicationSelect applications={applications} {...selection} />
        </FlexItem>
      </HeaderLine>
    );
  }
  const linkTo = (pathname: string) => breadcrumbTo(pathname, "", linkCrumbs);
  return (
    <HeaderLine className={spacing.mtSm}>
      <FlexItem>
        <span className={textStyles.textColorSubtle}>
          {applications.length > MAX_NAMED_APPLICATIONS ? (
            <Link {...linkTo(generatePath(DevPaths.planRunDetails, { runId }))}>
              {t("agentic.planRunsTable.applicationCount", {
                count: applications.length,
              })}
            </Link>
          ) : (
            <>
              {t("agentic.stageRun.applicationLabel", {
                count: applications.length,
              })}{" "}
              {applications.map((application, index) => (
                <React.Fragment key={application.id}>
                  {index > 0 && ", "}
                  <Link
                    {...linkTo(
                      generatePath(DevPaths.applicationDetails, {
                        applicationId: String(application.id),
                      })
                    )}
                  >
                    {application.name}
                  </Link>
                </React.Fragment>
              ))}
            </>
          )}
        </span>
      </FlexItem>
    </HeaderLine>
  );
};

/**
 * The run page body: the alert, the facts and the sections
 * in the shared detail stack, inside the page section.
 */
export const RunPageBody: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <PageSection hasBodyWrapper={false}>
    <DetailSections>{children}</DetailSections>
  </PageSection>
);
