import * as React from "react";
import { useTranslation } from "react-i18next";
import { Button, PageSection } from "@patternfly/react-core";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";

import { MigrationPath } from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";

import { SectionEmpty } from "../../components/detail-section";
import { TargetProfilesTable } from "../components/target-profiles";

export interface PlanTargetProfilesTabProps {
  /**
   * Undefined when the Hub did not report them, which is not the same as none.
   */
  migrationPaths: MigrationPath[] | undefined;
  onEdit?: () => void;
}

export const PlanTargetProfilesTab: React.FC<PlanTargetProfilesTabProps> = ({
  migrationPaths,
  onEdit,
}) => {
  const { t } = useTranslation();
  return (
    <PageSection hasBodyWrapper={false}>
      {migrationPaths == null ? (
        <EmptyTextMessage message={t("agentic.common.unavailable")} />
      ) : migrationPaths.length === 0 ? (
        <SectionEmpty
          action={
            onEdit == null ? undefined : (
              <Button variant="link" isInline onClick={onEdit}>
                {t("actions.edit")}
              </Button>
            )
          }
        >
          <span className={textStyles.textColorSubtle}>
            <i>{t("terms.notAssigned")}</i>
          </span>
        </SectionEmpty>
      ) : (
        <TargetProfilesTable migrationPaths={migrationPaths} />
      )}
    </PageSection>
  );
};
