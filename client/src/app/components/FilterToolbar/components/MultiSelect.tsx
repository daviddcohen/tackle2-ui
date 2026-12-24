import { FC, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Badge,
  Button,
  Label,
  LabelGroup,
  MenuToggle,
  MenuToggleElement,
  MenuToggleProps,
  PopperOptions,
  Select,
  SelectList,
  SelectOption,
  TextInputGroup,
  TextInputGroupMain,
  TextInputGroupUtilities,
} from "@patternfly/react-core";
import { TimesIcon } from "@patternfly/react-icons";
import labelStyles from "@patternfly/react-styles/css/components/Label/label";

import { FilterSelectOptionProps } from "../FilterToolbar";

import {
  claimEscapeForOpenMenu,
  getDisplayValue,
  getDisplayValueForChip,
  getStableIndex,
  noResultsId,
  toDisplayValue,
} from "./selectUtils";
import { useFocusHandlers } from "./useFocusHandlers";

/**
 * A chip shows most values whole and still fits a field on a phone, with room
 * for a count badge.
 */
const CHIP_TEXT_MAX_WIDTH = "min(40ch, calc(50vw - 3rem))";

/** True for a click on the chips' "N more". */
const isOnChipOverflow = ({ target }: React.SyntheticEvent) =>
  target instanceof Element &&
  target.closest(`.${labelStyles.modifiers.overflow}`) != null;

export interface MultiSelectProps {
  isScrollable?: boolean;
  options: FilterSelectOptionProps[];
  values?: string[];
  onSelect: (value?: string) => void;
  onClear: () => void;
  placeholderText?: string;
  isDisabled?: boolean;
  isFullWidth?: boolean;

  ariaLabel?: string;
  /**
   * alias for ariaLabel
   * */
  "aria-label"?: string;
  toggleId: string;
  toggleAriaLabel?: string;
  toggleStatus?: MenuToggleProps["status"];
  /** The name of the input. PatternFly's default is "Type to filter". */
  inputAriaLabel?: string;
  inputAriaDescribedBy?: string;
  isRequired?: boolean;
  popperProps?: PopperOptions;
  hasCheckbox?: boolean;
  hasBadge?: boolean;
  showSelectedInToggle?: boolean;
  closeMenuOnSelect?: boolean;
  hasChips?: boolean;
  maxMenuHeight?: string;
  /**
   * Lets the user add a value that is not in the list; the function gives the
   * text of that last option. Enter picks the typed text. Tab and clicking away
   * do too when it is an option or matches none. Escape drops it.
   */
  createOptionLabel?: (input: string) => string;
  /** Values that cannot be removed. `onClear` has to keep them itself. */
  lockedValues?: string[];
  /**
   * Up to this many values, "N more" unfolds the chips; with more it opens the
   * menu instead.
   */
  maxExpandedChips?: number;
}

