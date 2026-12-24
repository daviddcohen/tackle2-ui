/*
Copyright © 2021 the Konveyor Contributors (https://konveyor.io/)

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.
*/
/** The application's action. */
export const runMigrationPlan = "Run migration plan";

/** Around the dialog, where its menus open as well. */
export const runPlanDialog = "#run-migration-plan-dialog";
export const runPlanCurrentStep = `${runPlanDialog} [aria-current="step"]`;
/** The menu in an application's row that chooses its migration plan. */
export const runPlanSelect =
  "button[id^='run-migration-plan-plan-'][id$='-toggle']";
/** Step 2's menu that chooses the model of the plan's runs. */
export const runPlanModel = `${runPlanDialog} button[id$='-model']`;
export const runPlanOption = "[role='option']";
/** The last option, where the menu does not list every plan yet. */
export const showAllPlans = "Show all plans";
export const runPlanTargetBranch = "#run-migration-plan-target-branch";
export const runPlanPrimaryButton = `${runPlanDialog} button.pf-m-primary`;

export const planRunsPath = "/plan-runs";
/** The Name cell of the plan runs table links to the run's page. */
export const planRunLink = 'td[data-label="Name"] a[href^="/plan-runs/"]';
/**
 * Cells in the plan runs table, addressed by the dataLabel the table controls
 * set from the column name. Matching a status against the whole row would let
 * the run name, the application or the plan satisfy it.
 */
export const planRunStatus = 'td[data-label="Status"]';
