import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link, generatePath } from "react-router";
import {
  Checkbox,
  Content,
  Flex,
  FlexItem,
  Label,
  Skeleton,
  Tooltip,
} from "@patternfly/react-core";
import a11yStyles from "@patternfly/react-styles/css/utilities/Accessibility/accessibility";
import textStyles from "@patternfly/react-styles/css/utilities/Text/text";
import { Table, Tbody, Td, Th, Thead, Tr } from "@patternfly/react-table";

import { DevPaths } from "@app/Paths";
import { EntityId, EntityRef, SkillsByStage, StageSkill } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import { EmptyTextMessage } from "@app/components/EmptyTextMessage";
import { universalComparator } from "@app/utils/utils";

import { SectionEmpty } from "./detail-section";
import { LoadErrorAlert } from "./load-error-alert";
import { SkillOriginList } from "./skill-origin";
import {
  Group,
  isAttachedToApplication,
  skillsEmptyState,
  toSkillGroups,
} from "./stage-skills-groups";

export interface StageSkillsTableProps {
  /** Undefined when the server does not report the skills. */
  skills: SkillsByStage | undefined;
  /**
   * A plan has an Every stage group only where plans have target profiles
   * (`targetProfilePlans`), because their skills are the ones in it.
   */
  context: "plan" | "run";
  /**
   * The stage page shows one stage and one application. A key that is left out
   * does not filter.
   */
  filter?: { stageId?: EntityId; applicationId?: number };
  /**
   * Names are plain text in wizards and dialogs, where a link would lose the
   * user's work.
   */
  hasLinks?: boolean;
  include?: {
    onChange: (skill: EntityRef, included: boolean) => void;
    isDisabled?: boolean;
    /**
     * By default the skills attached to the application itself are locked,
     * because a plan cannot exclude them.
     */
    isLocked?: (entry: StageSkill) => boolean;
    /** The default is "Include {skill} in stage {n}" or "in every stage". */
    label?: (skill: EntityRef) => string;
  };
  /**
   * The default is "Excluded". Null shows the load policy instead, for a table
   * whose cleared checkbox already says it.
   */
  excludedLabel?: (
    entry: StageSkill
  ) => { text: string; tooltip?: string } | null | undefined;
  defaultExpanded?: "all" | "none";
  /**
   * The M of "N of M applications". The default is the number of applications
   * that the Every stage groups name.
   */
  applicationCount?: number;
  /**
   * PatternFly names the toggles by row index (`simple-node{n}`), so each
   * expandable table on a page needs its own range from `expandRowRanges`.
   */
  rowIndexOffset?: number;
  unavailableText?: string;
  errorBody?: React.ReactNode;
  id?: string;
  "aria-label": string;
  isLoading?: boolean;
  /** The alert offers "Try again" when `onRetry` is given. */
  isError?: boolean;
  onRetry?: () => void;
}

const sortedSkills = <T extends StageSkill>(skills: readonly T[]) =>
  [...skills].sort((a, b) => universalComparator(a.skill.name, b.skill.name));

const skillsOf = (group: Group): StageSkill[] =>
  group.kind === "everyApplication" ? group.skills : group.group.skills;

const isUnknownGroup = (group: Group) =>
  group.kind === "stage" && group.group.isUnknown === true;

/**
 * The table has one `Tbody` per group: the stages in order, then what every
 * stage gets.
 */
