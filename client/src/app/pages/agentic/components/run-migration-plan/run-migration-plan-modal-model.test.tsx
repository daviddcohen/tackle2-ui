import userEvent from "@testing-library/user-event";

import { ModelProjection } from "@app/agentic";
import { stubAgentic } from "@app/test-config/agentic-stubs";
import { withoutCapabilities } from "@app/test-config/capabilities";
import { screen, waitFor, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  billing,
  choosePlan,
  dialog,
  expectNextDisabled,
  expectNextEnabled,
  footerLines,
  ledger,
  liftPlan,
  migrator,
  model,
  pickOption,
  plan,
  planRef,
  reasonOf,
  renderDialog,
  runFromSkills,
  serve,
  startRuns,
  statusOf,
  toReview,
  toSkills,
  waitForRows,
} from "./run-migration-plan-modal.helpers";
import { RunAgainRun } from "./run-row-plans";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router", () => jest.requireActual("react-router"));
jest.setTimeout(30000);

const claude = model("Claude");
const gpt = model("GPT");

/** Serves the plans with an agent that names no model. */
const serveOpenModel = (...models: ModelProjection[]) => {
  const starts = serve();
  stubAgentic(server, {
    agents: [{ ...migrator, model: { id: "", name: "" } }],
    models,
  });
  return starts;
};

const modelField = () =>
  within(dialog()).getByRole("button", { name: /^Model: / });
const chooseModel = async (name: string) => {
  await userEvent.click(modelField());
  await pickOption(name);
};

describe("RunMigrationPlanModal, the model of the runs", () => {
  it("asks for a model that can be used, shows it on Review and runs on it", async () => {
    const starts = serveOpenModel(gpt, model("Down", "unreachable"), claude);
    renderDialog([billing, ledger], { plan: planRef });
    await waitForRows();
    await toSkills();
    expectNextDisabled();
    expect(footerLines()).toEqual(["Select a model"]);
    await userEvent.click(modelField());
    expect(
      (await screen.findAllByRole("option")).map((option) => option.textContent)
    ).toEqual(["Claude (Acme)", "GPT (Acme)"]);
    await pickOption("GPT");
    expect(modelField()).toHaveAccessibleName("Model: GPT (Acme)");

    await toReview();
    expect(within(dialog()).getByText("GPT (Acme)")).toBeInTheDocument();
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Back" })
    );
    await runFromSkills();
    await waitFor(() => expect(starts).toHaveLength(2));
    expect(starts.map(({ gateway }) => gateway)).toEqual(["gpt", "gpt"]);
  });

  it("asks for a model with every capability off", async () => {
    withoutCapabilities();
    const starts = serveOpenModel(claude, gpt);
    renderDialog([billing]);
    await waitForRows();
    await choosePlan("Billing", plan.name);
    await toSkills();
    expect(footerLines()).toEqual(["Select a model"]);
    await chooseModel("GPT");
    await runFromSkills();
    await waitFor(() => expect(starts).toHaveLength(1));
    expect(starts[0].gateway).toBe("gpt");
  });

  it("fills in the only model", async () => {
    const starts = serveOpenModel(claude);
    renderDialog([billing], { plan: planRef });
    await waitForRows();
    await startRuns();
    await waitFor(() => expect(starts).toHaveLength(1));
    expect(starts[0].gateway).toBe("claude");
  });

  it("asks for no model where every agent has its own", async () => {
    const starts = serve();
    renderDialog([billing], { plan: planRef });
    await waitForRows();
    await toSkills();
    expect(
      within(dialog()).queryByRole("button", { name: /^Model: / })
    ).toBeNull();
    await runFromSkills();
    await waitFor(() => expect(starts).toHaveLength(1));
    expect(starts[0]).not.toHaveProperty("gateway");
  });

  it("does not start on a model that can no longer be used, until another is chosen", async () => {
    const starts = serveOpenModel(claude, gpt);
    renderDialog([billing], { plan: planRef });
    await waitForRows();
    await toSkills();
    await chooseModel("GPT");
    await toReview();
    stubAgentic(server, {
      models: [claude, model("GPT", "unreachable"), model("Llama")],
    });
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Run" })
    );
    await waitForRows();
    expect(await reasonOf("Billing")).toBe(
      "agentic.execution.startModelUnusable"
    );
    expect(starts).toHaveLength(0);

    await toSkills();
    expect(footerLines()).toEqual(["Select a model"]);
    await chooseModel("Claude");
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "Back" })
    );
    await waitForRows();
    expect(statusOf("Billing")).toBe("Ready to start");
    await startRuns();
    await waitFor(() => expect(starts).toHaveLength(1));
    expect(starts[0].gateway).toBe("claude");
  });

  it("says why the plan cannot run without a usable model", async () => {
    serveOpenModel();
    renderDialog([billing], { plan: planRef });
    await waitForRows();
    expectNextDisabled();
    expect(dialog()).toHaveTextContent(
      "No usable model for this plan's agents. Ask a Hub administrator."
    );
  });

  it("runs again on the same model, and asks where the earlier runs differ", async () => {
    const starts = serveOpenModel(claude, gpt);
    const liftRef = { id: liftPlan.id, name: liftPlan.name };
    renderDialog([billing, { id: 3, name: "Claims Intake" }, ledger], {
      rerun: new Map<number, RunAgainRun>([
        [1, { plan: planRef, modelId: "gpt", excludedSkills: [] }],
        [3, { plan: liftRef, modelId: "gpt", excludedSkills: [] }],
        [6, { plan: liftRef, modelId: "claude", excludedSkills: [] }],
      ]),
    });
    await waitForRows();
    await toSkills();
    // Two sections: one has the choice, one the model as text.
    expect(modelField()).toHaveAccessibleName("Model: Select a model");
    await userEvent.click(
      within(dialog()).getByRole("button", {
        name: new RegExp(`^${plan.name}`),
      })
    );
    expect(within(dialog()).getByText("GPT (Acme)")).toBeInTheDocument();
    await chooseModel("Claude");
    await waitFor(expectNextEnabled);
    await runFromSkills();
    await waitFor(() => expect(starts).toHaveLength(3));
    expect(
      Object.fromEntries(
        starts.map(({ applicationId, gateway }) => [applicationId, gateway])
      )
    ).toEqual({ 1: "gpt", 3: "claude", 6: "claude" });
  });
});
