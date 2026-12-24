import * as React from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import {
  Button,
  Divider,
  Dropdown,
  DropdownItem,
  DropdownList,
  EmptyState,
  EmptyStateActions,
  EmptyStateBody,
  EmptyStateFooter,
  MenuToggle,
  MenuToggleElement,
  PageSection,
  Skeleton,
  Stack,
  StackItem,
  Tab,
  TabContent,
  TabTitleText,
  Tabs,
} from "@patternfly/react-core";
import { SearchIcon } from "@patternfly/react-icons";
import { css } from "@patternfly/react-styles";
import display from "@patternfly/react-styles/css/utilities/Display/display";
import flex from "@patternfly/react-styles/css/utilities/Flex/flex";

import {
  BreadCrumbPath,
  BreadCrumbPathProps,
} from "@app/components/BreadCrumbPath";
import { StateError } from "@app/components/StateError";
import { disabledActionProps } from "@app/components/action-props";
import { AgenticFetchError } from "@app/components/agentic-fetch-error";
import { tabPanelId } from "@app/hooks/useUrlTab";

export interface DetailTabsProps<T extends string> {
  prefix: string;
  activeKey: T;
  onSelect: (key: string | number) => void;
  ariaLabel: string;
  tabs: { key: T; title: string }[];
}

export const DetailTabs = <T extends string>({
  prefix,
  activeKey,
  onSelect,
  ariaLabel,
  tabs,
}: DetailTabsProps<T>) => (
  <PageSection hasBodyWrapper={false} type="tabs">
    <Tabs
      usePageInsets
      activeKey={activeKey}
      onSelect={(_e, key) => onSelect(key)}
      tabListAriaLabel={ariaLabel}
    >
      {tabs.map(({ key, title }) => (
        <Tab
          key={key}
          eventKey={key}
          id={tabPanelId(prefix, key)}
          tabContentId={tabPanelId(prefix, key)}
          title={<TabTitleText>{title}</TabTitleText>}
        />
      ))}
    </Tabs>
  </PageSection>
);

export interface DetailTabPanelProps {
  prefix: string;
  eventKey: string;
  activeKey: string;
  /** Lets a viewer inside the panel fill the height of the page. */
  isFilled?: boolean;
  children: React.ReactNode;
}

/** A tab panel outside `<Tabs>`, in a page section of its own. */
export const DetailTabPanel: React.FC<DetailTabPanelProps> = ({
  prefix,
  eventKey,
  activeKey,
  isFilled,
  children,
}) => {
  const id = tabPanelId(prefix, eventKey);
  const isActive = eventKey === activeKey;
  return (
    <TabContent
      id={id}
      eventKey={eventKey}
      aria-labelledby={`pf-tab-${eventKey}-${id}`}
      hidden={!isActive}
      // The display utility overrides `hidden`, so set it only while open.
      className={
        isFilled && isActive
          ? css(display.displayFlex, flex.flexDirectionColumn, flex.flexGrow_1)
          : undefined
      }
    >
      {/* `TabContent` renders nothing without children, and the tab's
          `aria-controls` needs the panel. */}
      {isActive ? children : <React.Fragment />}
    </TabContent>
  );
};

export interface EntityDetailLoadingProps {
  breadcrumbs: BreadCrumbPathProps["breadcrumbs"];
}

export const EntityDetailLoading: React.FC<EntityDetailLoadingProps> = ({
  breadcrumbs,
}) => {
  const { t } = useTranslation();
  return (
    <PageSection hasBodyWrapper={false}>
      <Stack hasGutter>
        <StackItem>
          <BreadCrumbPath breadcrumbs={breadcrumbs} />
        </StackItem>
        <StackItem>
          <Skeleton
            fontSize="2xl"
            width="30%"
            screenreaderText={t("terms.loading")}
          />
        </StackItem>
      </Stack>
    </PageSection>
  );
};

export interface EntityDetailUnavailableProps {
  breadcrumbs: BreadCrumbPathProps["breadcrumbs"];
  /** The entity does not exist. False for every other failure. */
  isNotFound: boolean;
  notFoundTitle: string;
  notFoundBody: string;
  backLabel: string;
  backPath: string;
  /** The failed read of an agentic entity, to show what the Hub answered. */
  error?: unknown;
  onRetry?: () => void;
}

