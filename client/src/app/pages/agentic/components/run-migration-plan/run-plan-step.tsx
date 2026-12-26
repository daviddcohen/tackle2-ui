import * as React from "react";
import { useTranslation } from "react-i18next";
import {
  Flex,
  FlexItem,
  Form,
  FormGroup,
  Grid,
  GridItem,
  Radio,
} from "@patternfly/react-core";
import spacing from "@patternfly/react-styles/css/utilities/Spacing/spacing";

import { EntityId } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";
import SimpleSelect from "@app/components/FilterToolbar/components/SimpleSelect";

import { MENU_HEIGHT, inRunDialog } from "./run-dialog-elements";
import { CannotRunSection } from "./run-review-step";
import { planBlockerText } from "./run-row-plans";
import { countProposed, isHeldBack, takesPlan } from "./run-rows";
import { RunMigrationPlanState } from "./use-run-migration-plan";

const CHOICE_ID = "run-migration-plan-choice";

/**
 * The first step for several applications: assign their plans one by one, in the
 * next step, or one plan to all. `children`: the target branch.
 */
export const RunPlanStep: React.FC<{
  state: RunMigrationPlanState;
  children: React.ReactNode;
}> = ({ state, children }) => {
  const { t } = useTranslation();
  const { plans, planChoice, setPlanChoice, rows } = state;
  const planForAll = t("agentic.runWizard.planForAll");
  const placeholder =
    plans.length > 0
      ? t("agentic.runWizard.selectPlan")
      : t("agentic.plan.emptyTitle");
  const appliesTo = (planId: EntityId) =>
    capabilities.targetProfilePlans
      ? t("agentic.runWizard.appliesToApplications", {
          // As one plan for all: without those in review or already running.
          count: countProposed(
            rows.filter((row) => takesPlan(row) && !isHeldBack(row)),
            planId
          ),
          total: rows.length,
        })
      : undefined;
  return (
    <Grid hasGutter>
      <GridItem lg={8}>
        {/* Only Next moves on: Enter in the target branch must not. */}
        <Form onSubmit={(event) => event.preventDefault()}>
          <FormGroup
            label={t("agentic.entity.migrationPlan")}
            fieldId={CHOICE_ID}
            role="radiogroup"
            isRequired
            isStack
          >
            <Radio
              id={`${CHOICE_ID}-by-application`}
              name={CHOICE_ID}
              // As tall as the row with the select.
              className={spacing.pySm}
              label={t("agentic.runWizard.plansByApplication")}
              isChecked={planChoice?.isOnePlan === false}
              onChange={() => setPlanChoice({ isOnePlan: false })}
            />
            <Flex
              flexWrap={{ default: "nowrap" }}
              alignItems={{ default: "alignItemsCenter" }}
            >
              <FlexItem>
                <Radio
                  id={`${CHOICE_ID}-one-plan`}
                  name={CHOICE_ID}
                  label={planForAll}
                  isChecked={planChoice?.isOnePlan === true}
                  onChange={() => setPlanChoice({ isOnePlan: true })}
                />
              </FlexItem>
              <FlexItem flex={{ default: "flex_1" }}>
                <SimpleSelect
                  toggleId="run-migration-plan-for-all"
                  toggleAriaLabel={t("agentic.runWizard.selectValue", {
                    label: planForAll,
                    value: planChoice?.plan?.name ?? placeholder,
                  })}
                  ariaLabel={planForAll}
                  placeholderText={placeholder}
                  options={plans.map((plan) => {
                    const blocker = planBlockerText(plan, t);
                    return {
                      value: plan.id,
                      label: plan.name,
                      optionProps: {
                        description: blocker ?? appliesTo(plan.id),
                        isAriaDisabled: blocker != null,
                      },
                    };
                  })}
                  value={planChoice?.plan?.id}
                  onSelect={(planId) =>
                    setPlanChoice({
                      isOnePlan: true,
                      plan: plans.find(({ id }) => id === planId),
                    })
                  }
                  popperProps={{
                    appendTo: inRunDialog,
                    preventOverflow: true,
                    maxWidth: "20rem",
                  }}
                  maxMenuHeight={MENU_HEIGHT}
                />
              </FlexItem>
            </Flex>
          </FormGroup>
          {children}
        </Form>
      </GridItem>
      {planChoice?.isOnePlan && state.isNoneRunning && (
        <GridItem>
          <CannotRunSection rows={state.cannotRunRows} />
        </GridItem>
      )}
    </Grid>
  );
};
