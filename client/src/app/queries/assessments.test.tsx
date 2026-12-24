import { QueryClient } from "@tanstack/react-query";
import { HttpResponse, http } from "msw/http";

import { Assessment } from "@app/api/models";
import { act, renderHook, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { ARCHETYPES_QUERY_KEY, ARCHETYPE_QUERY_KEY } from "./archetypes";
import {
  useDeleteAssessmentMutation,
  useFetchAssessmentsByItemId,
} from "./assessments";

const assessment = {
  id: 3,
  name: "Cloud readiness",
  sections: [],
} as unknown as Assessment;

describe("useDeleteAssessmentMutation", () => {
  /**
   * The assessments of application 2, as a page shows them, and the delete.
   * The Hub deletes the assessment and answers `status` once `answer` is
   * called; its reads after that wait for `answerReads`.
   */
  const setUp = async (status = 204) => {
    let answer = () => {};
    const isAnswered = new Promise<void>((resolve) => (answer = resolve));
    let answerReads = () => {};
    const isRead = new Promise<void>((resolve) => (answerReads = resolve));
    let isDeleted = false;
    server.use(
      http.get("/hub/applications/2/assessments", async () => {
        if (!isDeleted) return HttpResponse.json([assessment]);
        await isRead;
        return HttpResponse.json([]);
      }),
      http.delete("/hub/assessments/3", async () => {
        await isAnswered;
        isDeleted = true;
        return new HttpResponse(null, { status });
      })
    );
    const { result } = renderHook(() => ({
      shown: useFetchAssessmentsByItemId(false, 2).assessments,
      deletion: useDeleteAssessmentMutation(),
    }));
    await waitFor(() => expect(result.current.shown).toHaveLength(1));
    act(() =>
      result.current.deletion.mutate({ assessmentId: 3, applicationId: 2 })
    );
    await waitFor(() => expect(result.current.deletion.isLoading).toBe(true));
    return { result, answer, answerReads };
  };

  it("shows the assessment is gone once the Hub has deleted it", async () => {
    const { result, answer, answerReads } = await setUp();
    answerReads();
    // Time for a read sent before the Hub has deleted it to come back.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    answer();
    await waitFor(() => expect(result.current.shown).toEqual([]));
    await waitFor(() => expect(result.current.deletion.isSuccess).toBe(true));
  });

  it("is not done while the page still shows the assessment", async () => {
    const { result, answer, answerReads } = await setUp();
    answer();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(result.current.shown).toHaveLength(1);
    expect(result.current.deletion.isLoading).toBe(true);
    answerReads();
    await waitFor(() => expect(result.current.deletion.isSuccess).toBe(true));
    expect(result.current.shown).toEqual([]);
  });

  it("shows what the Hub has after an error too", async () => {
    // A gateway that times out answers 504, and the Hub may still have
    // deleted it.
    const { result, answer, answerReads } = await setUp(504);
    answerReads();
    answer();
    await waitFor(() => expect(result.current.deletion.isError).toBe(true));
    expect(result.current.shown).toEqual([]);
  });

  it("refreshes the archetype the assessment was of, and the list", async () => {
    server.use(
      http.delete(
        "/hub/assessments/3",
        () => new HttpResponse(null, { status: 204 })
      )
    );
    const queryClient = new QueryClient();
    const keys = [[ARCHETYPES_QUERY_KEY], [ARCHETYPE_QUERY_KEY, "7"]];
    keys.forEach((queryKey) => queryClient.setQueryData(queryKey, []));
    const { result } = renderHook(() => useDeleteAssessmentMutation(), {
      queryClient,
    });
    act(() => result.current.mutate({ assessmentId: 3, archetypeId: 7 }));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    keys.forEach((queryKey) =>
      expect(queryClient.getQueryState(queryKey)?.isInvalidated).toBe(true)
    );
  });
});
