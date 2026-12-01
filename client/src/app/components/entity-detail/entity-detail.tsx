import * as React from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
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
  TabContent,
} from "@patternfly/react-core";
import { SearchIcon } from "@patternfly/react-icons";
import { css } from "@patternfly/react-styles";
import display from "@patternfly/react-styles/css/utilities/Display/display";
import flex from "@patternfly/react-styles/css/utilities/Flex/flex";

import { AppPlaceholder } from "@app/components/AppPlaceholder";
import {
  BreadCrumbPath,
  BreadCrumbPathProps,
} from "@app/components/BreadCrumbPath";
import { StateError } from "@app/components/StateError";
import { disabledActionProps } from "@app/components/action-props";
import { AgenticFetchError } from "@app/components/agentic-fetch-error";
import { tabPanelId } from "@app/hooks/useUrlTab";

/**
 * Shared pieces of the agentic detail and run pages (agent, migration plan,
 * plan run, stage, skill, skill collection): the loading page, the page shown
 * when the entity cannot be displayed, the header "Actions" menu with the
 * same scope and in-use rules as the list pages, and URL-backed tabs.
 */

export interface DetailTabPanelProps {
  prefix: string;
  eventKey: string;
  activeKey: string;
  /**
   * The open panel grows to the bottom of the page, so a `PageSection
   * isFilled` inside it can hold a full height viewer (as on Task details).
   */
  isFilled?: boolean;
  children: React.ReactNode;
}

/**
 * Tab panel rendered outside `<Tabs>` (so it can live in its own PageSection).
 * Only the active panel renders its content. Pair it with `<Tab id={tabPanelId(...)} tabContentId={tabPanelId(...)}>`:
 * every tab's `aria-controls` then points at a panel that exists.
 */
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
      // Only while open: the display utility would override `hidden`.
      className={
        isFilled && isActive
          ? css(display.displayFlex, flex.flexDirectionColumn, flex.flexGrow_1)
          : undefined
      }
    >
      {/* Inactive panels stay in the DOM (empty) so aria-controls resolves;
          TabContent renders nothing at all without children. */}
      {isActive ? children : <React.Fragment />}
    </TabContent>
  );
};

export interface EntityDetailLoadingProps {
  /** The trail with the entity noun as its leaf ("Agent"), since the name is not known yet. */
  breadcrumbs: BreadCrumbPathProps["breadcrumbs"];
}

/**
 * Detail or run page while its entity loads: the breadcrumb and a title
 * skeleton keep the page anchored, then the app spinner.
 */
export const EntityDetailLoading: React.FC<EntityDetailLoadingProps> = ({
  breadcrumbs,
}) => {
  const { t } = useTranslation();
  return (
    <>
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
      <AppPlaceholder />
    </>
  );
};

export interface EntityDetailUnavailableProps {
  breadcrumbs: BreadCrumbPathProps["breadcrumbs"];
  /**
   * The API answered 404 (`isNotFoundError`) or the id can never exist. Every
   * other failure (5xx, network) is the error branch: the trail and the error
   * state.
   */
  isNotFound: boolean;
  notFoundTitle: string;
  notFoundBody: string;
  backLabel: string;
  backPath: string;
  /**
   * The failed read of an agentic entity: the error branch then shows what
   * the Hub answered (`AgenticFetchError`) instead of the generic
   * `StateError`.
   */
  error?: unknown;
  /** Reads the entity again (the error state's Try again). */
  onRetry?: () => void;
}

/** Not found (404 or unusable id) vs API failure (5xx, network). */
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
        <AgenticFetchError error={error} onRetry={onRetry} />
      ) : (
        <StateError />
      )}
    </PageSection>
  );
};

export interface EntityDetailAction {
  key: string;
  label: string;
  onClick: () => void;
  /** When set, the entry stays visible but is aria-disabled with this tooltip. */
  disabledReason?: string;
}

export interface EntityDetailActionsProps {
  /** Entity verbs listed after Edit, for example "Test agent". */
  items?: EntityDetailAction[];
  /** Pass only with the entity's update scope; Edit is omitted without it. */
  onEdit?: () => void;
  /** Pass only with the entity's delete scope; Delete is omitted without it. */
  onDelete?: () => void;
  /** When set (for example in use), Delete stays visible but is aria-disabled with this tooltip. */
  deleteDisabledReason?: string;
  /** When set, Edit stays visible but is aria-disabled with this tooltip. */
  editDisabledReason?: string;
  /**
   * Operator-managed entity: Edit and Delete are aria-disabled with this
   * tooltip (`disabledActionProps`); it wins over `deleteDisabledReason` and
   * `editDisabledReason`.
   */
  managedReason?: string;
}

/**
 * Header "Actions" menu: Edit, the entity verbs from `items`, a separator and
 * Delete, in the same order as the list row menu. Each entry is
 * shown only when its handler is passed, and the menu renders nothing when no
 * entry remains.
 */
export const EntityDetailActions: React.FC<EntityDetailActionsProps> = ({
  items = [],
  onEdit,
  onDelete,
  deleteDisabledReason,
  editDisabledReason,
  managedReason,
}) => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = React.useState(false);

  if (onEdit == null && onDelete == null && items.length === 0) {
    return null;
  }

  // A managed entity cannot be deleted at all, so its reason wins over in-use.
  const deleteBlockedReason = managedReason ?? deleteDisabledReason;
  const hasEntryBeforeDelete = onEdit != null || items.length > 0;

  return (
    <Dropdown
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      onSelect={() => setIsOpen(false)}
      // Back on the toggle once an entry is chosen, so a modal the entry
      // opens returns focus there when it closes.
      shouldFocusToggleOnSelect
      // Aligned to the toggle's right edge: the toggle sits at the right of
      // the header, and a left-aligned menu spills past the content card.
      popperProps={{ position: "end" }}
      toggle={(toggleRef: React.Ref<MenuToggleElement>) => (
        <MenuToggle
          ref={toggleRef}
          variant="secondary"
          onClick={() => setIsOpen((open) => !open)}
          isExpanded={isOpen}
        >
          {t("agentic.common.actions")}
        </MenuToggle>
      )}
    >
      <DropdownList>
        {onEdit != null && (
          <DropdownItem
            key="edit"
            onClick={onEdit}
            {...disabledActionProps(managedReason ?? editDisabledReason)}
          >
            {t("actions.edit")}
          </DropdownItem>
        )}
        {items.map((item) => (
          <DropdownItem
            key={item.key}
            onClick={item.onClick}
            {...disabledActionProps(item.disabledReason)}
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
            {...disabledActionProps(deleteBlockedReason)}
            onClick={onDelete}
          >
            {t("actions.delete")}
          </DropdownItem>
        )}
      </DropdownList>
    </Dropdown>
  );
};
