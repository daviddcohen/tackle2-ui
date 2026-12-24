import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router";
import {
  Content,
  DescriptionList,
  DescriptionListDescription,
  DescriptionListGroup,
  DescriptionListTerm,
  ExpandableSection,
  Flex,
  FlexItem,
  Icon,
  Label,
  Skeleton,
  Tooltip,
} from "@patternfly/react-core";
import { ExclamationTriangleIcon } from "@patternfly/react-icons";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";
import {
  ExpandableRowContent,
  Table,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
} from "@patternfly/react-table";

import { DevPaths } from "@app/Paths";
import {
  Agent,
  EntityId,
  ModelProjection,
  agentHasNoModel,
  agentModels,
  getRunModels,
  isUsableModel,
} from "@app/agentic";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";

/** A stage of a saved plan or of the wizard's draft. */
export interface StagesTableRow {
  key: string;
  name: string;
  agentId: EntityId | null;
  /** This name shows when the agents list lacks the agent. */
  agentName?: string;
  instructions: string;
  requiresApproval: boolean;
}

export interface StagesTableProps {
  rows: StagesTableRow[];
  /** Undefined while the agents load or after that failed. */
  agents: Agent[] | undefined;
  /** Undefined while the models load or after that failed. */
  models: ModelProjection[] | undefined;
  isLoading: boolean;
  hasLinks?: boolean;
  /**
   * PatternFly names the toggles by row index (`simple-node{n}`), so each
   * expandable table on a page needs its own range of indexes.
   */
  rowIndexOffset?: number;
  "aria-label": string;
}

const INSTRUCTIONS_MAX_LINES = 8;

