import { lazyPanel } from "@/components/ui/lazy-panel";

export const EditPromptDialog = lazyPanel(
  "prompt editor",
  async () => (await import("./EditPromptForm")).EditPromptForm,
  props => props.onClose(),
);
