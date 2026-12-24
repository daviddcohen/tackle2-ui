import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HttpResponse, http } from "msw/http";
import { MemoryRouter, Route, Routes } from "react-router";

import { Paths } from "@app/Paths";
import { Review } from "@app/api/models";
import { NotificationsContext } from "@app/components/NotificationsContext";
import {
  act,
  createMockNotifications,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import ReviewPage from "./review-page";

jest.mock("react-router", () => jest.requireActual("react-router"));

const storedReview: Review = {
  id: 9,
  proposedAction: "rehost",
  effortEstimate: "small",
  businessCriticality: 3,
  workPriority: 4,
  comments: "Stored comment",
  application: { id: 1, name: "Inventory app" },
};

const applicationWithReview = {
  id: 1,
  name: "Inventory app",
  review: { id: 9, name: "" },
};

const createQueryClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });

const renderPage = (
  queryClient: QueryClient,
  notifications = createMockNotifications()
) =>
  render(
    <QueryClientProvider client={queryClient}>
      <NotificationsContext.Provider value={notifications}>
        <MemoryRouter initialEntries={["/applications/1/review"]}>
          <Routes>
            <Route path={Paths.applicationsReview} element={<ReviewPage />} />
          </Routes>
        </MemoryRouter>
      </NotificationsContext.Provider>
    </QueryClientProvider>
  );

const comments = () => screen.findByRole("textbox", { name: "terms.comments" });

describe("Review page", () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = createQueryClient();
    server.use(
      http.get("/hub/applications/1", () =>
        HttpResponse.json(applicationWithReview)
      ),
      http.get("/hub/reviews/9", () => HttpResponse.json(storedReview))
    );
  });

  afterEach(() => queryClient.clear());

  it("keeps the typed text while the review is read again", async () => {
    renderPage(queryClient);
    fireEvent.change(await comments(), { target: { value: "My new text" } });

    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    server.use(
      http.get("/hub/reviews/9", async () => {
        await answered;
        return HttpResponse.json({ ...storedReview, workPriority: 5 });
      })
    );
    act(() => {
      queryClient.invalidateQueries({ queryKey: ["review"] });
    });
    await waitFor(() => expect(queryClient.isFetching()).toBe(1));
    expect(await comments()).toHaveValue("My new text");

    answer();
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(await comments()).toHaveValue("My new text");
  });

  it("keeps the typed text when reading the review again fails", async () => {
    renderPage(queryClient);
    fireEvent.change(await comments(), { target: { value: "My new text" } });

    server.use(
      http.get("/hub/reviews/9", () => new HttpResponse(null, { status: 503 }))
    );
    await act(() => queryClient.invalidateQueries({ queryKey: ["review"] }));

    expect(queryClient.getQueryState(["review", 9])?.status).toBe("error");
    expect(await comments()).toHaveValue("My new text");
  });

  it("reports a failed save and keeps the typed text", async () => {
    server.use(
      http.put("/hub/reviews/9", () =>
        HttpResponse.json({ error: "Not allowed" }, { status: 403 })
      )
    );
    const notifications = createMockNotifications();
    renderPage(queryClient, notifications);
    fireEvent.change(await comments(), { target: { value: "My new text" } });

    const submit = screen.getByRole("button", { name: "submit" });
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);

    await waitFor(() =>
      expect(notifications.pushNotification).toHaveBeenCalledWith({
        title: "Not allowed",
        variant: "danger",
      })
    );
    expect(await comments()).toHaveValue("My new text");
  });

  it("starts from the review as it is now, not from a cached copy", async () => {
    queryClient.setQueryData(["review", 9], {
      ...storedReview,
      comments: "Older comment",
    });
    renderPage(queryClient);

    expect(await comments()).toHaveValue("Stored comment");
  });

  it("shows the stored review once a failed first read succeeds", async () => {
    server.use(
      http.get("/hub/reviews/9", () => new HttpResponse(null, { status: 503 }))
    );
    renderPage(queryClient);
    await screen.findByText("message.couldNotFetchTitle");

    server.use(
      http.get("/hub/reviews/9", () => HttpResponse.json(storedReview))
    );
    act(() => {
      queryClient.invalidateQueries({ queryKey: ["review"] });
    });
    expect(await comments()).toHaveValue("Stored comment");
  });

  it("says so when the application cannot be read", async () => {
    server.use(
      http.get(
        "/hub/applications/1",
        () => new HttpResponse(null, { status: 404 })
      )
    );
    renderPage(queryClient);

    expect(
      await screen.findByText("message.couldNotFetchTitle")
    ).toBeInTheDocument();
  });

  it("shows an empty form for an application without a review", async () => {
    server.use(
      http.get("/hub/applications/1", () =>
        HttpResponse.json({ id: 1, name: "Inventory app" })
      )
    );
    renderPage(queryClient);

    expect(await comments()).toHaveValue("");
  });
});
