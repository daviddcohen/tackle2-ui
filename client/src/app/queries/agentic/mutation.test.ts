import { QueryClient, useQuery } from "@tanstack/react-query";
import { AxiosError } from "axios";

import { act, renderHook, waitFor } from "@app/test-config/test-utils";

import { agenticKeys } from "./keys";
import { useAgenticMutation } from "./mutation";

it("ends a write that failed at once, and still refreshes the list on screen", async () => {
  let release = () => {};
  const readList = jest
    .fn<Promise<string>, []>()
    .mockResolvedValueOnce("read 1")
    .mockReturnValueOnce(
      new Promise((resolve) => (release = () => resolve("read 2")))
    );
  const { result } = renderHook(
    () => ({
      list: useQuery({
        queryKey: agenticKeys.list("plans"),
        queryFn: readList,
      }),
      mutation: useAgenticMutation<void, void>(
        () => Promise.reject(new AxiosError("refused")),
        jest.fn(),
        jest.fn()
      ),
    }),
    { queryClient: new QueryClient() }
  );
  await waitFor(() => expect(result.current.list.data).toBe("read 1"));
  act(() => result.current.mutation.mutate());
  // The next read of the list is slow: the form does not wait for it.
  await waitFor(() => expect(result.current.mutation.isError).toBe(true));
  expect(result.current.list.data).toBe("read 1");

  act(() => release());
  await waitFor(() => expect(result.current.list.data).toBe("read 2"));
});
