import { MenuToggle } from "@patternfly/react-core";
import { RhUiEllipsisVerticalFillIcon } from "@patternfly/react-icons";
import { CustomActionsToggleProps } from "@patternfly/react-table";

/**
 * PatternFly's `ActionsColumn` calls its toggle "Kebab toggle" in every row
 * and has no prop for the name, so this renders the same toggle with a label.
 */
export const rowActionsToggle = (label: string) =>
  function RowActionsToggle({
    onToggle,
    isOpen,
    isDisabled,
    toggleRef,
  }: CustomActionsToggleProps) {
    return (
      <MenuToggle
        aria-label={label}
        ouiaId="row-actions"
        ref={toggleRef}
        onClick={onToggle}
        isExpanded={isOpen}
        isDisabled={isDisabled}
        variant="plain"
        icon={<RhUiEllipsisVerticalFillIcon />}
      />
    );
  };
