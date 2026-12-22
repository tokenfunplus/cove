import { lazyPanel } from "@/components/ui/lazy-panel";

export const LocalDocumentsDialog = lazyPanel(
  "document search",
  async () => (await import("./LocalDocumentsDialog")).LocalDocumentsDialog,
  props => props.onClose(),
);
export const LocalFileToolsDialog = lazyPanel(
  "file tools",
  async () => (await import("./LocalFileToolsDialog")).LocalFileToolsDialog,
  props => props.onClose(),
);
export const LocalToolDialog = lazyPanel(
  "local tools",
  async () => (await import("./LocalToolDialog")).LocalToolDialog,
  props => props.onClose(),
);
