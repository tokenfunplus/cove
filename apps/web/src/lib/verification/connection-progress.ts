import { type VerificationEvidence } from "@cove/api-contract";

export type PrivateConnectionProgressPhase =
  "environment" | "encrypted_path" | "response" | "complete" | "failed";

export type ActivePrivateConnectionProgressPhase = Exclude<
  PrivateConnectionProgressPhase,
  "complete" | "failed"
>;

export type PrivateConnectionProgressState = {
  phase: PrivateConnectionProgressPhase;
  failedAt?: ActivePrivateConnectionProgressPhase;
  providerName: string;
  modelIds: string[];
  message?: string;
  verification?: { kind: "model" | "gateway"; evidence: VerificationEvidence };
};

export function activePrivateConnectionPhase(
  phase: PrivateConnectionProgressPhase,
): ActivePrivateConnectionProgressPhase {
  return phase === "environment" ||
    phase === "encrypted_path" ||
    phase === "response"
    ? phase
    : "environment";
}
