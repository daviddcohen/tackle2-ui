import userEvent from "@testing-library/user-event";

import { PlanRun, SkillsByStage, StageAgentRun } from "@app/agentic";
import {
  stubAgentic,
  stubAgenticPending,
} from "@app/test-config/agentic-stubs";
import { screen, waitFor, within } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  agentRunOf,
  fact,
  probe,
  recorded,
  renderStage,
  resetTranscript,
  restoreScrollIntoView,
  run,
  stage,
  useAgentRuns,
  useRun,
} from "./__fixtures__/stage-page";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);
jest.mock("react-router-dom", () => jest.requireActual("react-router-dom"));
jest.mock("@monaco-editor/react", () =>
  jest.requireActual("@app/test-config/fake-monaco-editor")
);
// react-markdown is ESM only; the transcript passes it messages verbatim.
jest.mock("react-markdown", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="markdown">{children}</div>
  ),
}));
jest.mock("@patternfly/react-log-viewer", () =>
  jest.requireActual("@app/test-config/fake-log-viewer")
);

const mockGrantedScopes = { all: true };
jest.mock("@app/auth", () => ({
  ...jest.requireActual("@app/auth"),
  useHasSomeScopes: () => mockGrantedScopes.all,
}));

afterEach(restoreScrollIntoView);

beforeEach(() => {
  mockGrantedScopes.all = true;
  resetTranscript();
  useAgentRuns([]);
});

