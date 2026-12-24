import * as React from "react";
import { Link } from "react-router";
import { Breadcrumb, BreadcrumbItem, Button } from "@patternfly/react-core";

export interface BreadCrumbPathProps {
  breadcrumbs: { title: string; path?: string | (() => void) }[];
}

export const BreadCrumbPath: React.FC<BreadCrumbPathProps> = ({
  breadcrumbs,
}) => {
  return (
    <Breadcrumb>
      {breadcrumbs.map((crumb, i, { length }) => {
        if (i === length - 1) {
          // PatternFly's markup for the current page sets `aria-current` and
          // wraps a long title.
          return (
            <BreadcrumbItem
              key={i}
              isActive
              render={({ className, ariaCurrent }) => (
                <span className={className} aria-current={ariaCurrent}>
                  {crumb.title}
                </span>
              )}
            />
          );
        }

        if (!crumb.path) {
          // the item is not a link
          return <BreadcrumbItem key={i}>{crumb.title}</BreadcrumbItem>;
        }

        const link =
          typeof crumb.path === "string" ? (
            <Link className="pf-v6-c-breadcrumb__link" to={crumb.path}>
              {crumb.title}
            </Link>
          ) : (
            <Button variant="link" isInline onClick={crumb.path}>
              {crumb.title}
            </Button>
          );

        return <BreadcrumbItem key={i}>{link}</BreadcrumbItem>;
      })}
    </Breadcrumb>
  );
};
