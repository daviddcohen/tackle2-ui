import { VerificationStatus } from "@app/agentic";

/** Anything the Hub verifies: a Model or a model provider. */
interface Verified {
  verificationStatus: VerificationStatus;
  statusReason?: string;
}

/**
 * The text of a verification status, in the Models and Model providers
 * tables and in their edit forms: the server's reason, then the sentence
 * given for the status (what it means, or what to check), if any. A Hub
 * reason is a Kubernetes condition message, which often has no final
 * period (`Secret "x" not found`), so it gets one before a sentence.
 */
export const verificationStatusText = (
  { verificationStatus, statusReason }: Verified,
  sentences: Partial<Record<VerificationStatus, string>>
) => {
  const reason = statusReason?.trim();
  const sentence = sentences[verificationStatus];
  if (!reason) return sentence ?? "";
  if (!sentence) return reason;
  return `${/[.!?:]$/.test(reason) ? reason : `${reason}.`} ${sentence}`;
};
