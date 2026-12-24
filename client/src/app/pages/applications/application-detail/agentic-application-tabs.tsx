import * as React from "react";
import { useTranslation } from "react-i18next";

import { isAgenticEnabled } from "@app/Constants";
import { capabilities } from "@app/agentic/capabilities";
import { MIGRATION_TAB } from "@app/pages/applications/paths";

import { ApplicationActionSlots } from "../application-actions/use-application-actions";
import { useManageApplicationSkills } from "../components/agentic-migration/use-manage-application-skills";
import { DecoratedApplication } from "../useDecoratedApplications";

import { MigrationTab } from "./components/migration-tab";
import { PlanRunsTab } from "./components/plan-runs-tab";
import { SkillsTab } from "./components/skills-tab";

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

/** What the agentic API adds to the application details page. */
export const useAgenticApplicationTabs = (
  application: DecoratedApplication | undefined
) => {
  const { t } = useTranslation();
  const skills = useManageApplicationSkills();
  const [isRunDialogOpen, setIsRunDialogOpen] = React.useState(false);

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
              onRunDialogChange={setIsRunDialogOpen}
            />
          );
        case "plan-runs":
          return (
            <PlanRunsTab
              applicationId={application.id}
              applicationName={application.name}
              application={application}
              onRunDialogChange={setIsRunDialogOpen}
            />
          );
        case "skills":
          return (
            <SkillsTab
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
    /** A dialog with unsaved input is open. */
    isFormOpen: skills.isOpen || isRunDialogOpen,
  };
};