export const StagesTable: React.FC<StagesTableProps> = ({
  rows,
  agents,
  models,
  isLoading,
  hasLinks = false,
  rowIndexOffset = 0,
  "aria-label": ariaLabel,
}) => {
  const { t } = useTranslation();
  const [expandedKeys, setExpandedKeys] = React.useState<string[]>([]);
  // The wizard opens over the plan page, so two of these tables can be on the
  // page and their ids must differ.
  const expandId = `stage-instructions-${React.useId().replace(/:/g, "")}-`;
  const columns = {
    order: t("agentic.plan.stageOrderColumn"),
    stage: t("terms.stage"),
    agent: t("terms.agent"),
    model: t("terms.model"),
  };

  // The icon can be focused, so that the tooltip also opens from the keyboard.
  const warningMarker = (reason: string) => (
    <span className={textStyles.textNowrap}>
      {"\u00a0"}
      <Tooltip content={reason}>
        <Icon
          status="warning"
          role="img"
          aria-label={reason}
          tabIndex={0}
          isInline
        >
          <ExclamationTriangleIcon />
        </Icon>
      </Tooltip>
    </span>
  );

  const agentOf = (row: StagesTableRow) =>
    agents?.find((candidate) => candidate.id === row.agentId);
  const runModels = getRunModels(
    rows.flatMap((row) => agentOf(row) ?? []),
    models ?? []
  );
  // A run of the plan names a model, so what the agents lack is no problem.
  const isModelChosenAtRun = runModels != null && runModels.length > 0;

  const modelCell = (row: StagesTableRow) => {
    if (isLoading) {
      return <Skeleton screenreaderText={t("terms.loading")} />;
    }
    const agent = agentOf(row);
    if (agent == null) {
      return <EmptyTextMessage message={t("agentic.common.unavailable")} />;
    }
    if (agentHasNoModel(agent)) {
      // This looks like `EmptyTextMessage` but is inline, so that the warning
      // icon stays on the same line.
      return (
        <div>
          <span className={textStyles.textColorSubtle}>
            <i>{t("terms.none")}</i>
          </span>
          {!isModelChosenAtRun &&
            warningMarker(
              t("agentic.plan.agentNoModel", { agent: agent.name })
            )}
        </div>
      );
    }
    return agentModels(agent).map((agentModel) => {
      const model = models?.find(({ id }) => id === agentModel.id);
      const name = model?.name ?? agentModel.name;
      // A model that the models list lacks cannot be used either.
      const isUnverified =
        !isModelChosenAtRun && models != null && !isUsableModel(model);
      return (
        <React.Fragment key={agentModel.id}>
          <div>
            {name}
            {isUnverified &&
              warningMarker(
                t("agentic.plan.modelNotVerified", { model: name })
              )}
          </div>
          {model != null && (
            <Content component="small" className={textStyles.textColorSubtle}>
              {model.provider.name}
            </Content>
          )}
        </React.Fragment>
      );
    });
  };

  const agentCell = (row: StagesTableRow) => {
    const name = agentOf(row)?.name ?? row.agentName;
    if (row.agentId == null || name == null) {
      return <EmptyTextMessage message={t("agentic.common.unavailable")} />;
    }
    return hasLinks ? (
      <Link to={generatePath(DevPaths.agentDetails, { agentId: row.agentId })}>
        {name}
      </Link>
    ) : (
      name
    );
  };

  return (
    <Table aria-label={ariaLabel} variant="compact" isExpandable>
      <Thead>
        <Tr>
          <Th screenReaderText={t("agentic.plan.stageExpansion")} />
          <Th modifier="fitContent">{columns.order}</Th>
          <Th width={40}>{columns.stage}</Th>
          <Th>{columns.agent}</Th>
          <Th>{columns.model}</Th>
        </Tr>
      </Thead>
      {rows.map((row, rowIndex) => {
        const isExpanded = expandedKeys.includes(row.key);
        const instructions = row.instructions.trim();
        const toggleIndex = rowIndexOffset + rowIndex;
        // PatternFly labels the toggle with this element and its own word
        // "Details".
        const name = <span id={`simple-node${toggleIndex}`}>{row.name}</span>;
        return (
          <Tbody key={row.key} isExpanded={isExpanded}>
            <Tr isContentExpanded={isExpanded}>
              <Td
                expand={{
                  rowIndex: toggleIndex,
                  isExpanded,
                  expandId,
                  onToggle: () =>
                    setExpandedKeys((keys) =>
                      isExpanded
                        ? keys.filter((key) => key !== row.key)
                        : [...keys, row.key]
                    ),
                }}
              />
              <Td dataLabel={columns.order}>{rowIndex + 1}</Td>
              <Td dataLabel={columns.stage}>
                {row.requiresApproval ? (
                  <Flex
                    spaceItems={{ default: "spaceItemsSm" }}
                    alignItems={{ default: "alignItemsCenter" }}
                  >
                    <FlexItem>{name}</FlexItem>
                    <FlexItem>
                      <Label variant="outline" isCompact>
                        {t("agentic.plan.requiresApproval")}
                      </Label>
                    </FlexItem>
                  </Flex>
                ) : (
                  name
                )}
              </Td>
              <Td dataLabel={columns.agent}>{agentCell(row)}</Td>
              <Td dataLabel={columns.model}>{modelCell(row)}</Td>
            </Tr>
            <Tr isExpanded={isExpanded}>
              <Td />
              <Td />
              <Td colSpan={3} dataLabel={t("terms.instructions")}>
                <ExpandableRowContent>
                  <DescriptionList isCompact>
                    <DescriptionListGroup>
                      <DescriptionListTerm>
                        {t("terms.instructions")}
                      </DescriptionListTerm>
                      <DescriptionListDescription>
                        {instructions !== "" ? (
                          <ExpandableSection
                            variant="truncate"
                            truncateMaxLines={INSTRUCTIONS_MAX_LINES}
                            toggleTextCollapsed={t("terms.showMore")}
                            toggleTextExpanded={t("terms.showLess")}
                          >
                            {/* The text keeps its line breaks, because a list
                                has one step on each line. */}
                            <Content
                              component="p"
                              style={{ whiteSpace: "pre-wrap" }}
                            >
                              {instructions}
                            </Content>
                          </ExpandableSection>
                        ) : (
                          <EmptyTextMessage message={t("terms.none")} />
                        )}
                      </DescriptionListDescription>
                    </DescriptionListGroup>
                  </DescriptionList>
                </ExpandableRowContent>
              </Td>
            </Tr>
          </Tbody>
        );
      })}
    </Table>
  );
};
