import { verificationStatusText } from "./status-text";

describe("verificationStatusText", () => {
  const sentences = { unreachable: "Check the endpoint." };

  it("puts the server's reason before the status sentence", () => {
    expect(
      verificationStatusText(
        { verificationStatus: "unreachable", statusReason: "No response." },
        sentences
      )
    ).toBe("No response. Check the endpoint.");
  });

  // The Hub passes on Kubernetes condition messages, which often have none.
  it("ends a reason without a final period before the sentence", () => {
    expect(
      verificationStatusText(
        {
          verificationStatus: "unreachable",
          statusReason: 'Secret "anthropic-credentials" not found',
        },
        sentences
      )
    ).toBe('Secret "anthropic-credentials" not found. Check the endpoint.');
    expect(
      verificationStatusText(
        { verificationStatus: "pending", statusReason: "In progress" },
        sentences
      )
    ).toBe("In progress");
  });

  it("reads only the sentence without a reason, and only the reason without a sentence", () => {
    expect(
      verificationStatusText({ verificationStatus: "unreachable" }, sentences)
    ).toBe("Check the endpoint.");
    expect(
      verificationStatusText(
        { verificationStatus: "pending", statusReason: "In progress." },
        sentences
      )
    ).toBe("In progress.");
  });

  it("is empty for a verified entity with no reason", () => {
    expect(
      verificationStatusText({ verificationStatus: "verified" }, sentences)
    ).toBe("");
  });
});
