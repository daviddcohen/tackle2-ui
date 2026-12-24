import * as React from "react";
import { To } from "react-router";
import { Button } from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { useLinkComponent } from "@app/hooks/useLinkComponent";

export interface CountLinkProps {
  to: To;
  children: React.ReactNode;
  /** Lets the link wrap, for a summary of several counts. */
  canWrap?: boolean;
  onClick?: (event: React.MouseEvent) => void;
}

export const CountLink: React.FC<CountLinkProps> = ({
  to,
  children,
  canWrap = false,
  onClick,
}) => {
  const link = useLinkComponent(to);
  return (
    <Button
      variant="link"
      isInline
      className={canWrap ? undefined : textStyles.textNowrap}
      component={link}
      onClick={onClick}
    >
      {children}
    </Button>
  );
};
