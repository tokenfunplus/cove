import type { ComponentProps } from "react";
import type { ResponseDetails } from "./ResponseDetails";
import { GenerationMetrics } from "./GenerationMetrics";
import { ProviderSnapshotView } from "./ProviderSnapshotView";
import { VerificationLanes } from "@/components/verification/VerificationLanes";
import { VerificationDetailsButton } from "@/components/verification/VerificationDetailsButton";

export function ResponseDetailsContent({
  metrics,
  snapshot,
  verification,
  mode,
  onVerifyAgain,
  copy,
}: Omit<ComponentProps<typeof ResponseDetails>, "trigger" | "createdAt">) {
  return (
    <>
      <GenerationMetrics embedded metrics={metrics} snapshot={snapshot} />
      {snapshot && (
        <ProviderSnapshotView embedded snapshot={snapshot} copy={copy} />
      )}
      {(verification || mode) && (
        <section
          className="grid gap-3 border-t border-border pt-3"
          aria-label="Verification"
        >
          <h3 className="font-semibold">Verification</h3>
          <VerificationLanes
            verification={verification}
            mode={mode}
            providerName={snapshot?.provider_name}
            modelId={snapshot?.model_id}
            onVerifyAgain={onVerifyAgain}
            copy={copy}
          />
          <VerificationDetailsButton
            verification={verification}
            providerName={snapshot?.provider_name}
            modelId={snapshot?.model_id}
            copy={copy}
            onVerifyAgain={onVerifyAgain}
          />
        </section>
      )}
    </>
  );
}
