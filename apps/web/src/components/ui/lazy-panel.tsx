import { LoadingStatus } from "@/components/ui/loading-status";
import { useEffect, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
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
    const cancel = useRef<HTMLButtonElement>(null);
    const restoreFocus = useRef<(() => void) | null>(null);
    const [failed, setFailed] = useState(false);
    // A controlled dialog can stay mounted after closing to retain its draft.
    // Defer its first import until it actually opens.
    const closed = "open" in props && props.open === false;
    // The dialog has not mounted yet. Keep Escape on the notice through
    // loading and failure, and hand focus back before the dialog takes over.
    useLayoutEffect(() => {
      const button = cancel.current;
      if (Panel || closed || !button) return;
      const trigger = document.activeElement;
      const notice = button.parentElement;
      button.focus({ preventScroll: true });
      restoreFocus.current = () => {
        if (trigger instanceof HTMLElement && notice?.contains(document.activeElement)) {
          trigger.focus({ preventScroll: true });
        }
      };
      return () => {
        restoreFocus.current?.();
        restoreFocus.current = null;
      };
    }, [Panel, closed]);
    useEffect(() => {
      if (Panel || failed || closed) return;
      let current = true;
      request().then(
        component => {
          if (!current) return;
          // Restore before React removes the notice and the dialog captures its opener.
          restoreFocus.current?.();
          setPanel(() => component);
        },
        () => { if (current) setFailed(true); },
      );
      return () => { current = false; };
    }, [Panel, failed, closed]);

    function closeNotice() {
      restoreFocus.current?.();
      dismiss?.(props);
    }

    if (Panel) return <Panel {...props} />;
    if (closed) return null;
    if (!failed && loading) return loading(props);
    return (
      <div
        onKeyDown={dismiss ? event => {
          if (event.key !== "Escape" || event.defaultPrevented) return;
          event.preventDefault();
          event.stopPropagation();
          closeNotice();
        } : undefined}
        className={dismiss
        ? "fixed left-1/2 top-4 z-[120] flex w-max max-w-[95vw] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-[var(--control-radius)] border bg-popover p-3 text-sm text-popover-foreground shadow-popover"
        : "flex flex-wrap items-center justify-center gap-2 p-3 text-sm text-muted-foreground"}>
        {failed ? (
          <>
            <span role="alert" className="text-destructive">Could not load {name}.</span>
            <Button type="button" size="sm" variant="outline" onClick={() => {
              // Keep keyboard focus inside the notice while retrying.
              cancel.current?.focus();
              setFailed(false);
            }}>
              Try again
            </Button>
          </>
        ) : <LoadingStatus>Opening {name}…</LoadingStatus>}
        {dismiss && <Button ref={cancel} type="button" size="sm" variant="ghost" onClick={closeNotice}>Cancel</Button>}
      </div>
    );
  }

  // A failed speculative request must not surface an error or prevent an
  // explicit retry when the user opens the control.
  return Object.assign(DeferredPanel, {
    preload: () => request().then(() => undefined, () => undefined),
  });
}
