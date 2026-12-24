import * as React from "react";
import { useTranslation } from "react-i18next";

import { ApplicationMigrationResult } from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { CommitsTable } from "@app/pages/agentic/components/commits-table";
import { DetailSection } from "@app/pages/agentic/components/detail-section";

export const CommitsSection: React.FC<{
  result: ApplicationMigrationResult;
}> = ({ result }) => {
  const { t } = useTranslation();
  return (
    <DetailSection title={t("agentic.planRun.commits")}>
      {result.commits.length > 0 ? (
        <CommitsTable commits={result.commits} />
      ) : (
        <EmptyTextMessage message={t("terms.none")} />
      )}
    </DetailSection>
  );
};
