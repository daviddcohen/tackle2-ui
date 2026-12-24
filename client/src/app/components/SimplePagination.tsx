import * as React from "react";
import {
  Pagination,
  PaginationProps,
  PaginationVariant,
} from "@patternfly/react-core";
import { css } from "@patternfly/react-styles";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";

export interface SimplePaginationProps {
  paginationProps: Pick<
    PaginationProps,
    "itemCount" | "perPage" | "page" | "onSetPage" | "onPerPageSelect"
  >;
  isTop: boolean;
  isCompact?: boolean;
  noMargin?: boolean;
  idPrefix?: string;
  /** Keeps ids unique on a page with more than one pagination. */
  widgetId?: string;
  className?: string;
  menuAppendTo?: PaginationProps["menuAppendTo"];
  /** Names each pagination on a page with more than one. */
  paginationAriaLabel?: string;
}

export const SimplePagination: React.FC<SimplePaginationProps> = ({
  paginationProps,
  isTop,
  isCompact = false,
  noMargin = false,
  idPrefix = "",
  widgetId = "pagination-id",
  className,
  menuAppendTo,
  paginationAriaLabel,
}) => {
  return (
    <Pagination
      id={`${idPrefix ? `${idPrefix}-` : ""}pagination-${
        isTop ? "top" : "bottom"
      }`}
      variant={isTop ? PaginationVariant.top : PaginationVariant.bottom}
      className={css(!isTop && !noMargin && spacing.mtMd, className)}
      isCompact={isCompact}
      {...paginationProps}
      widgetId={widgetId}
      menuAppendTo={menuAppendTo}
      // PatternFly replaces all of its default titles with these.
      titles={
        paginationAriaLabel != null
          ? { items: "", page: "", pages: "", paginationAriaLabel }
          : undefined
      }
    />
  );
};
