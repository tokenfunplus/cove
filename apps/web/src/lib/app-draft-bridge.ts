export type AppDraftTarget = (
  body: string,
  isCurrent: () => boolean,
) => Promise<void>;
export interface AppDraftBridge {
  bindStandalone: () => AppDraftTarget;
}
