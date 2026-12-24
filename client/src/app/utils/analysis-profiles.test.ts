import {
  AnalysisProfileBuildInput,
  buildAnalysisProfile,
} from "./analysis-profiles";

const input: AnalysisProfileBuildInput = {
  mode: { mode: "source-code-deps", artifact: null, isValid: true },
  targets: { selectedTargets: [], targetStatus: {}, isValid: true },
  scope: {
    withKnownLibs: "app",
    includedPackages: [],
    hasExcludedPackages: false,
    excludedPackages: [],
    isValid: true,
  },
  customRules: {
    rulesKind: "manual",
    customRulesFiles: [],
    customLabels: [],
    isValid: true,
  },
  name: "  Java EE to Quarkus  ",
  additionalTargetLabels: [],
  additionalSourceLabels: [],
  excludedLabels: [],
};

describe("buildAnalysisProfile", () => {
  it("saves the name without the spaces around it", () => {
    expect(buildAnalysisProfile(input, [], []).name).toBe("Java EE to Quarkus");
  });
});
