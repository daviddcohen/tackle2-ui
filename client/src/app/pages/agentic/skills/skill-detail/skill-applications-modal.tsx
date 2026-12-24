import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { Archetype, Ref } from "@app/api/models";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { ConditionalTableBody } from "@app/components/TableControls";
import { applicationSkillsPath } from "@app/pages/applications/paths";

import { SkillUsageModal } from "./skill-usage-modal";

export interface SkillApplicationsModalProps {
  description: string;
  applications: Ref[];
  /** Name each application's archetypes. */
  archetypes: Archetype[];
  onClose: () => void;
}

export const SkillApplicationsModal: React.FC<SkillApplicationsModalProps> = ({
  description,
  applications,
  archetypes,
  onClose,
}) => {
  const { t } = useTranslation();
  const archetypeNames = (applicationId: number) =>
    archetypes
      .filter((archetype) =>
        archetype.applications?.some(({ id }) => id === applicationId)
      )
      .map(({ name }) => name)
      .join(", ");
  return (
    <SkillUsageModal
      title={t("terms.applications")}
      description={description}
      items={applications}
      onClose={onClose}
    >
      {(pageApplications, noDataEmptyState) => (
        <Table aria-label={t("terms.applications")} variant="compact">
          <Thead>
            <Tr>
              <Th width={50}>{t("terms.name")}</Th>
              <Th>{t("terms.archetypes")}</Th>
            </Tr>
          </Thead>
          <ConditionalTableBody
            isNoData={pageApplications.length === 0}
            noDataEmptyState={noDataEmptyState}
            numRenderedColumns={2}
          >
            <Tbody>
              {pageApplications.map(({ id, name }) => (
                <Tr key={id}>
                  <Td dataLabel={t("terms.name")}>
                    <Link to={applicationSkillsPath(id)}>{name}</Link>
                  </Td>
                  <Td dataLabel={t("terms.archetypes")}>
                    {archetypeNames(id) || (
                      <EmptyTextMessage message={t("terms.none")} />
                    )}
                  </Td>
                </Tr>
              ))}
            </Tbody>
          </ConditionalTableBody>
        </Table>
      )}
    </SkillUsageModal>
  );
};
