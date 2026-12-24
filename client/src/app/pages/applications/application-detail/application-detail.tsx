import * as React from "react";
import { isAxiosError } from "axios";
import { useTranslation } from "react-i18next";
import { Navigate, useLocation, useNavigate, useParams } from "react-router";
import {
  Alert,
  AlertVariant,
  PageSection,
  Tab,
  TabTitleText,
  Tabs,
  isElementInView,
} from "@patternfly/react-core";
import accessibility from "@patternfly/react-styles/css/utilities/Accessibility/accessibility";

import { DevPaths } from "@app/Paths";
import { useHasSomeScopes } from "@app/auth";
import { BreadCrumbPathProps } from "@app/components/BreadCrumbPath";
import { PageHeader } from "@app/components/PageHeader";
import { DrawerTabContent, ReviewFields } from "@app/components/detail-drawer";
import {
  DetailTabPanel,
  EntityDetailLoading,
  EntityDetailUnavailable,
} from "@app/components/entity-detail/entity-detail";
import { tabPanelId, useUrlTab } from "@app/hooks/useUrlTab";
import { useFetchApplicationById } from "@app/queries/applications";
import { isNotFoundError } from "@app/queries/retry";
import { useFetchTaskDashboard } from "@app/queries/tasks";
import {
  agenticWorkflowRunsReadScopes,
  applicationsWriteScopes,
} from "@app/scopes";
import { getAxiosErrorMessage } from "@app/utils/utils";

import { ApplicationActionsDropdown } from "../application-actions/application-actions-dropdown";
import { useApplicationActions } from "../application-actions/use-application-actions";
import { TabDetailsContent } from "../application-detail-drawer/tab-details-content";
import { TabPlatformContent } from "../application-detail-drawer/tab-platform-content";
import { TabReportsContent } from "../application-detail-drawer/tab-reports-contents";
import { TabTagsContent } from "../application-detail-drawer/tab-tags-content";
import { TabTasksContent } from "../application-detail-drawer/tab-tasks-content";
import { useDecoratedApplications } from "../useDecoratedApplications";

import {
  agenticApplicationTabs,
  useAgenticApplicationTabs,
} from "./agentic-application-tabs";

const GENERAL_TABS = {
  details: "terms.details",
  tags: "terms.tags",
  reports: "terms.reports",
  review: "terms.review",
  tasks: "terms.tasks",
  platform: "terms.platform",
} as const;
type GeneralTab = keyof typeof GENERAL_TABS;
const isGeneralTab = (tab: string): tab is GeneralTab =>
  Object.hasOwn(GENERAL_TABS, tab);

const appDetailTabs = (canReadRuns: boolean): string[] => [
  ...Object.keys(GENERAL_TABS),
  ...agenticApplicationTabs(canReadRuns),
];

const TAB_PREFIX = "application-detail";
const panelId = (tab: string) => tabPanelId(TAB_PREFIX, tab);

/**
 * PatternFly does not scroll to the open tab, which a phone would then hide.
 * A tab in view stays as it is, because the browser starts the next Tab key
 * press at an element scrolled into view.
 */
const scrollTabIntoView = (tab: HTMLElement | null) => {
  const tabList = tab?.closest<HTMLElement>('[role="tablist"]');
  if (tab != null && tabList != null && !isElementInView(tabList, tab, false)) {
    tab.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }
};

/**
 * This route also matches the other paths directly under Applications. They
 * open the inventory, because an application id is always a number.
 */
const ApplicationDetailRoute: React.FC = () => {
  const { applicationId } = useParams<"applicationId">();
  const { search } = useLocation();
  if (applicationId == null || !/^\d+$/.test(applicationId)) {
    return (
      <Navigate to={{ pathname: DevPaths.applications, search }} replace />
    );
  }
  return <ApplicationDetail applicationId={Number(applicationId)} />;
};

