import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { Button } from "./button";

// Share the in-flight import across instances (e.g. multiple saved cards).
// Keep loading and errors local so an unavailable tool cannot replace Chat
// or discard an open form. A rejected import must not poison later attempts.
export function lazyPanel<P extends object>(
  name: string,
  load: () => Promise<ComponentType<P>>,
  dismiss?: (props: P) => void,
  loading?: (props: P) => ReactNode,
) {
  let loaded: ComponentType<P> | undefined;
  let pending: Promise<ComponentType<P>> | undefined;
  function request() {
    return pending ??= load().then(
      component => (loaded = component),
      error => {
        pending = undefined;
        throw error;
      },
    );
  }

  function DeferredPanel(props: P) {
    const [Panel, setPanel] = useState(() => loaded);
    const [failed, setFailed] = useState(false);
    // A controlled dialog can stay mounted after closing to retain its draft.
    // Defer its first import until it actually opens.
    const closed = "open" in props && props.open === false;
    useEffect(() => {
      if (Panel || failed || closed) return;
      let current = true;
      request().then(
        component => { if (current) setPanel(() => component); },
        () => { if (current) setFailed(true); },
      );
      return () => { current = false; };
    }, [Panel, failed, closed]);

    if (Panel) return <Panel {...props} />;
    if (closed) return null;
    if (!failed && loading) return loading(props);
    return (
      <div className={dismiss
        ? "fixed left-1/2 top-4 z-50 flex w-max max-w-[95vw] -translate-x-1/2 items-center gap-2 rounded-xl border bg-popover p-3 text-sm text-popover-foreground shadow-popover"
        : "flex flex-wrap items-center justify-center gap-2 p-3 text-sm text-muted-foreground"}>
        {failed ? (
          <>
            <span role="alert">Could not load {name}.</span>
            <Button type="button" size="sm" variant="outline" onClick={() => setFailed(false)}>
              Try again
            </Button>
          </>
        ) : <span role="status">Opening {name}…</span>}
        {dismiss && <Button type="button" size="sm" variant="ghost" onClick={() => dismiss(props)}>Cancel</Button>}
      </div>
    );
  }

  // A failed speculative request must not surface an error or prevent an
  // explicit retry when the user opens the control.
  return Object.assign(DeferredPanel, {
    preload: () => request().then(() => undefined, () => undefined),
  });
}
