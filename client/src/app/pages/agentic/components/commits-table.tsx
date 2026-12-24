import * as React from "react";
import { useTranslation } from "react-i18next";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { ApplicationMigrationCommit } from "@app/agentic";
import { ExternalLink } from "@app/components/ExternalLink";
import { isWebUrl } from "@app/utils/utils";

export const CommitsTable: React.FC<{
  commits: ApplicationMigrationCommit[];
}> = ({ commits }) => {
  const { t } = useTranslation();
  const columns = {
    commit: t("agentic.stageRun.commit"),
    message: t("terms.message"),
  };
  return (
    <Table aria-label={t("agentic.planRun.commits")} variant="compact">
      <Thead>
        <Tr>
          <Th modifier="fitContent">{columns.commit}</Th>
          <Th>{columns.message}</Th>
        </Tr>
      </Thead>
      <Tbody>
        {commits.map((commit) => {
          const hash = (
            <span className={textStyles.fontFamilyMonospace}>
              {commit.hash}
            </span>
          );
          return (
            <Tr key={commit.hash}>
              <Td dataLabel={columns.commit} modifier="nowrap">
                {commit.url && isWebUrl(commit.url) ? (
                  <ExternalLink href={commit.url} isInline>
                    {hash}
                  </ExternalLink>
                ) : (
                  hash
                )}
              </Td>
              <Td dataLabel={columns.message}>{commit.message}</Td>
            </Tr>
          );
        })}
      </Tbody>
    </Table>
  );
};
