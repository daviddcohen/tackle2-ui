import * as React from "react";
import { useTranslation } from "react-i18next";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { ApplicationMigrationResult } from "@app/agentic";
import { ExternalLink } from "@app/components/ExternalLink";
import {
  DetailSection,
  SectionEmpty,
} from "@app/pages/agentic/components/detail-section";

/**
 * What the agents committed: "Commits (n)", one
 * sentence and a compact table. The branch is the Target branch fact.
 */
export const CommitsSection: React.FC<{
  result: ApplicationMigrationResult;
}> = ({ result }) => {
  const { t } = useTranslation();
  const columns = {
    commit: t("agentic.execution.commitColumn"),
    message: t("agentic.execution.messageColumn"),
  };
  if (result.commits.length === 0) {
    return (
      <DetailSection title={t("agentic.execution.commits")}>
        <SectionEmpty>{t("agentic.execution.commitsEmpty")}</SectionEmpty>
      </DetailSection>
    );
  }
  return (
    <DetailSection
      title={t("agentic.execution.commitsTitle", {
        count: result.commits.length,
      })}
      description={t("agentic.execution.commitsDescription")}
    >
      <Table aria-label={t("agentic.execution.commits")} variant="compact">
        <Thead>
          <Tr>
            <Th modifier="fitContent">{columns.commit}</Th>
            <Th>{columns.message}</Th>
          </Tr>
        </Thead>
        <Tbody>
          {result.commits.map((commit) => (
            <Tr key={commit.hash}>
              <Td dataLabel={columns.commit} modifier="nowrap">
                {commit.url ? (
                  // Git URLs open outside the app, like the
                  // Target branch fact.
                  <ExternalLink href={commit.url} isInline>
                    <span className={textStyles.fontFamilyMonospace}>
                      {commit.hash}
                    </span>
                  </ExternalLink>
                ) : (
                  <span className={textStyles.fontFamilyMonospace}>
                    {commit.hash}
                  </span>
                )}
              </Td>
              <Td dataLabel={columns.message}>{commit.message}</Td>
            </Tr>
          ))}
        </Tbody>
      </Table>
    </DetailSection>
  );
};
