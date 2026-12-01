import * as React from "react";
import { useTranslation } from "react-i18next";

import { isAgenticEnabled } from "@app/Constants";
import { capabilities } from "@app/agentic/capabilities";
import { BreadcrumbEntry } from "@app/hooks/useBreadcrumbs";
import { MIGRATION_TAB } from "@app/pages/applications/paths";

import { ApplicationActionSlots } from "../application-actions/use-application-actions";
import { useManageApplicationSkills } from "../components/agentic-migration/use-manage-application-skills";
import { DecoratedApplication } from "../useDecoratedApplications";

import { MigrationTab } from "./components/migration-tab";
import { PlanRunsTab } from "./components/plan-runs-tab";
import { SkillsTab } from "./components/skills-tab";

/**
 * The tabs the agentic API adds after the upstream ones; none without it.
 * Migration and Plan runs only for a user who can read plan runs
 * (`canReadRuns`, `agenticWorkflowRunsReadScopes`), Skills only where the
 * server keeps skills on applications. Read at render, like the
 * capabilities.
 */
export const agenticApplicationTabs = (canReadRuns: boolean): string[] =>
  isAgenticEnabled
    ? [
        ...(canReadRuns ? [MIGRATION_TAB, "plan-runs"] : []),
        ...(capabilities.hubScopeSkills ? ["skills"] : []),
      ]
    : [];

const tabTitleKeys: Record<string, string> = {
  [MIGRATION_TAB]: "agentic.execution.detailsTab",
  "plan-runs": "agentic.applicationDetail.tabPlanRuns",
  skills: "agentic.applicationDetail.tabSkills",
};

/**
 * Everything the agentic API adds to the application details page: the
 * Migration, Plan runs and Skills tabs, and Manage skills in the Actions menu
 * (after Manage credentials, as in the inventory) with its modal.
 */
export const useAgenticApplicationTabs = (
  application: DecoratedApplication | undefined,
  linkCrumbs: BreadcrumbEntry[]
) => {
  const { t } = useTranslation();
  const skills = useManageApplicationSkills();

  return {
    tabTitle: (tab: string) => t(tabTitleKeys[tab]),
    tabContent: (tab: string) => {
      if (application == null) return null;
      switch (tab) {
        case MIGRATION_TAB:
          return (
            <MigrationTab
              application={application}
              applicationId={application.id}
              linkCrumbs={linkCrumbs}
            />
          );
        case "plan-runs":
          return (
            <PlanRunsTab
              linkCrumbs={linkCrumbs}
              applicationId={application.id}
              applicationName={application.name}
            />
          );
        case "skills":
          return (
            <SkillsTab
              linkCrumbs={linkCrumbs}
              applicationId={application.id}
              applicationName={application.name}
              archetypes={application.archetypes ?? []}
              onManageSkills={() => skills.open(application)}
            />
          );
        default:
          return null;
      }
    },
    actionSlots: (app: DecoratedApplication): ApplicationActionSlots => ({
      manage: [skills.action(app)],
    }),
    modals: skills.modal,
  };
};