const ApplicationDetail: React.FC<{ applicationId: number }> = ({
  applicationId,
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const isValidId = Number.isSafeInteger(applicationId);

  const canReadRuns = useHasSomeScopes(agenticWorkflowRunsReadScopes);
  const tabs = appDetailTabs(canReadRuns);
  const [activeTab, setActiveTab] = useUrlTab(tabs, "details");

  const { application: baseApplication, fetchError: applicationsFetchError } =
    useFetchApplicationById(isValidId ? applicationId : undefined);
  const isNotFound = isNotFoundError(applicationsFetchError);
  const { tasks } = useFetchTaskDashboard();
  const baseApplications = React.useMemo(
    () => (baseApplication ? [baseApplication] : []),
    [baseApplication]
  );
  const { applications } = useDecoratedApplications(baseApplications, tasks);
  const lastApplication = applications.find((a) => a.id === applicationId);
  const actions = useApplicationActions({
    onDeleted: () => navigate(DevPaths.applications),
  });
  const agentic = useAgenticApplicationTabs(lastApplication);
  // The application was deleted since it was read. Keep the page while a form
  // is open, so that the user does not lose what they typed, and while the
  // page's own delete is running.
  const application =
    isNotFound &&
    !actions.isFormOpen &&
    !agentic.isFormOpen &&
    !actions.isDeleting
      ? undefined
      : lastApplication;
  const breadcrumbs: BreadCrumbPathProps["breadcrumbs"] = [
    { title: t("terms.applications"), path: DevPaths.applications },
    { title: application?.name ?? t("terms.application") },
  ];

  const applicationWriteAccess = useHasSomeScopes(applicationsWriteScopes);

  if (!isValidId || (applicationsFetchError != null && !application)) {
    return (
      <EntityDetailUnavailable
        breadcrumbs={breadcrumbs}
        isNotFound={!isValidId || isNotFound}
        notFoundTitle={t("message.applicationNotFound")}
        notFoundBody={t("message.applicationNotFoundBody")}
        backLabel={t("actions.backToApplicationInventory")}
        backPath={DevPaths.applications}
      />
    );
  }
  if (!application) {
    return <EntityDetailLoading breadcrumbs={breadcrumbs} />;
  }

  // A refresh failed after the application had loaded.
  const loadErrorAlert = applicationsFetchError != null && (
    <PageSection hasBodyWrapper={false}>
      <Alert
        isInline
        variant={AlertVariant.danger}
        title={t("message.applicationLoadError")}
        component="h2"
      >
        {isAxiosError(applicationsFetchError) &&
          getAxiosErrorMessage(applicationsFetchError)}
      </Alert>
    </PageSection>
  );

  const tabContent = (tab: string) => {
    switch (tab) {
      case "details":
        return (
          <TabDetailsContent
            application={application}
            onEditClick={
              applicationWriteAccess
                ? () => actions.editApplication(application)
                : undefined
            }
          />
        );
      case "tags":
        return <TabTagsContent application={application} />;
      case "reports":
        return <TabReportsContent application={application} />;
      case "review":
        return (
          <DrawerTabContent>
            <ReviewFields application={application} />
          </DrawerTabContent>
        );
      case "tasks":
        return <TabTasksContent application={application} />;
      case "platform":
        return <TabPlatformContent application={application} />;
      default:
        return agentic.tabContent(tab);
    }
  };

  return (
    <>
      <PageSection hasBodyWrapper={false}>
        <PageHeader
          title={application.name}
          breadcrumbs={breadcrumbs}
          btnActions={
            <ApplicationActionsDropdown
              groups={actions.getActionGroups(
                application,
                agentic.actionSlots(application)
              )}
            />
          }
        />
      </PageSection>

      <PageSection hasBodyWrapper={false} type="tabs">
        <Tabs
          usePageInsets
          activeKey={activeTab}
          onSelect={(_e, key) => setActiveTab(key)}
          tabListAriaLabel={t("titles.applicationDetails")}
        >
          {tabs.map((tab) => (
            <Tab
              key={tab}
              eventKey={tab}
              id={panelId(tab)}
              tabContentId={panelId(tab)}
              innerRef={tab === activeTab ? scrollTabIntoView : undefined}
              title={
                <TabTitleText>
                  {isGeneralTab(tab)
                    ? t(GENERAL_TABS[tab])
                    : agentic.tabTitle(tab)}
                </TabTitleText>
              }
            />
          ))}
        </Tabs>
      </PageSection>

      {/* Only the open tab renders, so only its queries load. */}
      {tabs.map((tab) => (
        <DetailTabPanel
          key={tab}
          prefix={TAB_PREFIX}
          eventKey={tab}
          activeKey={activeTab}
        >
          {loadErrorAlert}
          <PageSection hasBodyWrapper={false}>
            {/* The headings inside these tabs start at h3. */}
            {isGeneralTab(tab) && (
              <h2 className={accessibility.screenReader}>
                {t(GENERAL_TABS[tab])}
              </h2>
            )}
            {tabContent(tab)}
          </PageSection>
        </DetailTabPanel>
      ))}

      {actions.modals}
      {agentic.modals}
    </>
  );
};

export default ApplicationDetailRoute;
