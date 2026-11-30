import { AxiosError, AxiosHeaders } from "axios";
import { rest } from "msw";

import { withCapabilities } from "@app/test-config/capabilities";
import { renderHook, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  MUTATION_EFFECTS,
  normalizeResolvePlanSkillsRequest,
  planSkillsState,
  useFetchSkillPlans,
} from ".";

const axiosError = (status: number) =>
  new AxiosError("failed", String(status), undefined, undefined, {
    status,
    statusText: "",
    data: {},
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

describe("plan skill resolution key", () => {
  it("gives equivalent drafts one key, keeps every stage in order and ignores fields that do not resolve skills", () => {
    const draft = {
      name: "Draft",
      description: "",
      stages: [
        {
          name: "Migrate",
          agent: { id: "2" },
          instructions: "",
          requiresApproval: false,
        },
        {
          name: "Plan",
          agent: { id: "1" },
          instructions: "Read the code",
          requiresApproval: true,
        },
        {
          name: "Again",
          agent: { id: "2" },
          instructions: "",
          requiresApproval: false,
        },
      ],
      targetProfiles: [{ id: 32 }, { id: 31 }],
      excludedSkills: [{ id: "9" }, { id: "13" }, { id: "9" }],
    };
    const normalized = {
      stages: [
        { agent: { id: "2" }, name: "Migrate" },
        { agent: { id: "1" }, name: "Plan" },
        { agent: { id: "2" }, name: "Again" },
      ],
      targetProfiles: [{ id: 31 }, { id: 32 }],
      excludedSkills: [{ id: "13" }, { id: "9" }],
    };
    expect(normalizeResolvePlanSkillsRequest(draft)).toEqual(normalized);
    expect(
      normalizeResolvePlanSkillsRequest({
        stages: [
          { agent: { id: "2" }, name: "Migrate" },
          { agent: { id: "1" }, name: "Plan" },
          { agent: { id: "2" }, name: "Again" },
        ],
        targetProfiles: [{ id: 32 }, { id: 31 }, { id: 31 }],
        excludedSkills: [{ id: "9" }, { id: "13" }],
      })
    ).toEqual(normalized);
    // The response is keyed by stage: reordered or fewer stages, a renamed
    // stage or other applications are another key.
    expect(
      normalizeResolvePlanSkillsRequest({
        ...draft,
        stages: [draft.stages[1], draft.stages[0], draft.stages[2]],
      })
    ).not.toEqual(normalized);
    expect(
      normalizeResolvePlanSkillsRequest({
        ...draft,
        stages: draft.stages.slice(0, 2),
      })
    ).not.toEqual(normalized);
    expect(
      normalizeResolvePlanSkillsRequest({
        ...draft,
        stages: [
          { ...draft.stages[0], name: "Renamed" },
          ...draft.stages.slice(1),
        ],
      })
    ).not.toEqual(normalized);
    expect(
      normalizeResolvePlanSkillsRequest({
        stages: [],
        applications: [{ id: 3 }, { id: 1 }, { id: 3 }],
      })
    ).toEqual({
      stages: [],
      excludedSkills: [],
      applications: [{ id: 3 }, { id: 1 }],
    });
    // A target profile pick is part of the key: absent, none and a profile
    // are three answers.
    expect(
      normalizeResolvePlanSkillsRequest({
        stages: [],
        applications: [
          { id: 3, targetProfile: { id: 11 } },
          { id: 1, targetProfile: null },
          { id: 2 },
          { id: 3, targetProfile: { id: 12 } },
        ],
      })
    ).toEqual({
      stages: [],
      excludedSkills: [],
      applications: [
        { id: 3, targetProfile: { id: 11 } },
        { id: 1, targetProfile: null },
        { id: 2 },
      ],
    });
    expect(
      normalizeResolvePlanSkillsRequest({ stages: [], applications: [] })
    ).toEqual({ stages: [], excludedSkills: [] });
    expect(normalizeResolvePlanSkillsRequest({ stages: [] })).toEqual({
      stages: [],
      excludedSkills: [],
    });
    // No target profiles, absent or empty, is one key.
    expect(
      normalizeResolvePlanSkillsRequest({ stages: [], targetProfiles: [] })
    ).toEqual({ stages: [], excludedSkills: [] });
  });

  it("refreshes resolved plan skills after agent, skill, collection and plan writes", () => {
    (["agent", "skill", "skillCollection", "plan"] as const).forEach((kind) =>
      expect(MUTATION_EFFECTS[kind]).toContain("planSkills")
    );
  });

  it("refreshes a skill's plans after every write that refreshes plan skills", () => {
    Object.values(MUTATION_EFFECTS).forEach((groups) =>
      expect((groups as readonly string[]).includes("skillPlans")).toBe(
        (groups as readonly string[]).includes("planSkills")
      )
    );
  });
});

describe("plan skill resolution state", () => {
  const settled = (fetchError: unknown) =>
    planSkillsState({
      isFetching: false,
      fetchError,
      refetch: () => Promise.resolve({ isError: true }),
    });

  it("reads a missing resolve endpoint as unavailable, other failures as errors", () => {
    expect(settled(axiosError(404))).toBe("unavailable");
    expect(settled(axiosError(501))).toBe("unavailable");
    expect(settled(axiosError(500))).toBe("error");
    expect(settled(axiosError(503))).toBe("error");
    expect(settled(axiosError(400))).toBe("error");
    expect(settled(new Error("Network Error"))).toBe("error");
  });

  it("is ready once the stages resolve, loading until then", () => {
    const query = {
      isFetching: false,
      fetchError: null,
      refetch: () => Promise.resolve({ isError: false }),
    };
    expect(
      planSkillsState({
        ...query,
        skillsByStage: { stages: [], everyStage: [] },
      })
    ).toBe("ready");
    expect(planSkillsState(query)).toBe("loading");
  });

  it("keeps resolved stages ready while they refetch, even without isAnswered", () => {
    // Rows in hand are an answer: a background refetch does not hide them.
    expect(
      planSkillsState({
        isFetching: true,
        fetchError: null,
        refetch: () => Promise.resolve({ isError: false }),
        skillsByStage: { stages: [], everyStage: [] },
      })
    ).toBe("ready");
  });

  it("reads an answer without the per-stage groups as unavailable", () => {
    // The surfaces show skills by stage; an answer without them cannot.
    expect(
      planSkillsState({
        isFetching: false,
        fetchError: null,
        refetch: () => Promise.resolve({ isError: false }),
        isAnswered: true,
      })
    ).toBe("unavailable");
  });
});

describe("useFetchSkillPlans", () => {
  /** Every request to a skill's plans route, answered with no plans. */
  const recordSkillPlanRequests = () => {
    const paths: string[] = [];
    server.use(
      rest.get("*/hub/agentic/skills/:name/workflows", (req, res, ctx) => {
        paths.push(req.url.pathname);
        return res(ctx.json({ plans: [] }));
      })
    );
    return paths;
  };

  it("reads a skill's plans while the capability is on", async () => {
    const paths = recordSkillPlanRequests();
    const { result } = renderHook(() => useFetchSkillPlans("plan"));
    await waitFor(() => expect(result.current.skillPlans).toEqual([]));
    expect(paths).toEqual(["/hub/agentic/skills/plan/workflows"]);
  });

  it("sends no request with skillPlans off, so the plans are unknown", async () => {
    withCapabilities({ skillPlans: false });
    const paths = recordSkillPlanRequests();
    const { result } = renderHook(() => useFetchSkillPlans("plan"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(paths).toEqual([]);
    expect(result.current.skillPlans).toBeUndefined();
    expect(result.current.isLoading).toBe(false);
    expect(result.current.fetchError).toBeNull();
  });
});
