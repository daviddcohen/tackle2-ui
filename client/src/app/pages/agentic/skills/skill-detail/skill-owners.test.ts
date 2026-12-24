import { TFunction } from "i18next";

import { SkillAttachmentFailure } from "@app/api/rest/agentic";
import { englishT } from "@app/test-config/english-i18n";

import { failureLines } from "./skill-owners";

describe("failureLines", () => {
  it("groups failures by reason: the reason once, then the first five names and how many more", () => {
    const failures = [
      ...["A", "B", "C", "D", "E", "F", "G"].map(
        (name, index): SkillAttachmentFailure => ({
          owner: { type: "application", id: index, name },
          message: "Down",
        })
      ),
      {
        owner: { type: "agent", id: "4", name: "Planner" },
        refusal: "operatorManaged",
        message: "",
      } as const,
    ];

    expect(failureLines(englishT as TFunction, failures)).toEqual([
      "Down: A, B, C, D, E, 2 more",
      "Managed by Konveyor: Planner",
    ]);
  });
});