export const MultiSelect: FC<MultiSelectProps> = ({
  options,
  ariaLabel,
  "aria-label": htmlAriaLabel,
  values,
  placeholderText,
  onSelect: onSelectCallback,
  isDisabled = false,
  isScrollable = true,
  isFullWidth = true,
  toggleId,
  toggleAriaLabel,
  toggleStatus,
  inputAriaLabel,
  inputAriaDescribedBy,
  isRequired = false,
  popperProps,
  hasCheckbox,
  hasBadge,
  showSelectedInToggle,
  closeMenuOnSelect,
  hasChips = false,
  maxMenuHeight,
  createOptionLabel,
  lockedValues,
  maxExpandedChips,
  onClear,
}: MultiSelectProps): JSX.Element | null => {
  const { t } = useTranslation();
  const [isFilterDropdownOpen, setIsFilterDropdownOpen] = useState(false);
  const textInputRef = useRef<HTMLInputElement>();

  const selectedDisplayValue = showSelectedInToggle
    ? getDisplayValue(values?.[0] ?? "", options)
    : "";
  // Undefined while the user is not typing, so the label of a selected value
  // shows once its option has loaded.
  const [typedValue, setTypedValue] = useState<string>();
  const inputValue =
    typedValue ?? (showSelectedInToggle ? selectedDisplayValue : "");

  // extend "empty" search state: show all options if a value is selected
  const showAllOptions =
    showSelectedInToggle &&
    (!inputValue || inputValue === selectedDisplayValue);

  const typedText = typedValue?.trim() ?? "";
  const createOption: FilterSelectOptionProps | undefined =
    createOptionLabel != null &&
    typedText !== "" &&
    !options.some(
      (option) =>
        option.value === typedText || toDisplayValue(option) === typedText
    )
      ? { value: typedText, label: createOptionLabel(typedText) }
      : undefined;
  const allOptions = createOption ? [...options, createOption] : options;

  const filteredOptions = options?.filter(
    (opt) =>
      showAllOptions ||
      [toDisplayValue(opt), opt.groupLabel, opt.matchText]
        .filter(Boolean)
        .map((it) => it.toLocaleLowerCase())
        .some((it) => it.includes(inputValue?.trim().toLowerCase() ?? ""))
  );
  if (createOption) filteredOptions.push(createOption);
  // What leaving the field picks.
  const commitOnLeave =
    createOptionLabel == null || typedText === ""
      ? undefined
      : createOption != null
        ? filteredOptions.length === 1
          ? createOption
          : undefined
        : options.find(
            (option) =>
              option.value === typedText || toDisplayValue(option) === typedText
          );

  const isLocked = (value: string) => lockedValues?.includes(value) ?? false;
  // A disabled field has no menu to open, so its chips unfold.
  const areChipsKeptFolded =
    !isDisabled &&
    maxExpandedChips != null &&
    (values?.length ?? 0) > maxExpandedChips;
  const hasRemovableValue = values?.some((value) => !isLocked(value)) ?? false;

  const onSelect = (value: string | undefined) => {
    if (!value || value === noResultsId(toggleId) || isLocked(value)) {
      return;
    }

    onSelectCallback(value);
    if (showSelectedInToggle) {
      setTypedValue(undefined);
    }
    if (closeMenuOnSelect) {
      closeMenu();
    }
  };

  const closeMenu = () => {
    setIsFilterDropdownOpen(false);
    resetActiveAndFocusedItem();
    textInputRef?.current?.focus();
  };

  const setInputToSelected = () => {
    if (showSelectedInToggle) {
      setTypedValue(undefined);
    }
  };

  const {
    focusedItemIndex,
    focusedItem,
    activeItemId,
    resetActiveAndFocusedItem,
    moveFocusedItemIndex,
  } = useFocusHandlers({
    filteredOptions,
    options: allOptions,
    idPrefix: toggleId,
  });

  const onInputKeyDown = (
    event: React.KeyboardEvent<HTMLInputElement | HTMLDivElement>
  ) => {
    switch (event.key) {
      case "Enter":
        // On a chip's button, Enter clicks the button.
        if (event.target instanceof HTMLButtonElement) return;
        event.preventDefault();
        if (
          isFilterDropdownOpen &&
          focusedItem &&
          !focusedItem.optionProps?.isAriaDisabled
        ) {
          onSelect(focusedItem.value);
        } else if (commitOnLeave) {
          onSelect(commitOnLeave.value);
        } else if (createOption) {
          onSelect(createOption.value);
        } else if (!isFilterDropdownOpen) {
          setIsFilterDropdownOpen(true);
          moveFocusedItemIndex("ArrowDown");
        }
        break;
      case "ArrowUp":
      case "ArrowDown":
        if (!isFilterDropdownOpen) {
          setIsFilterDropdownOpen(true);
        }
        moveFocusedItemIndex(event.key);
        break;
    }
  };

  const onOpenChangeKeyDown = (
    isOpen: boolean,
    event: React.KeyboardEvent<HTMLInputElement | HTMLDivElement>
  ) => {
    if (!isOpen || !["Tab", "Escape"].includes(event.key)) {
      return;
    }
    if ("Escape" === event.key) {
      // prevent closing the modal(ESC)
      event.preventDefault();
      event.stopPropagation();
    }

    setIsFilterDropdownOpen(false);
    resetActiveAndFocusedItem();
    if (event.key === "Tab") {
      if (commitOnLeave) onSelect(commitOnLeave.value);
      else if (createOptionLabel != null) setInputToSelected();
    } else if (createOptionLabel != null) {
      setInputToSelected();
    }
  };

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (claimEscapeForOpenMenu(event, isFilterDropdownOpen)) {
      closeMenu();
      setInputToSelected();
    }
  };

  const onClearButtonClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    onClear();
    setTypedValue(undefined);
    resetActiveAndFocusedItem();
    textInputRef?.current?.focus();
  };

  const onTextInputChange = (
    _event: React.FormEvent<HTMLInputElement>,
    newInputValue: string
  ) => {
    setTypedValue(newInputValue);
    if (!isFilterDropdownOpen) {
      setIsFilterDropdownOpen(true);
    }
    resetActiveAndFocusedItem();

    if (
      showSelectedInToggle &&
      createOptionLabel == null &&
      newInputValue?.trim() !== selectedDisplayValue?.trim()
    ) {
      onSelectCallback(undefined);
    }
  };

  const onToggleClick = () => {
    setIsFilterDropdownOpen((isOpen) => !isOpen);
    textInputRef?.current?.focus();
  };

  const toggle = (toggleRef: React.Ref<MenuToggleElement>) => (
    <MenuToggle
      ref={toggleRef}
      ouiaId={toggleId}
      aria-label={toggleAriaLabel}
      variant="typeahead"
      status={toggleStatus}
      onClick={onToggleClick}
      isExpanded={isFilterDropdownOpen}
      isDisabled={isDisabled}
      isFullWidth={isFullWidth}
    >
      <TextInputGroup isPlain isDisabled={isDisabled}>
        <TextInputGroupMain
          value={inputValue}
          onClick={(event) => {
            if (maxExpandedChips != null && isOnChipOverflow(event)) return;
            setIsFilterDropdownOpen(true);
          }}
          onChange={onTextInputChange}
          onKeyDown={onInputKeyDown}
          onKeyDownCapture={(event) =>
            onOpenChangeKeyDown(isFilterDropdownOpen, event)
          }
          inputId={`${toggleId}-input`}
          {...(inputAriaLabel != null && { "aria-label": inputAriaLabel })}
          inputProps={
            inputAriaDescribedBy == null && !isRequired && !hasCheckbox
              ? undefined
              : {
                  // A combobox opens a listbox unless it says otherwise.
                  ...(hasCheckbox && { "aria-haspopup": "menu" }),
                  ...(inputAriaDescribedBy != null && {
                    "aria-describedby": inputAriaDescribedBy,
                  }),
                  ...(isRequired && { "aria-required": true }),
                }
          }
          autoComplete="off"
          innerRef={textInputRef}
          placeholder={placeholderText}
          {...(activeItemId && { "aria-activedescendant": activeItemId })}
          role="combobox"
          isExpanded={isFilterDropdownOpen}
          aria-controls={`${toggleId}-listbox`}
        >
          {hasChips && (
            <LabelGroup
              // Folds the chips again when they become too many to show.
              key={areChipsKeptFolded ? "folded" : "expandable"}
              aria-label="Current selections"
              expandedText={t("terms.showLess")}
              data-ouia-component-id={`${toggleId}-chip-group`}
              onClickCapture={
                areChipsKeptFolded
                  ? (event) => {
                      if (!isOnChipOverflow(event)) return;
                      event.stopPropagation();
                      setIsFilterDropdownOpen(true);
                      textInputRef?.current?.focus();
                    }
                  : undefined
              }
            >
              {values?.map((value) => (
                <Label
                  variant="outline"
                  key={value}
                  // A long chip does not wrap and would push the chips out of
                  // the field on the left. The label shows the full text in a
                  // tooltip.
                  textMaxWidth={CHIP_TEXT_MAX_WIDTH}
                  closeBtnAriaLabel={
                    isLocked(value)
                      ? undefined
                      : t("terms.removeSelection", {
                          name: getDisplayValue(value, options),
                        })
                  }
                  /**
                   * for testing purposes, we cannot rely on text inside the chip as
                   * it can be truncated
                   * ouiaId is not used as it is used 2x in the chip:
                   * outer div and button
                   * aria-label is not used at the chip level
                   * as a workaround, we use a span with the aria-label
                   */
                  onClose={
                    isLocked(value)
                      ? undefined
                      : (ev) => {
                          ev.stopPropagation();
                          onSelect(value);
                          // The focused button is removed with its chip.
                          textInputRef?.current?.focus();
                        }
                  }
                  closeBtnProps={{ isDisabled }}
                >
                  <span aria-label={getDisplayValue(value, options)}>
                    {getDisplayValueForChip(value, options)}
                  </span>
                </Label>
              ))}
            </LabelGroup>
          )}
        </TextInputGroupMain>

        <TextInputGroupUtilities>
          {(!!inputValue || hasRemovableValue) && (
            <Button
              icon={<TimesIcon aria-hidden />}
              variant="plain"
              onClick={onClearButtonClick}
              isDisabled={isDisabled}
              ouiaId={`${toggleId}-clear-button`}
              aria-label={t("actions.clearInputValue")}
            />
          )}
          {values?.length && hasBadge ? (
            <Badge
              isRead
              aria-label={t("composed.selectedCount", {
                count: values.length,
              })}
            >
              {values.length}
            </Badge>
          ) : null}
        </TextInputGroupUtilities>
      </TextInputGroup>
    </MenuToggle>
  );

  return (
    <Select
      isScrollable={isScrollable}
      maxMenuHeight={maxMenuHeight}
      popperProps={popperProps}
      toggle={toggle}
      selected={values}
      onOpenChange={(isOpen) => {
        if (isOpen) {
          return;
        }
        closeMenu();
        if (commitOnLeave) onSelect(commitOnLeave.value);
        else setInputToSelected();
      }}
      onSelect={(_, selection) => onSelect(selection as string)}
      isOpen={isFilterDropdownOpen}
      variant="typeahead"
      // Options with checkboxes are menu items, which a listbox cannot hold.
      role={hasCheckbox ? "menu" : undefined}
    >
      <SelectList
        id={`${toggleId}-listbox`}
        aria-label={ariaLabel || htmlAriaLabel}
        // Focus can be on an option while the menu is open.
        onKeyDownCapture={onMenuKeyDown}
      >
        {filteredOptions.map(
          ({ groupLabel, label, value, optionProps = {} }, index) => (
            <SelectOption
              {...optionProps}
              {...(!optionProps.isDisabled && { hasCheckbox })}
              key={value}
              id={`${toggleId}-${getStableIndex(value, allOptions)}`}
              value={value}
              isFocused={focusedItemIndex === index}
              isSelected={values?.includes(value)}
              ref={null}
            >
              {!!groupLabel && <Label>{groupLabel}</Label>} {label ?? value}
            </SelectOption>
          )
        )}
        {filteredOptions.length === 0 && (
          <SelectOption
            isDisabled
            hasCheckbox={false}
            key={noResultsId(toggleId)}
            value={noResultsId(toggleId)}
            isSelected={false}
          >
            {t("message.noResultsFoundBodyFor", { input: inputValue })}
          </SelectOption>
        )}
      </SelectList>
    </Select>
  );
};
