import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";

import { Archetype } from "@app/api/models";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  act,
  createMockNotifications,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { useTargetProfileMutation } from "../../hooks/useArchetypeMutations";
import { ArchetypeForm } from "../archetype-form";

const java = { id: 5, name: "Java" };
const quarkus = { id: 11, name: "Quarkus 3.x", generators: [] };
const payara = { id: 12, name: "Payara 6", generators: [] };

let lastArchetypeId = 100;

describe("ArchetypeForm", () => {
  /** The archetype as the page read it, before the form was opened. */
  let archetype: Archetype;
  let inHub: Archetype;
  const archetypeUrl = () => `/hub/archetypes/${archetype.id}`;
  const saved = jest.fn();

  beforeEach(() => {
    saved.mockReset();
    // One for each test: the writes of one archetype wait for each other.
    archetype = {
      id: ++lastArchetypeId,
      name: "Java EE Application",
      description: "",
      comments: "",
      tags: [java],
      criteria: [java],
      profiles: [quarkus],
    };
    inHub = archetype;
    server.use(
      http.get("/hub/archetypes", () => HttpResponse.json([archetype])),
      http.get("/hub/tagcategories", () =>
        HttpResponse.json([{ id: 1, name: "Language", tags: [java] }])
      ),
      http.get("/hub/tags", () => HttpResponse.json([java])),
      http.get("/hub/stakeholders", () => HttpResponse.json([])),
      http.get("/hub/stakeholdergroups", () => HttpResponse.json([])),
      http.get(archetypeUrl(), () => HttpResponse.json(inHub)),
      http.put(archetypeUrl(), async ({ request }) => {
        inHub = (await request.json()) as Archetype;
        saved(inHub);
        return new HttpResponse(null, { status: 204 });
      })
    );
  });

  const openForm = async () => {
    const onClose = jest.fn();
    const notifications = createMockNotifications();
    render(
      <NotificationsContext.Provider value={notifications}>
        <ArchetypeForm archetype={archetype} onClose={onClose} />
      </NotificationsContext.Provider>
    );
    await screen.findByLabelText(/^Description/);
    return { onClose, notifications };
  };

  const saveDescription = async (description: string) => {
    await userEvent.type(screen.getByLabelText(/^Description/), description);
    const save = screen.getByRole("button", { name: "submit" });
    await waitFor(() => expect(save).toBeEnabled());
    // A pointer click blurs the field first, and the validation on blur briefly
    // disables Save.
    fireEvent.click(save);
  };

  it("keeps a target profile someone else added while the form was open", async () => {
    const { onClose } = await openForm();
    inHub = { ...archetype, profiles: [quarkus, payara] };

    await saveDescription("Edited");

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(saved).toHaveBeenCalledTimes(1);
    expect(saved.mock.calls[0][0]).toMatchObject({
      id: archetype.id,
      description: "Edited",
      profiles: [quarkus, payara],
    });
  });

  it("sends nothing and stays open when the archetype cannot be read", async () => {
    const { onClose, notifications } = await openForm();
    server.use(
      http.get(archetypeUrl(), () => new HttpResponse(null, { status: 500 }))
    );

    await saveDescription("Edited");

    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith(
        expect.objectContaining({ variant: "danger" })
      )
    );
    expect(saved).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/^Description/)).toHaveValue("Edited");
  });

  it("waits for a target profile write still going, and keeps what it saved", async () => {
    let answer = () => {};
    const isAnswered = new Promise<void>((resolve) => (answer = resolve));
    const renamed = jest.fn();
    server.use(
      http.put(
        archetypeUrl(),
        async ({ request }) => {
          const body = (await request.json()) as Archetype;
          renamed();
          await isAnswered;
          inHub = body;
          return new HttpResponse(null, { status: 204 });
        },
        { once: true }
      )
    );
    const { onClose } = await openForm();
    const { result } = renderHook(() => useTargetProfileMutation());
    act(() =>
      result.current.updateTargetProfile(
        archetype,
        quarkus,
        { name: "Quarkus 3.15" },
        { onSuccess: jest.fn(), onGone: jest.fn() }
      )
    );
    await waitFor(() => expect(renamed).toHaveBeenCalled());

    await saveDescription("Edited");
    // Time for a save that does not wait.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(saved).not.toHaveBeenCalled();
    answer();

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(saved.mock.calls[0][0].profiles).toEqual([
      { ...quarkus, name: "Quarkus 3.15" },
    ]);
  });
});
