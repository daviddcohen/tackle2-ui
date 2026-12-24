import { QueryClient } from "@tanstack/react-query";
import { HttpResponse, http } from "msw/http";

import { Archetype } from "@app/api/models";
import { agenticKeys } from "@app/queries/agentic";
import {
  ARCHETYPE_QUERY_KEY,
  useFetchArchetypeById,
  useFetchArchetypes,
} from "@app/queries/archetypes";
import {
  act,
  createMockNotifications,
  renderHook,
  waitFor,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import {
  useArchetypeMutations,
  useTargetProfileMutation,
} from "./useArchetypeMutations";

jest.mock("react-i18next", () =>
  jest.requireActual("@app/test-config/english-i18n")
);

const quarkus = { id: 11, name: "Quarkus", generators: [] };
const tomcat = { id: 12, name: "Tomcat", generators: [] };
const payara = { id: 13, name: "Payara", generators: [] };

/** The archetype in the Hub. */
let inHub: Archetype;
/** The profiles of each PUT, by name. */
let sent: string[][];
/** What the Hub waits for before it keeps a save. */
let held: Promise<void>;
/** The page as it first read the archetype. */
let archetype: Archetype;
let lastArchetypeId = 0;
const url = () => `/hub/archetypes/${archetype.id}`;

const receive = async (request: Request) => {
  const body = (await request.json()) as Archetype;
  sent.push((body.profiles ?? []).map(({ name }) => name));
  return body;
};

beforeEach(() => {
  // One for each test: the writes of one archetype wait for each other.
  archetype = {
    id: ++lastArchetypeId,
    name: "Java EE Application",
    description: "",
    comments: "",
    tags: [],
    criteria: [],
    profiles: [quarkus, tomcat],
  };
  inHub = archetype;
  sent = [];
  held = Promise.resolve();
  server.use(
    http.get(url(), () => HttpResponse.json(inHub)),
    http.put(url(), async ({ request }) => {
      const body = await receive(request);
      await held;
      inHub = {
        ...body,
        // The Hub gives a new profile its id.
        profiles: body.profiles?.map((p) => (p.id === 0 ? payara : p)),
      };
      return new HttpResponse(null, { status: 204 });
    })
  );
});

/** The Hub refuses the next save. */
const refuseNextSave = () =>
  server.use(
    http.put(
      url(),
      async ({ request }) => {
        await receive(request);
        return HttpResponse.json({ error: "Refused" }, { status: 500 });
      },
      { once: true }
    )
  );

const openPage = async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const notifications = createMockNotifications();
  const { result } = renderHook(
    () => ({
      ...useArchetypeMutations(),
      ...useTargetProfileMutation(),
      shown: useFetchArchetypeById(archetype.id, false).archetype?.profiles,
    }),
    { queryClient, notifications }
  );
  await waitFor(() => expect(result.current.shown).toBeDefined());
  const onSuccess = jest.fn();
  return {
    result,
    queryClient,
    onSuccess,
    toasts: () =>
      notifications.pushNotification.mock.calls.map(([{ title }]) => title),
    remove: (profile: typeof quarkus) =>
      result.current.deleteTargetProfile(archetype, profile),
    rename: (profile: typeof quarkus, name: string) =>
      result.current.updateTargetProfile(
        archetype,
        profile,
        { name },
        { onSuccess, onGone: jest.fn() }
      ),
    create: () =>
      result.current.createTargetProfile(
        archetype,
        { name: "Payara", generators: [] },
        onSuccess
      ),
  };
};