export const StageSkillsTable: React.FC<StageSkillsTableProps> = ({
  skills,
  context,
  filter,
  hasLinks = false,
  include,
  excludedLabel,
  defaultExpanded = "all",
  applicationCount,
  rowIndexOffset = 0,
  unavailableText,
  errorBody,
  id: idProp,
  "aria-label": ariaLabel,
  isLoading,
  isError,
  onRetry,
}) => {
  const { t } = useTranslation();
  const generatedId = `stage-skills-${React.useId().replace(/:/g, "")}`;
  const id = idProp ?? generatedId;
  // Only the groups that the user toggled are here. The others follow
  // `defaultExpanded`.
  const [toggled, setToggled] = React.useState<Record<string, boolean>>({});

  const columns = {
    include: t("agentic.stageSkills.include"),
    skill: t("agentic.stageSkills.skill"),
    from: t("agentic.stageSkills.from"),
    loadPolicy: t("agentic.skill.loadPolicy.label"),
  };
  const columnCount = include != null ? 5 : 4;

  if (isError) {
    return (
      <LoadErrorAlert
        title={t("agentic.plan.skillsLoadFailed")}
        onRetry={onRetry}
      >
        {errorBody}
      </LoadErrorAlert>
    );
  }
  if (!isLoading && skills == null) {
    return (
      <Flex
        direction={{ default: "column" }}
        spaceItems={{ default: "spaceItemsXs" }}
      >
        <FlexItem>
          <EmptyTextMessage message={t("agentic.common.unavailable")} />
        </FlexItem>
        {unavailableText != null && (
          <FlexItem>
            <Content component="p">{unavailableText}</Content>
          </FlexItem>
        )}
      </Flex>
    );
  }

  const shownSkills =
    skills != null && context === "plan" && !capabilities.targetProfilePlans
      ? { ...skills, everyStage: [] }
      : skills;
  const groups =
    shownSkills == null
      ? []
      : toSkillGroups(shownSkills, filter, applicationCount);
  const emptyState =
    !isLoading && shownSkills != null
      ? skillsEmptyState(shownSkills, groups, filter)
      : undefined;
  if (emptyState === "noStages") {
    return <SectionEmpty>{t("agentic.stageSkills.noStages")}</SectionEmpty>;
  }
  if (emptyState === "noSkills") {
    return <EmptyTextMessage message={t("agentic.stageSkills.noSkills")} />;
  }

  const isOpen = (group: Group) =>
    toggled[group.key] ?? defaultExpanded === "all";

  const link = (path: string, text: string) =>
    hasLinks ? <Link to={path}>{text}</Link> : text;

  const groupTitle = (group: Group) => {
    if (group.kind === "stage") {
      // A stage of the wizard's draft may have no name yet.
      return group.group.name.trim() !== ""
        ? t("agentic.plan.stageTitle", {
            number: group.group.order,
            stage: group.group.name,
          })
        : t("agentic.plan.stageNumber", { number: group.group.order });
    }
    return t("agentic.stageSkills.everyStage");
  };

  const summary = (skillsOfGroup: StageSkill[]) => {
    const count = t("agentic.stageSkills.summary", {
      count: skillsOfGroup.length,
    });
    const excluded = skillsOfGroup.filter((skill) => skill.excluded).length;
    return excluded > 0
      ? t("agentic.stageSkills.summaryExcluded", { skills: count, excluded })
      : count;
  };

  const subtle = (content: React.ReactNode) => (
    <Content component="small" className={textStyles.textColorSubtle}>
      {content}
    </Content>
  );

  const includeLabel = (group: Group, skill: EntityRef) =>
    include?.label != null
      ? include.label(skill)
      : group.kind === "stage"
        ? t("agentic.stageSkills.includeInStage", {
            skill: skill.name,
            number: group.group.order,
          })
        : t("agentic.stageSkills.includeInEveryStage", { skill: skill.name });

  /** `count` says how many of the applications get the skill. */
  const skillRow = (
    group: Group,
    entry: StageSkill,
    count?: { applications: number; total: number }
  ) => {
    const { skill, loadPolicy, excluded, from } = entry;
    // The group can list a skill twice: excluded for some applications and not
    // for others.
    const rowKey = `${group.key}-${skill.id}${count != null && excluded ? "-excluded" : ""}`;
    const isLocked = (include?.isLocked ?? isAttachedToApplication)(entry);
    // The count under the name already says how many applications attach the
    // skill, so they share one line.
    const attached = from.filter(({ kind }) => kind === "application");
    const shownOrigins =
      count != null && attached.length > 1
        ? from.filter(({ kind }) => kind !== "application")
        : from;
    const excludedLabelId = `${id}-excluded-${rowKey}`;
    const tooltipId = `${excludedLabelId}-tooltip`;
    const label = excluded ? excludedLabel?.(entry) : undefined;
    const isLabelled = excluded && label !== null;
    const labelText = label?.text ?? t("agentic.stageSkills.excluded");
    return (
      // PatternFly lays out an expandable row (`isExpanded`) as one block on a
      // narrow screen. A plain row with `isContentExpanded` stacks its cells
      // and has no border.
      <Tr key={rowKey} isContentExpanded>
        <Td visibility={["hidden", "visibleOnMd"]} />
        {include != null && (
          <Td dataLabel={columns.include} modifier="fitContent">
            <Checkbox
              id={`${id}-include-${rowKey}`}
              aria-label={includeLabel(group, skill)}
              aria-describedby={
                isLocked && isLabelled
                  ? [excludedLabelId, label?.tooltip != null ? tooltipId : null]
                      .filter((ref) => ref != null)
                      .join(" ")
                  : undefined
              }
              isChecked={!excluded}
              isDisabled={include.isDisabled || isLocked}
              onChange={(_event, checked) => include.onChange(skill, checked)}
            />
          </Td>
        )}
        <Td dataLabel={columns.skill}>
          {link(
            generatePath(DevPaths.skillDetails, { skillId: skill.id }),
            skill.name
          )}
          {count != null && count.applications < count.total && (
            <div>
              {subtle(
                t("agentic.stageSkills.applicationCount", {
                  applications: count.applications,
                  count: count.total,
                })
              )}
            </div>
          )}
        </Td>
        <Td dataLabel={columns.from}>
          <SkillOriginList origins={shownOrigins} hasLinks={hasLinks} />
          {shownOrigins !== from && (
            <div>{t("agentic.stageSkills.origin.applications")}</div>
          )}
        </Td>
        <Td dataLabel={columns.loadPolicy} modifier="nowrap">
          {isLabelled && label?.tooltip != null ? (
            // One grid item keeps the width of the label when the row stacks.
            <div>
              {/* The label can be focused, so that the tooltip opens from the
                  keyboard. A locked checkbox is described by the hidden copy,
                  because the tooltip is on the page only while it shows. */}
              <Label
                variant="outline"
                isCompact
                id={excludedLabelId}
                tabIndex={0}
              >
                {labelText}
              </Label>
              <Tooltip
                content={label.tooltip}
                aria="describedby"
                // PatternFly's Label takes no ref, so the tooltip finds it by
                // its id.
                triggerRef={() =>
                  document.getElementById(excludedLabelId) as HTMLElement
                }
              />
              <span id={tooltipId} className={a11yStyles.screenReader}>
                {label.tooltip}
              </span>
            </div>
          ) : isLabelled ? (
            <div>
              <Label variant="outline" isCompact id={excludedLabelId}>
                {labelText}
              </Label>
            </div>
          ) : (
            // A newer Hub may send a policy that this UI does not know. It
            // shows as it is.
            t(`agentic.skill.loadPolicy.${loadPolicy}`, {
              defaultValue: loadPolicy,
            })
          )}
        </Td>
      </Tr>
    );
  };

  return (
    <Table id={id} aria-label={ariaLabel} variant="compact" isExpandable>
      <Thead>
        <Tr>
          <Th screenReaderText={t("agentic.plan.stageExpansion")} />
          {include != null && <Th modifier="fitContent">{columns.include}</Th>}
          {/* The From values wrap first in a narrow dialog, so this column
              leaves them room. */}
          <Th width={30}>{columns.skill}</Th>
          <Th width={40}>{columns.from}</Th>
          <Th
            modifier="fitContent"
            info={{
              popover: t("agentic.skill.loadPolicy.help"),
              ariaLabel: t("agentic.skill.loadPolicy.helpLabel"),
              popoverProps: {
                headerContent: columns.loadPolicy,
              },
            }}
          >
            {columns.loadPolicy}
          </Th>
        </Tr>
      </Thead>
      {isLoading ? (
        <Tbody>
          <Tr>
            <Td colSpan={columnCount}>
              <Flex
                direction={{ default: "column" }}
                spaceItems={{ default: "spaceItemsSm" }}
              >
                {[0, 1, 2, 3].map((index) => (
                  <FlexItem key={index}>
                    <Skeleton
                      height="1.5rem"
                      screenreaderText={
                        index === 0
                          ? t("agentic.plan.loadingSkillsShort")
                          : undefined
                      }
                    />
                  </FlexItem>
                ))}
              </Flex>
            </Td>
          </Tr>
        </Tbody>
      ) : (
        groups.map((group, index) => {
          const rowIndex = rowIndexOffset + index;
          const isExpanded = isOpen(group);
          const groupSkills = sortedSkills(skillsOf(group));
          return (
            <Tbody key={group.key} isExpanded={isExpanded}>
              <Tr isContentExpanded={isExpanded}>
                <Td
                  expand={{
                    rowIndex,
                    isExpanded,
                    expandId: `${id}-toggle-`,
                    onToggle: () =>
                      setToggled((current) => ({
                        ...current,
                        [group.key]: !isExpanded,
                      })),
                  }}
                />
                <Th scope="rowgroup" colSpan={columnCount - 1}>
                  <Flex
                    spaceItems={{ default: "spaceItemsSm" }}
                    alignItems={{ default: "alignItemsBaseline" }}
                  >
                    <FlexItem>
                      {/* PatternFly labels the toggle with this element. */}
                      <span
                        id={`simple-node${rowIndex}`}
                        className={textStyles.fontWeightBold}
                      >
                        {groupTitle(group)}
                      </span>
                    </FlexItem>
                    {!isExpanded && (
                      <FlexItem aria-hidden="true">{subtle("·")}</FlexItem>
                    )}
                    {!isExpanded && (
                      <FlexItem>
                        {subtle(
                          isUnknownGroup(group)
                            ? t("agentic.common.unavailable")
                            : summary(groupSkills)
                        )}
                      </FlexItem>
                    )}
                  </Flex>
                </Th>
              </Tr>
              {/* The rows are rendered only while the group is open, because
                  a narrow screen would show hidden rows. */}
              {!isExpanded ? null : groupSkills.length > 0 ? (
                group.kind === "everyApplication" ? (
                  sortedSkills(group.skills).map((entry) =>
                    skillRow(group, entry, {
                      applications: entry.applicationCount,
                      total: group.applicationCount,
                    })
                  )
                ) : (
                  groupSkills.map((entry) => skillRow(group, entry))
                )
              ) : (
                <Tr isContentExpanded>
                  <Td visibility={["hidden", "visibleOnMd"]} />
                  {include != null && (
                    <Td visibility={["hidden", "visibleOnMd"]} />
                  )}
                  <Td colSpan={3}>
                    <EmptyTextMessage
                      message={
                        isUnknownGroup(group)
                          ? t("agentic.common.unavailable")
                          : t("agentic.stageSkills.noSkills")
                      }
                    />
                  </Td>
                </Tr>
              )}
            </Tbody>
          );
        })
      )}
    </Table>
  );
};
