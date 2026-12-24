import * as React from "react";
import { useTranslation } from "react-i18next";
import { Th } from "@patternfly/react-table";

export interface ITableHeaderContentWithControlsProps {
  numColumnsBeforeData: number;
  numColumnsAfterData: number;
  isExpansionEnabled?: boolean;
  expandableVariant?: "single" | "compound";
  isSelectionEnabled?: boolean;
  children: React.ReactNode;
}

/**
 * The header cells, with a hidden name for the expand and select columns before
 * them.
 */
export const TableHeaderContentWithControls: React.FC<
  ITableHeaderContentWithControlsProps
> = ({
  numColumnsBeforeData,
  numColumnsAfterData,
  isExpansionEnabled = false,
  expandableVariant,
  isSelectionEnabled = false,
  children,
}) => {
  const { t } = useTranslation();
  const beforeDataNames = [
    ...(isExpansionEnabled && expandableVariant === "single"
      ? [t("actions.rowExpansion")]
      : []),
    ...(isSelectionEnabled ? [t("actions.rowSelect")] : []),
  ];
  return (
    <>
      {Array(numColumnsBeforeData)
        .fill(null)
        .map((_, i) =>
          beforeDataNames[i] != null ? (
            // The hidden name would make the column wider.
            <Th
              key={i}
              modifier="fitContent"
              screenReaderText={beforeDataNames[i]}
            />
          ) : (
            <Th key={i} aria-label="extra column before table data" />
          )
        )}
      {children}
      {Array(numColumnsAfterData)
        .fill(null)
        .map((_, i) => (
          <Th key={i} aria-label="extra column after table data" />
        ))}
    </>
  );
};
