import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, To } from "react-router";
import {
  Content,
  DescriptionList,
  DescriptionListDescription,
  DescriptionListGroup,
  DescriptionListTerm,
  Flex,
  FlexItem,
  Label,
  LabelGroup,
  Split,
  SplitItem,
  Title,
  Tooltip,
} from "@patternfly/react-core";
import accessibility from "@patternfly/react-styles/css/utilities/Accessibility/accessibility";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

/**
 * `toArray` keeps each child's key when a conditional sibling appears or goes,
 * so the other children keep their state.
 */
const stackItems = (children: React.ReactNode) =>
  React.Children.toArray(children).map((child, index) => (
    <FlexItem key={React.isValidElement(child) ? (child.key ?? index) : index}>
      {child}
    </FlexItem>
  ));

export const DetailSections: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <Flex
    direction={{ default: "column" }}
    gap={{ default: "gapXl" }}
    flexWrap={{ default: "nowrap" }}
  >
    {stackItems(children)}
  </Flex>
);

export interface DetailSectionProps {
  id?: string;
  title: React.ReactNode;
  headingLevel?: "h2" | "h3";
  /** Names the section by its heading, and lets a script focus the heading. */
  headingId?: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
}

export const DetailSection: React.FC<DetailSectionProps> = ({
  id,
  title,
  headingLevel = "h2",
  headingId,
  description,
  actions,
  children,
}) => {
  const heading = (
    <Title
      headingLevel={headingLevel}
      size={headingLevel === "h2" ? "lg" : "md"}
      id={headingId}
      tabIndex={headingId != null ? -1 : undefined}
    >
      {title}
    </Title>
  );
  return (
    <Flex
      id={id}
      component={headingId != null ? "section" : "div"}
      aria-labelledby={headingId}
      direction={{ default: "column" }}
      gap={{ default: "gapMd" }}
      flexWrap={{ default: "nowrap" }}
    >
      <FlexItem>
        {actions != null ? (
          <Split hasGutter>
            <SplitItem isFilled>{heading}</SplitItem>
            <SplitItem>{actions}</SplitItem>
          </Split>
        ) : (
          heading
        )}
        {description != null && description !== "" && (
          <Content
            component="p"
            className={`${textStyles.textColorSubtle} ${spacing.mtXs}`}
          >
            {description}
          </Content>
        )}
      </FlexItem>
      {stackItems(children)}
    </Flex>
  );
};

/**
 * A section's empty state is one sentence. An EmptyState is for a whole page
 * or table.
 */
export const SectionEmpty: React.FC<{
  children: React.ReactNode;
  action?: React.ReactNode;
}> = ({ children, action }) => (
  <Content component="p">
    {children}
    {action != null && <> {action}</>}
  </Content>
);

export interface DetailFactOptions {
  termHelp?: React.ReactNode;
  /** Needed where two terms can read the same. */
  key?: React.Key;
}

export interface DetailFactsProps {
  facts: [
    term: string,
    description: React.ReactNode,
    options?: DetailFactOptions,
  ][];
  isTwoColumn?: boolean;
}

export const DetailFacts: React.FC<DetailFactsProps> = ({
  facts,
  isTwoColumn,
}) => (
  <DescriptionList
    isCompact
    orientation={{ md: "horizontal" }}
    termWidth="18ch"
    columnModifier={isTwoColumn ? { lg: "2Col" } : undefined}
  >
    {facts.map(([term, description, options]) => (
      <DescriptionListGroup key={options?.key ?? term}>
        <DescriptionListTerm>
          {term}
          {options?.termHelp != null && <> {options.termHelp}</>}
        </DescriptionListTerm>
        <DescriptionListDescription>{description}</DescriptionListDescription>
      </DescriptionListGroup>
    ))}
  </DescriptionList>
);

export interface LinkLabelItem {
  id: React.Key;
  name: string;
  to?: To;
  marker?: { icon: React.ReactNode; text: string };
}

export const MAX_LABELS = 5;

export const LinkLabels: React.FC<{
  items: LinkLabelItem[];
  "aria-label"?: string;
}> = ({ items, "aria-label": ariaLabel }) => {
  const { t } = useTranslation();
  return (
    <LabelGroup
      {...(ariaLabel != null ? { "aria-label": ariaLabel } : {})}
      isCompact
      numLabels={MAX_LABELS}
      collapsedText={t("terms.moreCount", { count: items.length - MAX_LABELS })}
      expandedText={t("terms.showLess")}
    >
      {items.map((item) => {
        const { to, marker } = item;
        const icon = marker?.icon;
        const name = (
          <>
            {item.name}
            {marker != null && (
              <span className={accessibility.screenReader}>
                {` (${marker.text})`}
              </span>
            )}
          </>
        );
        return to != null ? (
          <Label
            key={item.id}
            variant="outline"
            isCompact
            isClickable
            icon={icon}
            render={({ className, content, componentRef }) => (
              <>
                <Link className={className} to={to} ref={componentRef}>
                  {content}
                </Link>
                {marker != null && (
                  <Tooltip
                    content={marker.text}
                    triggerRef={componentRef}
                    aria="none"
                  />
                )}
              </>
            )}
          >
            {name}
          </Label>
        ) : (
          <Label key={item.id} variant="outline" isCompact icon={icon}>
            {name}
          </Label>
        );
      })}
    </LabelGroup>
  );
};
