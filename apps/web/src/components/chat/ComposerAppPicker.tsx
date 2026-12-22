import { LoadingStatus } from "@/components/ui/loading-status";
import { Button } from "@/components/ui/button";
import {
  useCallback,
  useEffect,
  useState,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react";

import { browserApps } from "@/api/browser-apps";
import { BrowserAppPicker } from "@/components/browserapps/BrowserAppsPage";
import AppPicker from "@/components/miniapps/AppPicker";

interface Props {
  initialInstance?: string;
  introduction?: ReactNode;
  onScope?: (
    scope: import("@cove/api-contract").MiniAppTurnScope,
    name: string,
  ) => void;
  selectedText?: string;
  draft: string;
  surface: "chat" | "panel";
  localRequired?: boolean;
  busy: boolean;
  change: (value: string) => void;
  close: () => void;
}

// ChatComposer keys this picker by conversation. A late snapshot can only be
// appended to the mounted picker and the current contents of that draft.
export default function ComposerAppPicker(props: Props) {
  const [runtime, setRuntime] = useState<boolean | "error">();
  useEffect(() => {
    let active = true;
    setRuntime(undefined);
    if (props.surface === "chat")
      void browserApps
        .list()
        .then((value) => {
          if (active) setRuntime(value.enabled);
        })
        .catch(() => {
          if (active) setRuntime("error");
        });
    return () => {
      active = false;
    };
  }, [props.surface]);
  const latest = useRef<Props | null>(null);
  useLayoutEffect(() => {
    latest.current = props;
    return () => {
      latest.current = null;
    };
  }, [props]);
  const attach = useCallback((snapshot: string) => {
    const target = latest.current;
    if (!target)
      throw new Error(
        "The destination changed. Reopen the picker to attach these records.",
      );
    if (target.busy)
      throw new Error(
        "This chat is busy. Wait for the current response, then attach these records again.",
      );
    target.change(target.draft ? target.draft + "\n\n" + snapshot : snapshot);
    target.close();
  }, []);
  if (props.surface === "chat" && runtime === undefined)
    return <LoadingStatus>Opening apps…</LoadingStatus>;
  if (props.surface === "chat" && runtime === "error")
    return (
      <div role="alert">
        <p>Apps could not load. Close this panel and try again.</p>
        <Button variant="plain" size="none" onClick={props.close}>Close</Button>
      </div>
    );
  if (runtime === true && props.surface === "chat")
    return <BrowserAppPicker attach={attach} close={props.close} />;
  return (
    <AppPicker
      initialInstance={props.initialInstance}
      introduction={props.introduction}
      onScope={props.onScope}
      draft={props.selectedText ?? props.draft}
      selectionSource={props.selectedText ? "selection" : undefined}
      surface={props.surface}
      localRequired={props.localRequired}
      close={props.close}
      attach={attach}
    />
  );
}
