import * as React from "react";
import {
  FormHelperText,
  HelperText,
  HelperTextItem,
} from "@patternfly/react-core";

import { FilterSelectOptionProps } from "@app/components/FilterToolbar/FilterToolbar";
import { MultiSelect } from "@app/components/FilterToolbar/components/MultiSelect";
import {
  PICKER_MENU_HEIGHT,
  PICKER_MENU_POPPER,
} from "@app/pages/agentic/components/picker-menu";
import { isSameSet } from "@app/utils/utils";

/**
 * An entity that holds the edited one, where the membership is stored: a
 * skill collection holds skills, an agent holds skill collections.
 */
export interface MembershipHolder {
  id: string;
  name: string;
}

/** Why a holder cannot be added or removed from this form. */
export interface MembershipLock<TLock extends string> {
  id: TLock;
  /** The holder's option description. */
  description: string;
  /** The helper line naming the locked holders: a locked chip has no remove button to explain it. */
  helper: (names: string[]) => string;
}

export interface ReverseMembershipConfig<
  THolder extends MembershipHolder,
  TLock extends string,
> {
  /** Every holder, from its list query. */
  holders: THolder[];
  isLoading: boolean;
  isFetching: boolean;
  error: unknown;
  /** Whether a holder holds the edited entity now (none on create). */
  holds: (holder: THolder) => boolean;
  /** Write access to the holders: without it the field is read-only and nothing is sent. */
  canManage: boolean;
  /** The lock that keeps a holder as it is, if one does. */
  lockOf: (holder: THolder) => TLock | undefined;
  /** Every lock `lockOf` returns, in the order the helper names them. */
  locks: readonly MembershipLock<TLock>[];
  /**
   * Called once with the holders of the first fresh read, to make them the
   * field's starting value (`resetField`). The field is disabled until then,
   * so the user cannot have changed it.
   */
  onKnown: (initial: string[]) => void;
}

export interface ReverseMembership {
  /** The holder ids at the first fresh read; undefined until then. */
  initial: string[] | undefined;
  canManage: boolean;
  /** Not read yet, or no write access: the field cannot change and is not sent. */
  isDisabled: boolean;
  /** The first read failed: the field stays disabled and saving leaves the holders unchanged. */
  isUnavailable: boolean;
  options: FilterSelectOptionProps[];
  /** The starting holders that are locked: their chips cannot be removed. */
  lockedValues: string[];
  /** One helper line per lock that applies to a starting holder. */
  lockedHelpers: string[];
  /** Whether the save writes the holders: `values` is another set than the starting one. */
  isChanged: (values: string[]) => boolean;
}

/**
 * A multi-select of the entities that hold the edited one, where the save
 * replaces the whole set on the holders (skill collections of a skill,
 * agents of a skill collection).
 *
 * The starting set is read once, after a fresh read (not from the cache
 * alone: a stale start could undo someone else's change), so a background
 * refetch never resets the user's selection, and a refetch that fails later
 * changes nothing the save does. Locked holders keep their membership.
 */
export const useReverseMembershipField = <
  THolder extends MembershipHolder,
  TLock extends string,