export const EntityDetailUnavailable: React.FC<
  EntityDetailUnavailableProps
> = ({
  breadcrumbs,
  isNotFound,
  notFoundTitle,
  notFoundBody,
  backLabel,
  backPath,
  error,
  onRetry,
}) => {
  const navigate = useNavigate();
  return (
    <PageSection hasBodyWrapper={false}>
      <BreadCrumbPath breadcrumbs={breadcrumbs} />
      {isNotFound ? (
        <EmptyState
          headingLevel="h1"
          icon={SearchIcon}
          titleText={notFoundTitle}
        >
          <EmptyStateBody>{notFoundBody}</EmptyStateBody>
          <EmptyStateFooter>
            <EmptyStateActions>
              <Button variant="primary" onClick={() => navigate(backPath)}>
                {backLabel}
              </Button>
            </EmptyStateActions>
          </EmptyStateFooter>
        </EmptyState>
      ) : error != null ? (
        <AgenticFetchError error={error} onRetry={onRetry} headingLevel="h1" />
      ) : (
        <StateError />
      )}
    </PageSection>
  );
};

export const HeaderActionsMenu: React.FC<{
  label: string;
  children: React.ReactNode;
}> = ({ label, children }) => {
  const [isOpen, setIsOpen] = React.useState(false);
  return (
    <Dropdown
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      onSelect={() => setIsOpen(false)}
      // Focus returns to the toggle, so a dialog that an item opens can return
      // it there too.
      shouldFocusToggleOnSelect
      // The toggle is at the right edge of the page, where a menu aligned to its
      // left would not fit.
      popperProps={{ position: "end" }}
      toggle={(toggleRef: React.Ref<MenuToggleElement>) => (
        <MenuToggle
          ref={toggleRef}
          variant="secondary"
          onClick={() => setIsOpen((open) => !open)}
          isExpanded={isOpen}
        >
          {label}
        </MenuToggle>
      )}
    >
      <DropdownList>{children}</DropdownList>
    </Dropdown>
  );
};

export interface EntityDetailAction {
  key: string;
  label: string;
  onClick: () => void;
  /** Disables the item and says why. */
  disabledReason?: string;
}

export interface EntityDetailActionsProps {
  items?: EntityDetailAction[];
  /** Leave it out when the user may not edit. */
  onEdit?: () => void;
  /** Leave it out when the user may not delete. */
  onDelete?: () => void;
  deleteDisabledReason?: string;
  /**
   * Disables Edit and Delete for an entity that Konveyor manages. It wins over
   * `deleteDisabledReason`.
   */
  managedReason?: string;
}

/**
 * On a phone there is no room for a centered tooltip, or for one on the left.
 */
const REASON_POSITION = "top-end";

/**
 * The Actions menu of a page header: only the actions that are passed, and no
 * menu when there are none.
 */
export const EntityDetailActions: React.FC<EntityDetailActionsProps> = ({
  items = [],
  onEdit,
  onDelete,
  deleteDisabledReason,
  managedReason,
}) => {
  const { t } = useTranslation();

  if (onEdit == null && onDelete == null && items.length === 0) {
    return null;
  }

  const deleteBlockedReason = managedReason ?? deleteDisabledReason;
  const hasEntryBeforeDelete = onEdit != null || items.length > 0;

  return (
    <HeaderActionsMenu label={t("agentic.common.actions")}>
      {onEdit != null && (
        <DropdownItem
          key="edit"
          onClick={onEdit}
          {...disabledActionProps(managedReason, REASON_POSITION)}
        >
          {t("actions.edit")}
        </DropdownItem>
      )}
      {items.map((item) => (
        <DropdownItem
          key={item.key}
          onClick={item.onClick}
          {...disabledActionProps(item.disabledReason, REASON_POSITION)}
        >
          {item.label}
        </DropdownItem>
      ))}
      {onDelete != null && hasEntryBeforeDelete && (
        <Divider component="li" key="separator" />
      )}
      {onDelete != null && (
        <DropdownItem
          key="delete"
          isDanger={deleteBlockedReason == null}
          {...disabledActionProps(deleteBlockedReason, REASON_POSITION)}
          onClick={onDelete}
        >
          {t("actions.delete")}
        </DropdownItem>
      )}
    </HeaderActionsMenu>
  );
};
