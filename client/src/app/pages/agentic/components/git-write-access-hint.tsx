import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Content } from "@patternfly/react-core";

import { AdminPaths } from "@app/Paths";
import {
  isGitWriteAccessFailure,
  isGitWriteAccessReason,
} from "@app/agentic/run-outcome";
import { useHasSomeScopes } from "@app/auth";
import { adminViewScopes } from "@app/auth/roles-to-scopes";

/**
 * Says what to do when the repository refused the push, with a link to
 * Credentials for a user who can open it.
 */
export const useGitWriteAccessHint = (
  reasons: (string | undefined)[]
): React.ReactElement | undefined => {
  const { t } = useTranslation();
  const canOpenCredentials = useHasSomeScopes(adminViewScopes);
  const isExplained = reasons.some(isGitWriteAccessReason);
  if (
    !reasons.some(isGitWriteAccessFailure) ||
    (isExplained && !canOpenCredentials)
  ) {
    return undefined;
  }
  return (
    <Content component="p">
      {!isExplained && <>{t("agentic.common.gitWriteAccessHint")} </>}
      {canOpenCredentials && (
        <Link to={AdminPaths.identities}>
          {t("agentic.common.credentialsLink")}
        </Link>
      )}
    </Content>
  );
};
