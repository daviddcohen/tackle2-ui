import * as React from "react";
import { isAxiosError } from "axios";
import { useTranslation } from "react-i18next";
import {
  Navigate,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import {
  Alert,
  AlertVariant,
  PageSection,
  Tab,
  TabTitleText,
  Tabs,
} from "@patternfly/react-core";
import accessibility from "@patternfly/react-styles/css/utilities/Accessibility/accessibility";

import { DevPaths } from "@app/Paths";
import { useHasSomeScopes } from "@app/auth";
import { PageHeader } from "@app/components/PageHeader";
import { DrawerTabContent, ReviewFields } from "@app/components/detail-drawer";
import {
  DetailTabPanel,
  EntityDetailLoading,
  EntityDetailUnavailable,
} from "@app/components/entity-detail/entity-detail";
import { useBreadcrumbs } from "@app/hooks/useBreadcrumbs";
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

/** The upstream drawer's tabs, then the ones an optional feature adds. */
const UPSTREAM_TABS = {
  details: "terms.details",
  tags: "terms.tags",
  reports: "terms.reports",
  review: "terms.review",
  tasks: "terms.tasks",
  platform: "terms.platform",
} as const;
type UpstreamTab = keyof typeof UPSTREAM_TABS;
const isUpstreamTab = (tab: string): tab is UpstreamTab =>
  Object.hasOwn(UPSTREAM_TABS, tab);

const appDetailTabs = (canReadRuns: boolean): string[] => [
  ...Object.keys(UPSTREAM_TABS),
  ...agenticApplicationTabs(canReadRuns),
];

const TAB_PREFIX = "application-detail";
const panelId = (tab: string) => tabPanelId(TAB_PREFIX, tab);

/**
 * The application route also matches the other single-segment paths under
 * Applications. A segment that is not a number is no application id, so it
 * opens the inventory instead.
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

  // Polling stops by itself once the application cannot be read at all.
  const { application: baseApplication, fetchError: applicationsFetchError } =
    useFetchApplicationById(
      // An id that can never exist is not asked for.
      isValidId ? applicationId : undefined
    );
  const isNotFound = isNotFoundError(applicationsFetchError);
  const { tasks } = useFetchTaskDashboard();
  const baseApplications = React.useMemo(
    () => (baseApplication ? [baseApplication] : []),
    [baseApplication]
  );
  const { applications } = useDecoratedApplications(baseApplications, tasks);
  const application = applications.find((a) => a.id === applicationId);
  const { breadcrumbs, linkCrumbs } = useBreadcrumbs(
    application?.name ?? t("terms.application"),
    [{ title: t("sidebar.applicationInventory"), path: DevPaths.applications }]
  );

  const applicationWriteAccess = useHasSomeScopes(applicationsWriteScopes);
  const actions = useApplicationActions({
    onDeleted: () => navigate(DevPaths.applications),
  });
  const agentic = useAgenticApplicationTabs(application, linkCrumbs);

  // A missing application (404, or an id that can never exist) is the
  // shared not found; any other failure before it loaded is the shared error.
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
  // Until the application is there, the shared loading page.
  if (!application) {
    return <EntityDetailLoading breadcrumbs={breadcrumbs} />;
  }

  // A refresh that failed after the application loaded: said first in the
  // open tab, in its own section like the other detail pages' alerts. Its
  // title is an h2, right under the page's h1.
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
              title={
                <TabTitleText>
                  {isUpstreamTab(tab)
                    ? t(UPSTREAM_TABS[tab])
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
            {/* The upstream tab bodies were written for the drawer, whose
                title is the h2: name each panel so headings go h1, h2, h3. */}
            {isUpstreamTab(tab) && (
              <h2 className={accessibility.screenReader}>
                {t(UPSTREAM_TABS[tab])}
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
