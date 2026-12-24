import * as React from "react";
import {
  Flex,
  FlexItem,
  PageSection,
  Stack,
  StackItem,
} from "@patternfly/react-core";
import { css } from "@patternfly/react-styles";
import sizing from "@patternfly/react-styles/css/utilities/Sizing/sizing";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { RunStatus as RunStatusValue } from "@app/agentic";

import { RunStatus } from "../../components/agentic-status";
import { DetailSections } from "../../components/detail-section";

const HeaderLine: React.FC<{
  className?: string;
  children: React.ReactNode;
}> = ({ className, children }) => (
  <Flex
    spaceItems={{ default: "spaceItemsMd" }}
    flexWrap={{ default: "wrap", md: "nowrap" }}
    className={className}
  >
    {children}
  </Flex>
);

/**
 * Only the status is a live region, so that a change is announced without the
 * times.
 */
export const RunStatusLine: React.FC<{
  status: RunStatusValue;
  runEnded?: boolean;
  details?: React.ReactNode[];
  children?: React.ReactNode;
  focusRef?: React.Ref<HTMLDivElement>;
}> = ({ status, runEnded, details, children, focusRef }) => (
  <div
    ref={focusRef}
    className={spacing.mtSm}
    tabIndex={focusRef != null ? -1 : undefined}
  >
    {/* On a wide screen a long reason is cut short, so that the line stays
        one line. */}
    <HeaderLine>
      <FlexItem
        aria-live="polite"
        aria-atomic="true"
        flex={{ default: "flexNone" }}
      >
        <RunStatus status={status} runEnded={runEnded} />
      </FlexItem>
      {[...(details ?? []), children]
        .filter((item) => item != null && item !== false)
        .map((item, index) => (
          // Only a reason that can be cut short may shrink.
          <FlexItem
            key={index}
            className={css(
              textStyles.textColorSubtle,
              typeof item !== "string" && sizing.minWidth
            )}
            flex={
              typeof item === "string" ? { default: "flexNone" } : undefined
            }
          >
            {item}
          </FlexItem>
        ))}
    </HeaderLine>
  </div>
);

export const RunPageBody: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <PageSection hasBodyWrapper={false}>
    <DetailSections>{children}</DetailSections>
  </PageSection>
);

export const RunPageAlerts: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const alerts = React.Children.toArray(children);
  if (alerts.length === 0) return null;
  return (
    <PageSection hasBodyWrapper={false}>
      <Stack hasGutter>
        {alerts.map((alert, index) => (
          <StackItem key={React.isValidElement(alert) ? alert.key : index}>
            {alert}
          </StackItem>
        ))}
      </Stack>
    </PageSection>
  );
};
