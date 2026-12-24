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
import {
  getAuthHeaders,
  safeParseJson,
  selectItemsPerPage,
} from "../../../../utils/utils";
import {
  planRunLink,
  planRunStatus,
  planRunsPath,
  runMigrationPlan,
  runPlanCurrentStep,
  runPlanDialog,
  runPlanOption,
  runPlanPrimaryButton,
  runPlanSelect,
  runPlanTargetBranch,
  showAllPlans,
} from "../../../views/agentic.view";
import {
  applicationLink,
  sideKebabMenu,
} from "../../../views/applicationinventory.view";

export interface MigrationPlanOptions {
  /** Agent the plan's stage runs. Defaults to a shipped one. */
  agent?: string;
  /** Gateway the stage runs on. Defaults to the first Ready one. */
  gateway?: string;
  instructions?: string;
}

export interface PlanRunOptions {
  /** The migration plan to run, by the name the console shows. */
  plan: string;
  /**
   * Hub application id as a string. Defaults to the first application the
   * inventory lists, since an id is not stable across clusters.
   */
  application?: string;
}

export interface CreatePlanRunOutcome {
  runName: string;
  /** The plan runs list as the start left it: filtered to its runs. */
  runsUrl: string;
  targetBranch: string;
}

export interface PlanRunResult {
  status: string;
  row: string;
  timedOut: boolean;
}

interface AgenticResource {
  metadata: { name: string };
  spec: Record<string, unknown>;
  status?: { conditions?: { type: string; status: string }[] };
}

const TERMINAL = /^(Succeeded|Failed|Canceled)/;
const HUB_AGENTIC = "/hub/agentic";
const POLL_MS = 10_000;

const isReady = ({ status }: AgenticResource) =>
  status?.conditions?.some(
    ({ type, status }) => type === "Ready" && status === "True"
  ) ?? false;

/** The Hub sends these lists and resources as text: parsed here. */
const hubGet = <T>(path: string, fallback: T): Cypress.Chainable<T> =>
  getAuthHeaders().then((headers) =>
    cy
      .request({ url: `${HUB_AGENTIC}/${path}`, headers })
      .then(({ body }) =>
        cy.wrap(safeParseJson(body, fallback), { log: false })
      )
  );

const hubResource = (path: string) =>
  hubGet<AgenticResource>(path, { metadata: { name: "" }, spec: {} });

const hubCreate = (path: string, body: AgenticResource) =>
  getAuthHeaders().then((headers) =>
    cy.request({ method: "POST", url: `${HUB_AGENTIC}/${path}`, headers, body })
  );

/** Clicks the dialog's Next or Run, once it can be used. */
const clickPrimary = (name: RegExp) =>
  cy
    .contains(runPlanPrimaryButton, name)
    .should("not.have.attr", "aria-disabled", "true")
    .and("not.be.disabled")
    .click();

export class PlanRun {
  /**
   * Create a one stage migration plan through the Hub, ready to run, and
   * return its name.
   *
   * The shipped agents declare no gateways, and a plan runs each stage on its
   * agent's own model, so the stage uses a copy of the shipped agent that names
   * one. The copy keeps the rest of the spec: the shipped image and skills are
   * what runs.
   */
  static createPlan(
    name: string,
    options: MigrationPlanOptions = {}
  ): Cypress.Chainable<string> {
    const agent = options.agent ?? "migration-plan-agent";
    const instructions =
      options.instructions ??
      "List the top-level files in the repository, then name the build tool " +
        "this project uses. One sentence.";

    return hubGet<AgenticResource[]>("gateways", [])
      .then((gateways) => {
        const gateway =
          options.gateway ?? gateways.find(isReady)?.metadata.name;
        if (gateway == null) {
          throw new Error(
            "the cluster has no Ready Gateway, which is a cluster " +
              "prerequisite rather than a UI failure."
          );
        }
        hubResource(`agents/${agent}`).then(({ spec }) =>
          hubCreate("agents", {
            metadata: { name },
            spec: { ...spec, gateways: [{ ref: gateway }] },
          })
        );
        hubCreate("workflows", {
          metadata: { name },
          spec: { stages: [{ name: "run", agentRef: name, instructions }] },
        });
      })
      .then(() => PlanRun.waitForPlanReady(name));
  }

  /** A plan the controller has not reported Ready cannot be chosen. */
  private static waitForPlanReady(
    name: string,
    attempts = 12
  ): Cypress.Chainable<string> {
    return hubResource(`workflows/${name}`).then((plan) => {
      if (isReady(plan)) {
        return cy.wrap(name, { log: false });
      }
      if (attempts <= 1) {
        throw new Error(
          `migration plan ${name} is not Ready: ${JSON.stringify(plan.status)}`
        );
      }
      cy.wait(5_000);
      return PlanRun.waitForPlanReady(name, attempts - 1);
    });
  }