// The Hub deletes a target profile that is missing from an archetype's PUT.
describe("Writes of an archetype's target profiles", () => {
  it("a write starts from the one before, when sent before it ends", async () => {
    let release = () => {};
    held = new Promise((resolve) => (release = resolve));
    const { result, queryClient, remove, rename, create, onSuccess } =
      await openPage();
    act(() => remove(quarkus));
    await waitFor(() => expect(sent).toHaveLength(1));
    act(() => {
      create();
      rename(tomcat, "Tomcat 11");
    });
    // A write that does not wait has read the archetype before this read ends.
    await act(() => queryClient.refetchQueries([ARCHETYPE_QUERY_KEY]));
    release();
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(sent).toEqual([
      ["Tomcat"],
      ["Tomcat", "Payara"],
      ["Tomcat 11", "Payara"],
    ]);
    await waitFor(() =>
      expect(result.current.shown).toEqual([
        { ...tomcat, name: "Tomcat 11" },
        payara,
      ])
    );
  });

  it("a failed delete keeps the profile", async () => {
    refuseNextSave();
    const { result, remove, toasts } = await openPage();
    act(() => {
      remove(quarkus);
      remove(tomcat);
    });
    await waitFor(() =>
      expect(toasts()).toEqual(["Refused", "Target profile Tomcat deleted"])
    );
    expect(sent).toEqual([["Tomcat"], ["Quarkus"]]);
    await waitFor(() => expect(result.current.shown).toEqual([quarkus]));
  });

  it("a write keeps what somebody else changed since", async () => {
    const { remove } = await openPage();
    const theirs = {
      ...archetype,
      description: "Theirs",
      tags: [{ id: 5, name: "Java" }],
    };
    inHub = { ...theirs, profiles: [quarkus, tomcat, payara] };
    act(() => remove(quarkus));
    await waitFor(() =>
      expect(inHub).toEqual({ ...theirs, profiles: [tomcat, payara] })
    );
  });

  it("a write sends nothing when the archetype cannot be read", async () => {
    const { result, remove, rename, onSuccess, toasts } = await openPage();
    server.use(
      http.get(url(), () =>
        HttpResponse.json({ error: "Down" }, { status: 502 })
      )
    );
    act(() => {
      remove(quarkus);
      rename(tomcat, "Tomcat 11");
    });
    await waitFor(() => expect(toasts()).toEqual(["Down", "Down"]));
    expect(sent).toEqual([]);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(result.current.shown).toEqual([quarkus, tomcat]);
  });

  it("a create ends once the page has the new profile", async () => {
    const { queryClient, create, onSuccess } = await openPage();
    let shown: Archetype | undefined;
    onSuccess.mockImplementation(() => {
      shown = queryClient.getQueryData([
        ARCHETYPE_QUERY_KEY,
        String(archetype.id),
      ]);
    });
    act(() => create());
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(shown?.profiles).toContainEqual(payara);
  });

  it("a delete is not undone by a read sent before it", async () => {
    held = new Promise(() => {}); // The delete is still running.
    const { result, queryClient, remove } = await openPage();
    let answer = () => {};
    const isAnswered = new Promise<void>((resolve) => (answer = resolve));
    const read = jest.fn();
    server.use(
      http.get(
        url(),
        async () => {
          read();
          await isAnswered;
          return HttpResponse.json(archetype);
        },
        { once: true }
      )
    );
    act(() => void queryClient.refetchQueries());
    await waitFor(() => expect(read).toHaveBeenCalled());
    act(() => remove(quarkus));
    await waitFor(() => expect(result.current.shown).toEqual([tomcat]));
    answer();
    // Time for the late answer to land.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(result.current.shown).toEqual([tomcat]);
  });

  it.each(["create", "rename", "delete"] as const)(
    "a %s refreshes the plans and skills, which name target profiles",
    async (write) => {
      const { queryClient, create, rename, remove } = await openPage();
      const keys = [agenticKeys.list("plans"), agenticKeys.list("skills")];
      keys.forEach((key) => queryClient.setQueryData(key, []));
      const writes = {
        create: () => create(),
        rename: () => rename(tomcat, "Tomcat 11"),
        delete: () => remove(tomcat),
      };
      act(writes[write]);
      await waitFor(() =>
        keys.forEach((key) =>
          expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true)
        )
      );
    }
  );
});

describe("Discard assessments", () => {
  it("shows what is left when the Hub refuses one", async () => {
    let assessments = [
      { id: 4, name: "Legacy Pathfinder" },
      { id: 6, name: "Cloud readiness" },
    ];
    let answer = () => {};
    const isAnswered = new Promise<void>((resolve) => (answer = resolve));
    server.use(
      http.get("/hub/archetypes", () =>
        HttpResponse.json([{ ...archetype, assessments }])
      ),
      http.delete("/hub/assessments/4", async () => {
        await isAnswered;
        assessments = assessments.filter(({ id }) => id !== 4);
        return new HttpResponse(null, { status: 204 });
      }),
      http.delete("/hub/assessments/6", () =>
        HttpResponse.json({ error: "It is in use." }, { status: 409 })
      )
    );
    const notifications = createMockNotifications();
    const { result } = renderHook(
      () => ({
        ...useArchetypeMutations(),
        listed: useFetchArchetypes(false).archetypes,
      }),
      { notifications }
    );
    await waitFor(() => expect(result.current.listed).toHaveLength(1));
    act(() => result.current.discardAssessment(result.current.listed[0]));
    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "It is in use.",
        variant: "danger",
      })
    );
    // The Hub answers the other one after the error is said.
    answer();
    await waitFor(() =>
      expect(result.current.listed[0].assessments).toEqual([
        { id: 6, name: "Cloud readiness" },
      ])
    );
  });
});
