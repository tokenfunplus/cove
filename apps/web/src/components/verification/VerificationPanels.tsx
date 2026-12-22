import { lazyPanel } from "@/components/ui/lazy-panel";

export const VerificationDialog = lazyPanel(
  "verification details",
  async () => (await import("./VerificationDialog")).VerificationDialog,
  props => props.onClose(),
);

export const SignatureVerificationDialog = lazyPanel(
  "signature details",
  async () => (await import("./SignatureVerificationDialog")).SignatureVerificationDialog,
  props => props.onClose(),
);