  static deletePlan(name: string): void {
    getAuthHeaders().then((headers) => {
      ["workflows", "agents"].forEach((path) =>
        cy.request({
          method: "DELETE",
          url: `${HUB_AGENTIC}/${path}/${name}`,
          headers,
          failOnStatusCode: false,
        })
      );
    });
  }

  /** Start a run from the application's row in the inventory. */
  static create({
    plan,
    application,
  }: PlanRunOptions): Cypress.Chainable<CreatePlanRunOutcome> {
    cy.visit("/applications");
    cy.get(applicationLink(), { timeout: 60_000 }).should("exist");
    // The application asked for can be past the first page.
    selectItemsPerPage(100);
    cy.get(applicationLink(application), { timeout: 60_000 })
      .first()
      .closest("tr")
      .find(sideKebabMenu)
      .click();
    // Off while the application cannot run at all, for example with no
    // source credential: a cluster prerequisite, so say so.
    cy.contains("[role='menuitem']", runMigrationPlan)
      .should(($item) => {
        expect($item, runMigrationPlan).to.have.length(1);
        expect(
          $item.attr("aria-disabled"),
          "Run migration plan is off for this application"
        ).to.not.equal("true");
      })
      .click();

    // Step 1, Plan and applications. The menu opens on the plans the
    // application's target profiles lead to, or on every plan.
    cy.get(runPlanDialog).find(runPlanSelect, { timeout: 60_000 }).click();
    cy.get(runPlanDialog).find(runPlanOption).should("exist");
    cy.get(runPlanDialog).then(($dialog) => {
      if ($dialog.find(`${runPlanOption}:contains("${plan}")`).length === 0) {
        cy.contains(runPlanOption, showAllPlans).click();
      }
    });
    cy.contains(runPlanOption, plan)
      .should("not.have.attr", "aria-disabled", "true")
      .click();
    cy.get(runPlanSelect).should("have.text", plan);

    return cy
      .get(runPlanTargetBranch)
      .invoke("val")
      .then((targetBranch) => {
        clickPrimary(/^Next$/);
        cy.contains(runPlanCurrentStep, "Skills");
        clickPrimary(/^Next$/);
        // Review says what Run starts: the plan, on the target branch.
        cy.contains(runPlanCurrentStep, "Review");
        cy.get(runPlanDialog)
          .should("contain.text", plan)
          .and("contain.text", targetBranch);
        clickPrimary(/^Run$/);

        // The start lands on the plan runs list, filtered to its runs, which
        // is where the generated name can be read.
        cy.location("pathname", { timeout: 60_000 }).should(
          "equal",
          planRunsPath
        );
        cy.get(runPlanDialog).should("not.exist");
        return cy
          .get(planRunLink, { timeout: 60_000 })
          .should("have.length", 1)
          .invoke("attr", "href")
          .then((href) =>
            cy.url().then((runsUrl) => ({
              runName: String(href).split("/").pop() ?? "",
              runsUrl,
              targetBranch: String(targetBranch ?? ""),
            }))
          );
      });
  }

  /**
   * Poll the plan runs table until the run ends, and return the whole row.
   * The table is used rather than the run's page because Status is a discrete
   * value there, and the row text is what makes a failure message
   * self-explaining.
   */
  static waitForEnd(
    { runName, runsUrl }: CreatePlanRunOutcome,
    timeoutMinutes = 12
  ): Cypress.Chainable<PlanRunResult> {
    const attempts = Math.ceil((timeoutMinutes * 60_000) / POLL_MS);

    const poll = (remaining: number): Cypress.Chainable<PlanRunResult> => {
      cy.visit(runsUrl);
      return (
        cy
          // Generously, because this follows a full page load: at the default
          // command timeout one slow render ends the poll and reports a run
          // that is merely still going as failed.
          .get(`a[href="${planRunsPath}/${runName}"]`, { timeout: 60_000 })
          .closest("tr")
          .find("td")
          .then(($cells) => {
            // The status is read from its own cell. Matched against the joined
            // row, a run name, an application or a plan carrying the word
            // would end the poll early or satisfy the success assertion.
            const text = $cells.filter(planRunStatus).text().trim();
            const status = text.match(TERMINAL)?.[1];
            // Join the cells rather than taking the row's text, which runs
            // them together.
            const row = $cells
              .toArray()
              .map((cell) => cell.innerText.trim())
              .filter((cell) => cell !== "")
              .join(" | ");
            if (status != null || remaining <= 1) {
              // Distinguish "finished, badly" from "we stopped watching", which
              // otherwise both surface as a status other than Succeeded.
              return cy.wrap(
                { status: status ?? text, row, timedOut: status == null },
                { log: false }
              );
            }
            cy.wait(POLL_MS);
            return poll(remaining - 1);
          })
      );
    };

    return poll(attempts);
  }

  /** Why a run ended as it did, from the Hub: the table has no reason column. */
  static conditions(runName: string): Cypress.Chainable<string> {
    return hubResource(`workflowruns/${runName}`).then(({ status }) =>
      JSON.stringify(status?.conditions ?? [])
    );
  }
}
