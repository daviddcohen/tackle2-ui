import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw/http";

import { render, screen, waitFor } from "@app/test-config/test-utils";
import { server } from "@mocks/server";

import { OptionsManual } from "./options-advanced";

describe("Save as profile", () => {
  it("rejects the name of another profile, also with spaces around it", async () => {
    server.use(
      http.get("/hub/analysis/profiles", () =>
        HttpResponse.json([{ id: 1, name: "Java EE to Quarkus" }])
      ),
      http.get("/hub/targets", () => HttpResponse.json([]))
    );
    const onStateChanged = jest.fn();
    render(
      <OptionsManual
        selectedTargets={[]}
        customRules={{
          rulesKind: "manual",
          customRulesFiles: [],
          customLabels: [],
          isValid: true,
        }}
        onStateChanged={onStateChanged}
        initialState={{
          additionalTargetLabels: [],
          additionalSourceLabels: [],
          excludedLabels: [],
          autoTaggingEnabled: true,
          advancedAnalysisEnabled: false,
          saveAsProfile: true,
          profileName: "",
          isValid: true,
        }}
      />
    );

    const name = await screen.findByRole("textbox", { name: /terms.name/ });
    await userEvent.type(name, "  Java EE to Quarkus  ");
    expect(
      await screen.findByText("validation.duplicateAnalysisProfileName")
    ).toBeVisible();
    expect(onStateChanged).toHaveBeenLastCalledWith(
      expect.objectContaining({ isValid: false })
    );

    await userEvent.type(name, "2");
    await waitFor(() =>
      expect(onStateChanged).toHaveBeenLastCalledWith(
        expect.objectContaining({ isValid: true })
      )
    );
  });
});
