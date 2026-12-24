import { VerificationStatus } from "@app/agentic";

/** Anything the Hub verifies: a Model or a model provider. */
interface Verified {
  verificationStatus: VerificationStatus;
  statusReason?: string;
}

/**
 * The Hub's reason, then the sentence given for the status. The reason is a
 * Kubernetes condition message, which often has no final period. The reason
 * of Not verified is left out: it says the same in the controller's terms.
 */
export const verificationStatusText = (
  { verificationStatus, statusReason }: Verified,
  sentences: Partial<Record<VerificationStatus, string>>
) => {
  const reason =
    verificationStatus === "notVerified" ? undefined : statusReason?.trim();
  const sentence = sentences[verificationStatus];
  if (!reason) return sentence ?? "";
  if (!sentence) return reason;
  return `${/[.!?:]$/.test(reason) ? reason : `${reason}.`} ${sentence}`;
};
