import * as React from "react";
import { yupResolver } from "@hookform/resolvers/yup";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { object, string } from "yup";

import { PreflightFixedPlan, defaultTargetBranch } from "@app/agentic";
import { capabilities } from "@app/agentic/capabilities";

import { PlanChoice } from "./start-groups";
import { MigrationPreflightValues } from "./use-preflight-state";

/**
 * The form of the Run migration plan dialog, read once when it mounts:
 * each target profile's plan unless `initialValues` or the fixed plan say
 * otherwise (one plan for all without target profile plans, where every run
 * needs an explicit plan), and a fresh target branch, so a run never
 * reuses a pushed branch. Returns the form and its watched plan choice and
 * branch.
 */
export const usePreflightForm = (
  initialValues: Partial<PlanChoice> | undefined,
  fixedPlan: PreflightFixedPlan | undefined
) => {
  const { t } = useTranslation();
  const schema = React.useMemo(
    () =>
      object({
        planSelection: string().oneOf(["recommended", "single"]).required(),
        planId: string().when("planSelection", {
          is: "single",
          then: (field) =>
            field.required(t("agentic.execution.planOverrideRequired")),
        }),
        targetBranch: string()
          .trim()
          .required(t("agentic.execution.targetBranchRequired")),
      }),
    [t]
  );
  const [defaultValues] = React.useState(
    (): MigrationPreflightValues => ({
      planSelection: "recommended",
      planId: "",
      ...initialValues,
      ...(capabilities.targetProfilePlans
        ? {}
        : { planSelection: "single" as const }),
      ...(fixedPlan != null
        ? { planSelection: "single" as const, planId: fixedPlan.id }
        : {}),
      targetBranch: defaultTargetBranch(),
    })
  );
  const form = useForm<MigrationPreflightValues>({
    defaultValues,
    mode: "onChange",
    resolver: yupResolver(schema),
  });
  const planSelection = useWatch({
    control: form.control,
    name: "planSelection",
  });
  const planId = useWatch({ control: form.control, name: "planId" });
  const targetBranch = useWatch({
    control: form.control,
    name: "targetBranch",
  });
  const choice: PlanChoice = React.useMemo(
    () => ({ planSelection, planId }),
    [planSelection, planId]
  );
  return { form, choice, targetBranch };
};
