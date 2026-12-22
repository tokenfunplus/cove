import type { AppReference } from "@cove/api-contract";

export type AppDraftTarget = (
  body: string,
  isCurrent: () => boolean,
  reference?: AppReference,
) => Promise<void>;
export interface AppDraftBridge {
  bindStandalone: () => AppDraftTarget;
}