describe("StageRunDetail", () => {
  describe("a run on several applications", () => {
    const customer = { id: 1, name: "Customer Management" };
    const inventory = { id: 2, name: "Inventory Service" };
    const proposalAgent = { id: "1", name: "Prepare proposal Agent" };
    const migrateAgent = { id: "2", name: "Migrate Agent" };
    const skills: SkillsByStage = {
      stages: [
        {
          order: 1,
          name: "Prepare proposal",
          agent: proposalAgent,
          stageId: "1",
          skills: [
            {
              skill: { id: "10", name: "API compatibility checklist" },
              loadPolicy: "skill",
              from: [{ kind: "agent", agent: proposalAgent }],
              excluded: false,
            },
          ],
        },
        {
          order: 2,
          name: "Migrate",
          agent: migrateAgent,
          stageId: "2",
          skills: [
            {
              skill: { id: "20", name: "Jakarta EE namespace migration" },
              loadPolicy: "skill",
              from: [{ kind: "agent", agent: migrateAgent }],
              excluded: false,
            },
          ],
        },
      ],
      everyStage: [customer, inventory].map((application) => ({
        application,
        skills: [
          {
            skill: {
              id: String(100 + application.id),
              name: `${application.name} conventions`,
            },
            loadPolicy: "rule" as const,
            from: [{ kind: "application" as const, application }],
            excluded: false,
          },
        ],
      })),
    };
    const severalRun = (
      status: "Failed" | "AwaitingApproval" | "Running",
      overrides: Partial<PlanRun> = {}
    ): PlanRun => ({
      ...run(
        [
          stage(1, "Prepare proposal", status, {
            requiresApproval: true,
            startedAt: "2026-11-10T10:06:00Z",
            output: "Error: Unable to resolve dependency tree.",
          }),
          stage(2, "Migrate", "Pending"),
        ],
        status
      ),
      applications: [customer, inventory],
      skills,
      ...overrides,
    });
    /** Customer Management's agent run is the first; Inventory Service's differs in everything. */
    const severalAgentRuns = (
      customerPhase: StageAgentRun["phase"],
      inventoryPhase: StageAgentRun["phase"]
    ) => [
      agentRunOf("1", {
        application: customer,
        phase: customerPhase,
        startedAt: "2026-11-10T10:06:00Z",
        podName: "pod-customer",
      }),
      agentRunOf("1", {
        name: "run-1-stage-1-app-2",
        application: inventory,
        phase: inventoryPhase,
        startedAt: "2026-11-11T12:00:00Z",
        podName: "pod-inventory",
      }),
    ];
    /** Each agent run's transcript and log name it. */
    const useNamedViews = () =>
      stubAgentic(server, {
        agentRunTranscripts: ({ name }) => ({
          status: "complete",
          lines: [
            recorded({
              sessionUpdate: "agent_message_chunk",
              content: { type: "text", text: `Working on ${name}` },
            }),
          ],
        }),
        agentRunLogs: ({ name, container }) => ({
          [container]: {
            text: `log of ${name}\n`,
            source: "saved",
            complete: true,
          },
        }),
      });
    const useSeveralAgentRuns = (
      customerPhase: StageAgentRun["phase"],
      inventoryPhase: StageAgentRun["phase"]
    ) => {
      useAgentRuns(severalAgentRuns(customerPhase, inventoryPhase));
      useNamedViews();
    };
    const header = async () =>
      (await screen.findByRole("heading", { level: 1 })).closest(
        ".pf-v6-c-page__main-section"
      ) as HTMLElement;
    const searchParam = (key: string) =>
      new URLSearchParams(probe.search).get(key);
    /** Transcript, Logs and YAML of the selected application carry no alert. */
    const expectNoAlertOnViews = async () => {
      Element.prototype.scrollIntoView = jest.fn();
      for (const name of ["Transcript", "Logs", "YAML"]) {
        await userEvent.click(screen.getByRole("tab", { name }));
        await waitFor(() =>
          expect(screen.getByRole("tab", { name })).toHaveAttribute(
            "aria-selected",
            "true"
          )
        );
        expect(screen.queryByRole("heading", { name: /alert:/ })).toBeNull();
      }
      await userEvent.click(screen.getByRole("tab", { name: "Details" }));
    };
    const pickApplication = async (name: string) => {
      await userEvent.click(
        screen.getByRole("button", { name: /^Application: / })
      );
      await userEvent.click(
        await screen.findByRole("option", { name: new RegExp(`^${name}`) })
      );
    };

    it("opens on the application whose agent run needs attention, written once to the URL", async () => {
      useRun(severalRun("Failed"));
      useSeveralAgentRuns("Succeeded", "Failed");
      renderStage("1", "?tab=details&other=1");
      const head = await header();
      expect(
        await within(head).findByRole("button", {
          name: "Application: Inventory Service",
        })
      ).toBeVisible();
      expect(searchParam("application")).toBe("2");
      expect(searchParam("tab")).toBe("details");
      expect(searchParam("other")).toBe("1");
      // The status line is Inventory Service's agent run.
      expect(within(head).getByText("Failed")).toBeVisible();
      expect(within(head).getByText(/^Stage 1 of 2 in/)).toHaveTextContent(
        /Started November 11, 2026/
      );
      await waitFor(() =>
        expect(fact("Pod")).toHaveTextContent("pod-inventory")
      );
    });

    it("lists each application with its status, and switches by keyboard", async () => {
      useRun(severalRun("Failed"));
      useSeveralAgentRuns("Succeeded", "Failed");
      renderStage("1");
      const head = await header();
      const toggle = await within(head).findByRole("button", {
        name: "Application: Inventory Service",
      });
      await waitFor(() => expect(searchParam("application")).toBe("2"));

      toggle.focus();
      await userEvent.keyboard("{Enter}");
      const list = await screen.findByRole("listbox", {
        name: "Applications",
      });
      await userEvent.keyboard("{ArrowDown}");
      const options = within(list).getAllByRole("option");
      // The run's order, each with its agent run's status.
      expect(options.map((option) => option.textContent)).toEqual([
        "Customer ManagementSucceeded",
        "Inventory ServiceFailed",
      ]);
      await waitFor(() => expect(options[0]).toHaveFocus());
      await userEvent.keyboard("{Enter}");

      const picked = await within(head).findByRole("button", {
        name: "Application: Customer Management",
      });
      await waitFor(() => expect(picked).toHaveFocus());
      expect(searchParam("application")).toBe("1");
      expect(within(head).getByText("Succeeded")).toBeVisible();
      expect(within(head).getByText(/^Stage 1 of 2 in/)).toHaveTextContent(
        /Started November 10, 2026/
      );
      expect(fact("Pod")).toHaveTextContent("pod-customer");
    });

    it("points to the failed application from another one, on Details only, with nothing to decide", async () => {
      useRun(severalRun("Failed"));
      useSeveralAgentRuns("Succeeded", "Failed");
      renderStage("1", "?application=1");
      await screen.findByRole("button", {
        name: "Application: Customer Management",
      });
      expect(
        await screen.findByRole("heading", {
          name: "Danger alert: Prepare proposal failed for Inventory Service",
        })
      ).toBeVisible();
      expect(
        screen.queryByRole("button", { name: "Run migration plan" })
      ).toBeNull();
      expect(screen.queryByRole("link", { name: "View logs" })).toBeNull();
      expect(
        screen.queryByText("Error: Unable to resolve dependency tree.")
      ).toBeNull();

      // The views of Customer Management carry no alert.
      await expectNoAlertOnViews();

      // "Show" switches every tab to the failed application.
      await userEvent.click(
        await screen.findByRole("button", { name: "Show Inventory Service" })
      );
      const shown = await screen.findByRole("button", {
        name: "Application: Inventory Service",
      });
      // Focus lands on the toggle, like after a choice in the Select.
      await waitFor(() => expect(shown).toHaveFocus());
      expect(searchParam("application")).toBe("2");
      expect(
        screen.getByRole("button", { name: "Run migration plan" })
      ).toBeVisible();
      const viewLogs = screen.getByRole("link", { name: "View logs" });
      const search = new URLSearchParams(
        viewLogs.getAttribute("href")?.split("?")[1]
      );
      expect(search.get("tab")).toBe("logs");
      expect(search.get("application")).toBe("2");
    });

    it("keeps the decision on the waiting application, and says approving moves every application", async () => {
      useRun(severalRun("AwaitingApproval"));
      useSeveralAgentRuns("AwaitingApproval", "Succeeded");
      renderStage("1", "?application=2");
      const head = await header();
      await within(head).findByRole("button", {
        name: "Application: Inventory Service",
      });
      await waitFor(() =>
        expect(within(head).getByText("Succeeded")).toBeVisible()
      );
      // Inventory Service succeeded: a pointer to the application that waits.
      expect(
        await screen.findByRole("heading", {
          name: "Warning alert: Prepare proposal needs approval for Customer Management",
        })
      ).toBeVisible();
      expect(
        screen.queryByRole("button", { name: "Approve and continue" })
      ).toBeNull();
      await expectNoAlertOnViews();

      await userEvent.click(
        screen.getByRole("button", { name: "Show Customer Management" })
      );
      expect(
        await screen.findByText(
          "Prepare proposal Agent finished Prepare proposal for Customer Management. Check its logs and commits, then approve to start Migrate for all 2 applications."
        )
      ).toBeVisible();
      expect(
        screen.getByRole("button", { name: "Approve and continue" })
      ).toBeVisible();
      expect(searchParam("application")).toBe("1");
    });

    /**
     * Customer Management failed stage 1, so its run ended and it never runs
     * stage 2, while Inventory Service runs stage 2 (`inventoryRun`).
     */
    const endedEarly = (inventoryRun: "Running" | "Succeeded"): PlanRun => ({
      ...run(
        [
          stage(1, "Prepare proposal", "Failed", {
            startedAt: "2026-11-10T10:06:00Z",
            applicationStatuses: [
              { applicationId: 1, status: "Failed", runEnded: true },
              { applicationId: 2, status: "Succeeded", runEnded: false },
            ],
          }),
          stage(2, "Migrate", inventoryRun, {
            startedAt: "2026-11-11T13:00:00Z",
            applicationStatuses: [
              { applicationId: 1, status: "Pending", runEnded: true },
              {
                applicationId: 2,
                status: inventoryRun,
                runEnded: inventoryRun !== "Running",
              },
            ],
          }),
        ],
        inventoryRun === "Running" ? "Running" : "Failed"
      ),
      applications: [customer, inventory],
    });
    const endedEarlyAgentRuns = (inventoryRun: "Running" | "Succeeded") => [
      agentRunOf("1", {
        application: customer,
        phase: "Failed",
        startedAt: "2026-11-10T10:06:00Z",
        podName: "pod-customer",
        failureReason: "clone failed: repository not found",
      }),
      agentRunOf("1", {
        name: "run-1-stage-1-app-2",
        application: inventory,
        phase: "Succeeded",
        startedAt: "2026-11-11T12:00:00Z",
        podName: "pod-inventory",
      }),
      agentRunOf("2", {
        name: "run-1-stage-2-app-2",
        application: inventory,
        phase: inventoryRun,
        startedAt: "2026-11-11T13:00:00Z",
        podName: "pod-inventory-2",
      }),
    ];

    it.each(["Running", "Succeeded"] as const)(
      "reads Not run, with no start, for an application whose run ended before the stage (the other application's stage %s)",
      async (inventoryRun) => {
        useRun(endedEarly(inventoryRun));
        useAgentRuns(endedEarlyAgentRuns(inventoryRun));
        useNamedViews();
        renderStage("2", "?application=1");
        const head = await header();
        await within(head).findByRole("button", {
          name: "Application: Customer Management",
        });
        await waitFor(() =>
          expect(within(head).getByText("Not run")).toBeVisible()
        );
        expect(within(head).queryByText(inventoryRun)).toBeNull();
        expect(
          within(head).getByText(/^Stage 2 of 2 in/)
        ).not.toHaveTextContent(/Started/);
        expect(fact("Duration")).not.toHaveTextContent(/\d/);

        // Each application with its own status for the stage.
        await userEvent.click(
          within(head).getByRole("button", { name: /^Application: / })
        );
        const options = within(
          await screen.findByRole("listbox", { name: "Applications" })
        ).getAllByRole("option");
        expect(options.map((option) => option.textContent)).toEqual([
          "Customer ManagementNot run",
          `Inventory Service${inventoryRun}`,
        ]);
        await userEvent.keyboard("{Escape}");

        // Its views say the agent never started, not that it is coming.
        await userEvent.click(screen.getByRole("tab", { name: "YAML" }));
        expect(
          await screen.findByText("The agent did not start for this stage.")
        ).toBeVisible();
        expect(
          screen.queryByText("Waiting for the agent to start.")
        ).toBeNull();
      }
    );

    it("says why the stage did not run for an application whose run ended before it, while another has yet to start it", async () => {
      useRun({
        ...endedEarly("Running"),
        stageRuns: endedEarly("Running").stageRuns.map((stageRun) =>
          stageRun.stageId === "2"
            ? {
                ...stageRun,
                status: "Pending",
                startedAt: undefined,
                applicationStatuses: [
                  { applicationId: 1, status: "Pending", runEnded: true },
                  { applicationId: 2, status: "Pending", runEnded: false },
                ],
              }
            : stageRun
        ),
      });
      useAgentRuns(endedEarlyAgentRuns("Running").slice(0, 2));
      useNamedViews();
      renderStage("2", "?application=1");
      const head = await header();
      await waitFor(() =>
        expect(within(head).getByText("Not run")).toBeVisible()
      );
      expect(
        await screen.findByText(
          "This stage did not run because Prepare proposal failed."
        )
      ).toBeVisible();
      expect(
        screen.queryByText("This stage starts after Prepare proposal finishes.")
      ).toBeNull();

      // Inventory Service still gets to it.
      await pickApplication("Inventory Service");
      expect(
        await screen.findByText(
          "This stage starts after Prepare proposal finishes."
        )
      ).toBeVisible();
      expect(
        screen.queryByText(
          "This stage did not run because Prepare proposal failed."
        )
      ).toBeNull();
    });

    it("says On hold only for an application whose run is held at the stage", async () => {
      const reason = 'AgentWorkflow "java-ee-to-quarkus" is not Ready';
      useRun({ ...endedEarly("Running"), heldReason: reason });
      useAgentRuns(endedEarlyAgentRuns("Running"));
      useNamedViews();
      renderStage("2", "?application=2");
      const head = await header();
      await within(head).findByRole("button", {
        name: "Application: Inventory Service",
      });
      await waitFor(() =>
        expect(within(head).getByText(/^Stage 2 of 2 in/)).toHaveTextContent(
          `· On hold: ${reason}`
        )
      );

      // Customer Management's run ended before the stage.
      await pickApplication("Customer Management");
      await within(head).findByRole("button", {
        name: "Application: Customer Management",
      });
      await waitFor(() =>
        expect(within(head).getByText("Not run")).toBeVisible()
      );
      expect(within(head).queryByText(/On hold/)).toBeNull();
    });

    it("says On hold only for the application whose own run is held, on the stage it is held at", async () => {
      // Customer Management's stage 2 AgentRun could not be created, while
      // Inventory Service runs stage 2.
      const reason =
        'Failed to create AgentRun for stage "2": admission webhook denied the request';
      useRun({
        ...run(
          [
            stage(1, "Prepare proposal", "Succeeded", {
              startedAt: "2026-11-10T10:06:00Z",
              applicationStatuses: [
                { applicationId: 1, status: "Succeeded", runEnded: false },
                { applicationId: 2, status: "Succeeded", runEnded: false },
              ],
            }),
            stage(2, "Migrate", "Running", {
              startedAt: "2026-11-11T13:00:00Z",
              applicationStatuses: [
                {
                  applicationId: 1,
                  status: "Pending",
                  runEnded: false,
                  heldReason: reason,
                },
                { applicationId: 2, status: "Running", runEnded: false },
              ],
            }),
          ],
          "Running"
        ),
        applications: [customer, inventory],
        heldReason: reason,
      });
      useAgentRuns([
        agentRunOf("1", {
          application: customer,
          phase: "Succeeded",
          startedAt: "2026-11-10T10:06:00Z",
        }),
        agentRunOf("1", {
          name: "run-1-stage-1-app-2",
          application: inventory,
          phase: "Succeeded",
          startedAt: "2026-11-11T12:00:00Z",
        }),
        agentRunOf("2", {
          name: "run-1-stage-2-app-2",
          application: inventory,
          phase: "Running",
          startedAt: "2026-11-11T13:00:00Z",
        }),
      ]);
      useNamedViews();
      renderStage("2", "?application=1");
      const head = await header();
      await within(head).findByRole("button", {
        name: "Application: Customer Management",
      });
      await waitFor(() =>
        expect(within(head).getByText(/^Stage 2 of 2 in/)).toHaveTextContent(
          `· On hold: ${reason}`
        )
      );
      expect(within(head).getByText("Pending")).toBeVisible();

      // Inventory Service runs the stage: no hold, its own start.
      await pickApplication("Inventory Service");
      await waitFor(() =>
        expect(within(head).getByText(/^Stage 2 of 2 in/)).toHaveTextContent(
          /Started/
        )
      );
      expect(within(head).queryByText(/On hold/)).toBeNull();
      expect(screen.queryByText(`On hold: ${reason}`)).toBeNull();
      expect(screen.getByText(/Refreshes while the agent runs/)).toBeVisible();
    });

    it("shows the selected application's own failure reason, never another's", async () => {
      useRun(severalRun("Failed"));
      useAgentRuns([
        agentRunOf("1", {
          application: customer,
          phase: "Failed",
          startedAt: "2026-11-10T10:06:00Z",
          failureReason: "clone failed: customer-management not found",
        }),
        agentRunOf("1", {
          name: "run-1-stage-1-app-2",
          application: inventory,
          phase: "Failed",
          startedAt: "2026-11-11T12:00:00Z",
          failureReason: "no write access to inventory-service",
        }),
      ]);
      useNamedViews();
      renderStage("1", "?application=2");
      expect(
        await screen.findByText("no write access to inventory-service")
      ).toBeVisible();
      expect(screen.queryByText(/customer-management not found/)).toBeNull();
      expect(
        screen.queryByText("Error: Unable to resolve dependency tree.")
      ).toBeNull();

      await pickApplication("Customer Management");
      expect(
        await screen.findByText("clone failed: customer-management not found")
      ).toBeVisible();
      expect(
        screen.queryByText("no write access to inventory-service")
      ).toBeNull();
    });

    it("says which other applications failed on the page of one whose stage succeeded", async () => {
      const claims = { id: 3, name: "Claims Processing" };
      useRun({
        ...severalRun("Failed"),
        applications: [customer, inventory, claims],
      });
      useAgentRuns([
        ...severalAgentRuns("Failed", "Succeeded"),
        agentRunOf("1", {
          name: "run-1-stage-1-app-3",
          application: claims,
          phase: "Failed",
          startedAt: "2026-11-11T12:00:00Z",
          podName: "pod-claims",
        }),
      ]);
      useNamedViews();
      renderStage("1", "?application=2");
      const head = await header();
      await within(head).findByRole("button", {
        name: "Application: Inventory Service",
      });
      expect(
        await screen.findByRole("heading", {
          name: "Danger alert: Prepare proposal failed for 2 other applications",
        })
      ).toBeVisible();
      expect(
        screen.getByText(
          "It failed for Customer Management and Claims Processing."
        )
      ).toBeVisible();
      expect(
        screen.queryByRole("heading", {
          name: "Danger alert: Prepare proposal failed",
        })
      ).toBeNull();

      // "Show" still selects the first of them.
      await userEvent.click(
        screen.getByRole("button", { name: "Show Customer Management" })
      );
      await screen.findByRole("button", {
        name: "Application: Customer Management",
      });
      expect(searchParam("application")).toBe("1");
    });

    it("counts an application whose agent run is gone among the others that failed", async () => {
      // Claims Processing's stage AgentRun was deleted, which failed its
      // run at the stage; Customer Management failed on its own.
      const claims = { id: 3, name: "Claims Processing" };
      useRun({
        ...severalRun("Failed", {
          stageRuns: [
            stage(1, "Prepare proposal", "Failed", {
              requiresApproval: true,
              startedAt: "2026-11-10T10:06:00Z",
              applicationStatuses: [
                { applicationId: 1, status: "Failed", runEnded: true },
                { applicationId: 2, status: "Succeeded", runEnded: false },
                { applicationId: 3, status: "Failed", runEnded: true },
              ],
            }),
            stage(2, "Migrate", "Pending"),
          ],
        }),
        applications: [customer, inventory, claims],
      });
      useAgentRuns(severalAgentRuns("Failed", "Succeeded"));
      useNamedViews();
      renderStage("1", "?application=2");
      expect(
        await screen.findByRole("heading", {
          name: "Danger alert: Prepare proposal failed for 2 other applications",
        })
      ).toBeVisible();
      expect(
        screen.getByText(
          "It failed for Customer Management and Claims Processing."
        )
      ).toBeVisible();
    });

    it("shows an application's own run's failure when its agent run is gone", async () => {
      // Customer Management's stage AgentRun was deleted, which failed its
      // run; Inventory Service failed on its own.
      const deleted = 'Stage "1": AgentRun "run-1-stage-1" was deleted';
      useRun(
        severalRun("Failed", {
          stageRuns: [
            stage(1, "Prepare proposal", "Failed", {
              startedAt: "2026-11-10T10:06:00Z",
              applicationStatuses: [
                {
                  applicationId: 1,
                  status: "Failed",
                  runEnded: true,
                  failureReason: deleted,
                },
                { applicationId: 2, status: "Failed", runEnded: true },
              ],
            }),
            stage(2, "Migrate", "Pending"),
          ],
        })
      );
      useAgentRuns([
        agentRunOf("1", {
          name: "run-1-stage-1-app-2",
          application: inventory,
          phase: "Failed",
          startedAt: "2026-11-11T12:00:00Z",
          failureReason: "no write access to inventory-service",
        }),
      ]);
      useNamedViews();
      renderStage("1", "?application=1");
      expect(await screen.findByText(deleted)).toBeVisible();
      expect(
        screen.queryByText(/no write access to inventory-service/)
      ).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Show Inventory Service" })
      ).toBeNull();
    });

    it("names no application when several failed", async () => {
      useRun(severalRun("Failed"));
      useSeveralAgentRuns("Failed", "Failed");
      renderStage("1", "?application=2");
      expect(
        await screen.findByRole("heading", {
          name: "Danger alert: Prepare proposal failed",
        })
      ).toBeVisible();
      expect(
        screen.getByRole("button", { name: "Run migration plan" })
      ).toBeVisible();
    });

    it("shows an application's own failure while another still runs the stage", async () => {
      // The stage aggregate reads Running while Customer Management works.
      useRun(
        severalRun("Running", {
          stageRuns: [
            stage(1, "Prepare proposal", "Running", {
              startedAt: "2026-11-10T10:06:00Z",
            }),
            stage(2, "Migrate", "Pending"),
          ],
        })
      );
      useAgentRuns([
        agentRunOf("1", {
          application: customer,
          phase: "Running",
          startedAt: "2026-11-10T10:06:00Z",
        }),
        agentRunOf("1", {
          name: "run-1-stage-1-app-2",
          application: inventory,
          phase: "Failed",
          startedAt: "2026-11-11T12:00:00Z",
          failureReason: "no write access to inventory-service",
        }),
      ]);
      useNamedViews();
      renderStage("1", "?application=2");
      expect(
        await screen.findByRole("heading", {
          name: "Danger alert: Prepare proposal failed for Inventory Service",
        })
      ).toBeVisible();
      expect(
        screen.getByText("no write access to inventory-service")
      ).toBeVisible();

      // The application that still works reads no failure.
      await pickApplication("Customer Management");
      await screen.findByRole("button", {
        name: "Application: Customer Management",
      });
      await waitFor(() =>
        expect(screen.queryByRole("heading", { name: /alert:/ })).toBeNull()
      );
    });

    it("shows the selected application's commits and duration", async () => {
      useRun(
        severalRun("Failed", {
          stageRuns: [
            stage(1, "Prepare proposal", "Failed", {
              startedAt: "2026-11-10T10:06:00Z",
              completedAt: "2026-11-10T10:15:00Z",
              commits: [
                {
                  hash: "aaaa111",
                  message: "Customer change",
                  stageName: "Prepare proposal",
                  application: customer,
                },
                {
                  hash: "bbbb222",
                  message: "Inventory change",
                  stageName: "Prepare proposal",
                  application: inventory,
                },
              ],
            }),
            stage(2, "Migrate", "Pending"),
          ],
        })
      );
      useAgentRuns([
        agentRunOf("1", {
          application: customer,
          phase: "Succeeded",
          startedAt: "2026-11-10T10:06:00Z",
          completedAt: "2026-11-10T10:09:00Z",
        }),
        agentRunOf("1", {
          name: "run-1-stage-1-app-2",
          application: inventory,
          phase: "Failed",
          startedAt: "2026-11-10T10:06:00Z",
          completedAt: "2026-11-10T10:15:00Z",
        }),
      ]);
      useNamedViews();
      renderStage("1", "?application=1");
      const commits = await screen.findByRole("grid", { name: "Commits" });
      expect(commits).toHaveTextContent("Customer change");
      expect(commits).not.toHaveTextContent("Inventory change");
      expect(
        screen.getByRole("heading", { name: "Commits (1)" })
      ).toBeVisible();
      await waitFor(() => expect(fact("Duration")).toHaveTextContent("3m"));

      await pickApplication("Inventory Service");
      await waitFor(() =>
        expect(screen.getByRole("grid", { name: "Commits" })).toHaveTextContent(
          "Inventory change"
        )
      );
      expect(fact("Duration")).toHaveTextContent("9m");
    });

    it.each(["Failed", "AwaitingApproval"] as const)(
      "keeps Skills and Commits loading, and shows no alert, until the application is chosen (%s)",
      async (status) => {
        useRun(severalRun(status));
        stubAgenticPending(server, "stageAgentRuns");
        renderStage("1");
        const head = await header();
        // A disabled toggle holds the Select's place, never the links.
        const toggle = await within(head).findByRole("button", {
          name: /^Application:/,
        });
        expect(toggle).toBeDisabled();
        expect(
          within(head).queryByRole("link", { name: "Customer Management" })
        ).toBeNull();
        const skills = screen.getByRole("region", { name: "Skills" });
        expect(skills).not.toHaveTextContent("Every stage");
        expect(within(skills).getByText("Loading skills")).toBeInTheDocument();
        const commits = screen.getByRole("region", { name: "Commits" });
        expect(within(commits).getByText("Loading")).toBeInTheDocument();
        expect(commits).not.toHaveTextContent("This stage made no commits.");
        // Nothing says which application needs a person yet: no alert.
        expect(screen.queryByRole("heading", { name: /alert:/ })).toBeNull();
        expect(
          screen.queryByRole("button", { name: "Approve and continue" })
        ).toBeNull();
      }
    );

    it.each([
      ["Failed", "Danger alert: Prepare proposal failed"],
      ["AwaitingApproval", "Warning alert: Prepare proposal needs approval"],
    ] as const)(
      "says what happened to the stage (%s), with no actions, when the agent runs cannot be read",
      async (status, title) => {
        useRun(severalRun(status));
        useAgentRuns("error");
        renderStage("1");
        expect(
          await screen.findByRole("heading", { name: title })
        ).toBeVisible();
        for (const name of [
          "Run migration plan",
          "Approve and continue",
          /^Show /,
        ]) {
          expect(screen.queryByRole("button", { name })).toBeNull();
        }
        expect(screen.queryByRole("link", { name: "View logs" })).toBeNull();
      }
    );

    it.each([
      ["transcript", "Working on"],
      ["logs", "log of"],
      ["yaml", "name:"],
    ] as const)(
      "shows the selected application's agent run on the %s tab",
      async (tabKey, prefix) => {
        Element.prototype.scrollIntoView = jest.fn();
        useRun(severalRun("Failed"));
        useSeveralAgentRuns("Succeeded", "Failed");
        renderStage("1", `?tab=${tabKey}&application=1`);
        const panel = await screen.findByRole("tabpanel");
        await waitFor(() =>
          expect(panel).toHaveTextContent(`${prefix} run-1-stage-1`)
        );
        expect(panel).not.toHaveTextContent("run-1-stage-1-app-2");

        await pickApplication("Inventory Service");
        await waitFor(() =>
          expect(screen.getByRole("tabpanel")).toHaveTextContent(
            `${prefix} run-1-stage-1-app-2`
          )
        );
        expect(searchParam("tab")).toBe(tabKey);
      }
    );

    it("starts the transcript afresh for another application's agent run", async () => {
      // Entry ids are per transcript: the same id in another agent run is
      // another entry, so it must not open because the reader opened its
      // namesake.
      useRun(severalRun("Failed"));
      useSeveralAgentRuns("Succeeded", "Failed");
      stubAgentic(server, {
        agentRunTranscripts: ({ name }) => ({
          status: "complete",
          lines: [
            recorded({
              sessionUpdate: "tool_call",
              title: `Build ${name}`,
              status: "completed",
              content: [
                { type: "content", content: { type: "text", text: "ok" } },
              ],
            }),
          ],
        }),
      });
      // Inventory Service first, so its transcript is cached and shows at
      // once when the reader comes back to it (no loading in between).
      renderStage("1", "?tab=transcript&application=2");
      await screen.findByRole("button", {
        name: /Build run-1-stage-1-app-2\s*Completed/,
      });
      await pickApplication("Customer Management");
      const first = await screen.findByRole("button", {
        name: /Build run-1-stage-1\s*Completed/,
      });
      await userEvent.click(first);
      expect(first).toHaveAttribute("aria-expanded", "true");

      await pickApplication("Inventory Service");
      expect(
        await screen.findByRole("button", {
          name: /Build run-1-stage-1-app-2\s*Completed/,
        })
      ).toHaveAttribute("aria-expanded", "false");
    });

    it("keeps the application when the tab changes", async () => {
      useRun(severalRun("Failed"));
      useSeveralAgentRuns("Succeeded", "Failed");
      renderStage("1", "?application=1");
      await screen.findByRole("button", {
        name: "Application: Customer Management",
      });
      await userEvent.click(screen.getByRole("tab", { name: "YAML" }));
      expect(searchParam("tab")).toBe("yaml");
      expect(searchParam("application")).toBe("1");
      await userEvent.click(screen.getByRole("tab", { name: "Details" }));
      expect(searchParam("application")).toBe("1");
    });

    it("shows this stage's skills and the selected application's Every stage group only", async () => {
      useRun(severalRun("Failed"));
      useSeveralAgentRuns("Succeeded", "Failed");
      renderStage("1", "?application=2");
      const section = await screen.findByRole("region", { name: "Skills" });
      expect(section).toHaveTextContent(
        "Worked out when the run started. If the agent's skills changed before this stage started, the agent got the new ones."
      );
      const table = within(section).getByRole("grid", { name: "Skills" });
      const groups = () =>
        within(table)
          .getAllByRole("heading", { level: 3 })
          .map((heading) => heading.textContent);
      expect(groups()).toEqual([
        "Stage 1: Prepare proposal",
        "Every stage: Inventory Service",
      ]);
      expect(table).toHaveTextContent("Inventory Service conventions");
      expect(table).not.toHaveTextContent("Customer Management conventions");
      expect(table).not.toHaveTextContent("Jakarta EE namespace migration");

      await pickApplication("Customer Management");
      await waitFor(() =>
        expect(groups()).toEqual([
          "Stage 1: Prepare proposal",
          "Every stage: Customer Management",
        ])
      );
    });

    it("says a pending stage's skills are worked out, and keeps the Select", async () => {
      useRun(severalRun("AwaitingApproval"));
      useSeveralAgentRuns("AwaitingApproval", "Succeeded");
      renderStage("2");
      const head = await header();
      // No agent runs for a pending stage: the run's first application.
      expect(
        await within(head).findByRole("button", {
          name: "Application: Customer Management",
        })
      ).toBeVisible();
      await waitFor(() => expect(searchParam("application")).toBe("1"));
      const section = screen.getByRole("region", { name: "Skills" });
      expect(section).toHaveTextContent(
        "Worked out when the run started. If the agent's skills change before this stage starts, it gets the new ones."
      );
      expect(
        within(section).getByRole("heading", {
          level: 3,
          name: "Stage 2: Migrate",
        })
      ).toBeVisible();
      await userEvent.click(within(head).getByRole("button"));
      expect(
        (await screen.findAllByRole("option")).map(
          (option) => option.textContent
        )
      ).toEqual(["Customer ManagementPending", "Inventory ServicePending"]);
    });

    it("says the skills of a stage the ended run never reached were not read", async () => {
      useRun(severalRun("Failed"));
      useSeveralAgentRuns("Succeeded", "Failed");
      renderStage("2");
      const section = await screen.findByRole("region", { name: "Skills" });
      await waitFor(() =>
        expect(section).toHaveTextContent(
          "Worked out when the run started. This stage did not run, so its agent did not read them."
        )
      );
      expect(section).not.toHaveTextContent("it gets the new ones");
    });
  });
});