>({
  holders,
  isLoading,
  isFetching,
  error,
  holds,
  canManage,
  lockOf,
  locks,
  onKnown,
}: ReverseMembershipConfig<THolder, TLock>): ReverseMembership => {
  const isKnown = !isLoading && !isFetching && error == null;
  const [initial, setInitial] = React.useState<string[]>();
  // Set in the same effect run, so the start happens once. `initial` is not
  // enough: sync renders can come before its update lands, and each would run
  // the effect again and reset the field (a render loop in the browser).
  const hasStarted = React.useRef(false);

  // The holders may load after the form opens: the first fresh read becomes
  // the field's starting value.
  React.useEffect(() => {
    if (hasStarted.current || !isKnown) return;
    hasStarted.current = true;
    const held = holders.filter(holds).map((holder) => holder.id);
    setInitial(held);
    onKnown(held);
  }, [holders, holds, isKnown, onKnown]);

  const isDisabled = !canManage || initial == null;
  const lockById = new Map(
    holders.map((holder) => [holder.id, lockOf(holder)])
  );
  const nameById = new Map(holders.map((holder) => [holder.id, holder.name]));
  const lockedValues = (initial ?? []).filter((id) => lockById.get(id) != null);

  const options: FilterSelectOptionProps[] = [...holders]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((holder) => {
      const lock = locks.find(({ id }) => id === lockById.get(holder.id));
      return {
        value: holder.id,
        label: holder.name,
        optionProps:
          lock == null
            ? undefined
            : { isAriaDisabled: true, description: lock.description },
      };
    });

  const lockedHelpers = locks.flatMap((lock) => {
    const names = lockedValues
      .filter((id) => lockById.get(id) === lock.id)
      .map((id) => nameById.get(id) ?? id);
    return names.length > 0 ? [lock.helper(names)] : [];
  });

  return {
    initial,
    canManage,
    isDisabled,
    isUnavailable: initial == null && error != null,
    options,
    lockedValues,
    lockedHelpers,
    isChanged: (values) =>
      !isDisabled && initial != null && !isSameSet(values, initial),
  };
};

export interface MembershipMultiSelectProps {
  membership: ReverseMembership;
  /** The toggle's id; the input is `{toggleId}-input`, its helper `{toggleId}-input-helper`. */
  toggleId: string;
  label: string;
  placeholder: string;
  value: string[];
  onChange: (value: string[]) => void;
  helperText: {
    /** While the first read runs: never an empty field that reads as "held by none". */
    loading: string;
    /** After a failed first read. */
    unavailable: string;
    editable: string;
    /** Without write access. */
    readOnly: string;
  };
}

/**
 * The field of `useReverseMembershipField`, for the `renderInput` of a
 * `HookFormPFGroupController` whose `fieldId` is `{toggleId}-input`. It has
 * its own helper: the error state after a failed first read, and the locked
 * lines.
 */
export const MembershipMultiSelect: React.FC<MembershipMultiSelectProps> = ({
  membership,
  toggleId,
  label,
  placeholder,
  value,
  onChange,
  helperText,
}) => {
  const { isDisabled, lockedValues } = membership;
  const helperId = `${toggleId}-input-helper`;
  return (
    <>
      <MultiSelect
        toggleId={toggleId}
        toggleAriaLabel={placeholder}
        ariaLabel={label}
        inputAriaLabel={label}
        inputAriaDescribedBy={helperId}
        maxMenuHeight={PICKER_MENU_HEIGHT}
        popperProps={PICKER_MENU_POPPER}
        options={membership.options}
        values={value}
        lockedValues={lockedValues}
        isDisabled={isDisabled}
        toggleStatus={membership.isUnavailable ? "danger" : undefined}
        hasCheckbox
        hasBadge
        hasChips
        onSelect={(selection) => {
          if (!selection || isDisabled || lockedValues.includes(selection)) {
            return;
          }
          onChange(
            value.includes(selection)
              ? value.filter((id) => id !== selection)
              : [...value, selection]
          );
        }}
        onClear={() => {
          if (isDisabled) return;
          onChange(value.filter((id) => lockedValues.includes(id)));
        }}
        placeholderText={placeholder}
      />
      <FormHelperText id={helperId}>
        <HelperText>
          {membership.isUnavailable ? (
            <HelperTextItem variant="error">
              {helperText.unavailable}
            </HelperTextItem>
          ) : membership.initial == null ? (
            <HelperTextItem>{helperText.loading}</HelperTextItem>
          ) : (
            <HelperTextItem>
              {membership.canManage ? helperText.editable : helperText.readOnly}
            </HelperTextItem>
          )}
          {membership.canManage &&
            membership.lockedHelpers.map((helper) => (
              <HelperTextItem key={helper}>{helper}</HelperTextItem>
            ))}
        </HelperText>
      </FormHelperText>
    </>
  );
};
