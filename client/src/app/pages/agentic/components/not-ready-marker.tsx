import * as React from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "@patternfly/react-core";
import { ExclamationTriangleIcon } from "@patternfly/react-icons";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { Readiness } from "@app/agentic";

import { StatusReason } from "./agentic-status";

export const NotReadyTerm: React.FC<{ reason?: React.ReactNode }> = ({
  reason,
}) => {
  const { t } = useTranslation();
  const term = t("agentic.common.notReady");
  return (
    <>
      {" "}
      <span className={textStyles.textNowrap}>
        <Icon status="warning" isInline>
          <ExclamationTriangleIcon />
        </Icon>{" "}
        {reason ? <StatusReason term={term} reason={reason} /> : term}
      </span>
    </>
  );
};

/** Shows nothing while the readiness is unknown. */
export const NotReadyMarker: React.FC<{ readiness?: Readiness }> = ({
  readiness,
}) =>
  readiness?.ready === false ? (
    <NotReadyTerm reason={readiness.message?.trim()} />
  ) : null;
