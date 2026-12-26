import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Divider,
  Menu,
  MenuContainer,
  MenuContent,
  MenuSearch,
  MenuSearchInput,
  MenuToggle,
  SearchInput,
  SelectList,
  SelectOption,
  onToggleArrowKeydownDefault,
} from "@patternfly/react-core";
import alignStyles from "@patternfly/react-styles/css/utilities/Alignment/alignment";

import { EntityId } from "@app/agentic";

import { MENU_HEIGHT, inRunDialog } from "./run-dialog-elements";

/** The value of the last option, which lists every plan. */
const SHOW_ALL = "show-all";

/** A list of every plan longer than this has a search field. */
const LONG_LIST = 10;

export interface MigrationPlanOption {
  id: EntityId;
  name: string;
  /** Under its name: how many applications get it, or why it cannot run. */
  description?: string;
  isDisabled?: boolean;
}

/**
 * Tab closes the menu and goes back to its toggle, as in PatternFly's
 * Select: a MenuContainer lets the browser move on from there as well.
 */
const holdTab = (event: React.KeyboardEvent) => {
  if (event.key === "Tab") event.preventDefault();
};

/** The search field of a long list, ready to type in as the list shows. */
const PlanSearch: React.FC<{
  value: string;
  onChange: (value: string) => void;
  menuRef: React.RefObject<HTMLDivElement>;
}> = ({ value, onChange, menuRef }) => {
  const { t } = useTranslation();
  const inputRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);
  return (
    <>
      <MenuSearch>
        <MenuSearchInput>
          <SearchInput
            ref={inputRef}
            value={value}
            placeholder={t("agentic.plan.filterByName")}
            aria-label={t("agentic.plan.filterByName")}
            onChange={(_event, next) => onChange(next)}
            onClear={(event) => {
              // The button goes away: the menu would take it for a click
              // outside.
              event.stopPropagation();
              onChange("");
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                // The menu's own arrow keys would move on by one more.
                event.stopPropagation();
                onToggleArrowKeydownDefault(event.nativeEvent, menuRef);
              }
            }}
          />
        </MenuSearchInput>
      </MenuSearch>
      <Divider />
    </>
  );
};

/**
 * A menu of migration plans. It opens on the possible ones, and its last option
 * lists every plan instead; with none possible it opens on all. PatternFly's
 * Menu in a MenuContainer, not its Select: the search field stays above the
 * list while the list scrolls.
 */
export const MigrationPlanSelect: React.FC<{
  id: string;
  /** The accessible name of the toggle and its list. */
  label: string;
  /** What the toggle says while no plan is selected. */
  placeholder: string;
  possible: readonly MigrationPlanOption[];
  all: readonly MigrationPlanOption[];
  /** The chosen plan. */
  selected?: { id: EntityId; name: string };
  /** Where it is: in a form, a table's row or the toolbar above the table. */
  place: "form" | "row" | "toolbar";
  isDisabled?: boolean;
  /** `isFromAll`: picked from the list of every plan. */
  onSelect: (planId: EntityId, isFromAll: boolean) => void;
  /** Takes the selected plan back: the menu then has "None". */
  onClear?: () => void;
}> = ({
  id,
  label,
  placeholder,
  possible,
  all,
  selected,
  place,
  isDisabled = false,
  onSelect,
  onClear,
}) => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = React.useState(false);
  const [isAllShown, setAllShown] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const hasSearch = isAllShown && all.length > LONG_LIST;
  const menuRef = React.useRef<HTMLDivElement>(null);
  const toggleRef = React.useRef<HTMLButtonElement>(null);
  const setOpen = (next: boolean) => {
    if (next) {
      setSearch("");
      setAllShown(
        possible.length === 0 ||
          (selected != null && !possible.some(({ id }) => id === selected.id))
      );
    }
    setIsOpen(next);
  };
  // After the click: PatternFly closes a menu whose clicked option is gone
  // by the time it looks for clicks outside.
  const showAll = () => window.setTimeout(() => setAllShown(true));
  // The clicked option is gone with the old list, so focus moves to the first
  // plan. A layout effect does it before the user can pick one. A long list
  // focuses its search field instead.
  React.useLayoutEffect(() => {
    if (isAllShown && !hasSearch) {
      menuRef.current
        ?.querySelector<HTMLElement>("[role=option]:not([disabled])")
        ?.focus();
    }
  }, [isAllShown, hasSearch]);
  const isInToolbar = place === "toolbar";
  const toggleText = selected?.name ?? placeholder;
  const shown = (isAllShown ? all : possible).filter(
    ({ name }) =>
      !hasSearch || name.toLowerCase().includes(search.trim().toLowerCase())
  );
  return (
    <MenuContainer
      isOpen={isOpen}
      onOpenChange={setOpen}
      shouldFocusFirstItemOnOpen={!hasSearch}
      popperProps={{
        appendTo: inRunDialog,
        preventOverflow: true,
        maxWidth: "20rem",
      }}
      toggleRef={toggleRef}
      toggle={
        <MenuToggle
          ref={toggleRef}
          id={`${id}-toggle`}
          {...(place === "row" && {
            variant: "plainText",
            size: "sm",
            className: alignStyles.textAlignStart,
            isPlaceholder: selected == null,
          })}
          {...(isInToolbar && { variant: "secondary" })}
          isFullWidth={place === "form"}
          isDisabled={isDisabled}
          aria-label={
            isInToolbar
              ? label
              : t("agentic.runWizard.selectValue", {
                  label,
                  value: toggleText,
                })
          }
          onClick={() => setOpen(!isOpen)}
          onKeyDown={isOpen ? holdTab : undefined}
          isExpanded={isOpen}
        >
          {toggleText}
        </MenuToggle>
      }
      menuRef={menuRef}
      menu={
        <Menu
          ref={menuRef}
          id={`${id}-select`}
          role="listbox"
          selected={selected?.id}
          onSelect={(_event, value) => {
            if (value === SHOW_ALL) {
              showAll();
              return;
            }
            setIsOpen(false);
            toggleRef.current?.focus();
            if (value != null) onSelect(String(value), isAllShown);
          }}
          onKeyDown={holdTab}
          isScrollable
        >
          {hasSearch && (
            <PlanSearch value={search} onChange={setSearch} menuRef={menuRef} />
          )}
          {/* The menu above the table is as high as the window allows, so that
              the last option shows without scrolling where it can. */}
          <MenuContent
            maxMenuHeight={
              isInToolbar && !hasSearch
                ? "max(36vh, 100vh - 22rem)"
                : MENU_HEIGHT
            }
          >
            <SelectList aria-label={label}>
              {shown.map((option) => (
                <SelectOption
                  key={option.id}
                  value={option.id}
                  description={option.description}
                  isAriaDisabled={option.isDisabled}
                >
                  {option.name}
                </SelectOption>
              ))}
              {isAllShown && shown.length === 0 && (
                <SelectOption isAriaDisabled>
                  {hasSearch
                    ? t("message.noResultsFoundBodyFor", { input: search })
                    : t("agentic.plan.emptyTitle")}
                </SelectOption>
              )}
              {onClear != null && selected != null && (
                <SelectOption onClick={onClear}>{t("terms.none")}</SelectOption>
              )}
              {!isAllShown && (
                <>
                  <Divider component="li" />
                  <SelectOption value={SHOW_ALL} isLoadButton>
                    {t("agentic.runWizard.showAllPlans")}
                  </SelectOption>
                </>
              )}
            </SelectList>
          </MenuContent>
        </Menu>
      }
    />
  );
};
