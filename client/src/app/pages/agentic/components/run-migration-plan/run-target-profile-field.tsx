import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Content,
  Divider,
  Form,
  FormGroup,
  FormHelperText,
  HelperText,
  HelperTextItem,
  MenuToggle,
  Select,
  SelectGroup,
  SelectList,
  SelectOption,
} from "@patternfly/react-core";

import { ApplicationMigrationPath, compareMigrationPaths } from "@app/agentic";

import { MENU_HEIGHT, inRunDialog } from "./run-dialog-elements";
import { RunRow } from "./run-rows";

const NONE = "none";

/** The rows whose application reaches their plan by several target profiles. */
const rowsWithChoice = (rows: readonly RunRow[]) =>
  rows.filter(
    ({ targetProfile }) => (targetProfile?.candidates.length ?? 0) > 1
  );

/** Whether a row has several target profiles to choose from and uses none. */
export const hasUnchosenTargetProfile = (rows: readonly RunRow[]) =>
  rowsWithChoice(rows).some(({ targetProfile }) => targetProfile?.path == null);

/** The target profiles `rows` choose from, with how many can use each. */
const toOptions = (rows: readonly RunRow[]) => {
  const options = new Map<
    number,
    { path: ApplicationMigrationPath; count: number }
  >();
  rows.forEach(({ targetProfile }) =>
    targetProfile?.candidates.forEach((path) => {
      const { id } = path.targetProfile;
      options.set(id, { path, count: (options.get(id)?.count ?? 0) + 1 });
    })
  );
  return [...options.values()].sort((a, b) =>
    compareMigrationPaths(a.path, b.path)
  );
};

/**
 * The target profile the runs of one plan use, shown where an application
 * reaches the plan by several. Which one is meant is never guessed: it reads
 * "None" until the user chooses, or takes the latest run's. A choice sets every
 * application that has that profile.
 */
export const RunTargetProfileField: React.FC<{
  id: string;
  rows: readonly RunRow[];
  /** Run again, or a retry: plain text. */
  isFixed: boolean;
  onSelect: (targetProfileId: number | null) => void;
}> = ({ id, rows, isFixed, onSelect }) => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = React.useState(false);
  const choosing = rowsWithChoice(rows);
  if (choosing.length === 0) return null;

  const label = t("agentic.runWizard.targetProfile");
  const helperId = `${id}-helper`;
  const options = toOptions(choosing);
  const noneCount = choosing.filter(
    ({ targetProfile }) => targetProfile?.path == null
  ).length;
  const used = options.filter(({ path }) =>
    choosing.some(
      ({ targetProfile }) =>
        targetProfile?.path?.targetProfile.id === path.targetProfile.id
    )
  );
  const text = [
    ...used.map(({ path }) => path.targetProfile.name),
    ...(noneCount > 0 ? [t("terms.none")] : []),
  ].join(", ");
  const archetypes = new Map<number, string>(
    options.map(({ path: { archetype } }) => [archetype.id, archetype.name])
  );
  const toOption = ({ path, count }: (typeof options)[number]) => (
    <SelectOption
      key={path.targetProfile.id}
      value={path.targetProfile.id}
      description={
        count < choosing.length
          ? t("agentic.runWizard.targetProfileAppliesTo", {
              count,
              total: choosing.length,
            })
          : undefined
      }
    >
      {path.targetProfile.name}
    </SelectOption>
  );
  const none = <SelectOption value={NONE}>{t("terms.none")}</SelectOption>;
  return (
    <Form onSubmit={(event) => event.preventDefault()}>
      <FormGroup
        label={label}
        {...(isFixed ? { role: "group" } : { fieldId: id })}
      >
        {isFixed ? (
          <Content component="p">{text}</Content>
        ) : (
          <Select
            id={`${id}-select`}
            isOpen={isOpen}
            onOpenChange={setIsOpen}
            // Every one in use: the applications can differ.
            selected={[
              ...used.map(({ path }) => path.targetProfile.id),
              ...(noneCount > 0 ? [NONE] : []),
            ]}
            onSelect={(_event, value) => {
              setIsOpen(false);
              onSelect(value === NONE ? null : Number(value));
            }}
            shouldFocusToggleOnSelect
            shouldFocusFirstItemOnOpen
            maxMenuHeight={MENU_HEIGHT}
            isScrollable
            popperProps={{ appendTo: inRunDialog, preventOverflow: true }}
            toggle={(ref) => (
              <MenuToggle
                ref={ref}
                id={id}
                aria-label={t("agentic.runWizard.selectValue", {
                  label,
                  value: text,
                })}
                aria-describedby={noneCount > 0 ? helperId : undefined}
                onClick={() => setIsOpen(!isOpen)}
                isExpanded={isOpen}
              >
                {text}
              </MenuToggle>
            )}
          >
            {archetypes.size === 1 ? (
              <SelectList aria-label={label}>
                {none}
                {options.map(toOption)}
              </SelectList>
            ) : (
              <>
                {/* In a group: a bare list beside groups is squeezed flat. */}
                <SelectGroup>
                  <SelectList aria-label={label}>{none}</SelectList>
                </SelectGroup>
                {[...archetypes].map(([archetypeId, name]) => (
                  <React.Fragment key={archetypeId}>
                    <Divider />
                    <SelectGroup label={name} labelHeadingLevel="h4">
                      <SelectList aria-label={name}>
                        {options
                          .filter(
                            ({ path }) => path.archetype.id === archetypeId
                          )
                          .map(toOption)}
                      </SelectList>
                    </SelectGroup>
                  </React.Fragment>
                ))}
              </>
            )}
          </Select>
        )}
        {noneCount > 0 && (
          <FormHelperText id={helperId}>
            <HelperText>
              <HelperTextItem>
                {t("agentic.runWizard.targetProfileNone", {
                  count: noneCount,
                })}
              </HelperTextItem>
            </HelperText>
          </FormHelperText>
        )}
      </FormGroup>
    </Form>
  );
};
