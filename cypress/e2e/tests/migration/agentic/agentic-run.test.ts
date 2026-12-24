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
/// <reference types="cypress" />

import { getRandomWord } from "../../../../utils/data_utils";
import { login } from "../../../../utils/utils";
import { PlanRun } from "../../../models/migration/agentic/plan-run";

/**
 * Drive the agentic UI the way a user does: run a migration plan on an
 * application, and wait for the run to finish.
 *
 * This runs a COPY of a shipped agent. The shipped agents declare no gateways,
 * which is intentional - Agent.spec.gateways is an allowlist and an empty list
 * constrains nothing - and a run with no gateway fails validation immediately
 * with InvalidGateway. A plan runs each stage on its agent's own model, so the
 * setup makes a one stage plan with a copy of that agent on a Ready Gateway.
 *
 * Not covered: running a shipped agent itself. It has no gateway until an
 * administrator sets its model, and a test should not change it for everyone.
 *
 * Requires a Ready Gateway on the cluster and a Hub application whose
 * repository the harness can clone and push to. Override with Cypress env vars:
 * agenticAgent, agenticApplication, agenticGateway, agenticInstructions.
 */
describe(["@agentic"], "Agentic run from the console", () => {
  const plan = `e2e-plan-${getRandomWord(8).toLowerCase()}`;

  before("Login and create a migration plan", function () {
    login();
    cy.visit("/");
    PlanRun.createPlan(plan, {
      agent: Cypress.env("agenticAgent"),
      gateway: Cypress.env("agenticGateway"),
      instructions: Cypress.env("agenticInstructions"),
    });
  });

  it("starts a plan run that reaches Succeeded", function () {
    PlanRun.create({
      plan,
      application: Cypress.env("agenticApplication"),
    }).then((created) => {
      cy.log(`run ${created.runName}, target branch ${created.targetBranch}`);

      PlanRun.waitForEnd(created).then(({ status, row, timedOut }) => {
        PlanRun.conditions(created.runName).then((conditions) => {
          const ran = timedOut
            ? "was still running when the test stopped waiting"
            : "did not succeed";

          // Assert the status cell, while reporting the whole row and the
          // run's conditions, so the failure carries the reason without the
          // reason being able to satisfy the assertion.
          expect(
            status,
            `run ${created.runName} ${ran}. Row: ${row}. Conditions: ${conditions}`
          ).to.equal("Succeeded");
        });
      });
    });
  });

  after("Delete the migration plan", function () {
    PlanRun.deletePlan(plan);
  });
});
