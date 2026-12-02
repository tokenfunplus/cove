import { Button } from "@/components/ui/button";
import {
  useLayoutEffect,
  useState,
  useRef,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { findApps, readAppPreferences } from "@/lib/browser-app-workspace";
import { Popover as PopoverPrimitive } from "radix-ui";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { AppIcon } from "./AppIcon";
import "./browser-apps.css";

export function AppMentionMenu({
  query,
  id,
  choose,
  dismiss,
  keyboard,
  anchor,
}: {
  query: string;
  id: string;
  choose: (app: BrowserApp) => void;
  dismiss: () => void;
  anchor: RefObject<HTMLTextAreaElement | null>;
  keyboard: RefObject<
    ((event: KeyboardEvent<HTMLTextAreaElement>) => boolean) | null
  >;
}) {
  const virtualAnchor = useRef({
    getBoundingClientRect: () =>
      (
        anchor.current?.closest(".generation-composer__box") ?? anchor.current
      )?.getBoundingClientRect() ?? new DOMRect(),
    get contextElement() {
      return (
        anchor.current?.closest<HTMLElement>(".generation-composer__box") ??
        anchor.current ??
        undefined
      );
    },
  });
  const apps = useQuery({
    queryKey: ["browser-apps"],
    queryFn: browserApps.list,
    staleTime: 30_000,
    retry: false,
  });
  const matches = findApps(
    apps.data?.apps ?? [],
    query,
    readAppPreferences().recent,
  ).slice(0, 5);
  const [active, setActive] = useState(0);
  const index = Math.min(active, Math.max(0, matches.length - 1));
  useLayoutEffect(() => {
    keyboard.current = (event) => {
      if (event.nativeEvent.isComposing) return false;
      if (event.key === "Escape") {
        event.preventDefault();
        dismiss();
        return true;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        setActive(
          (value) =>
            (Math.min(value, Math.max(0, matches.length - 1)) +
              (event.key === "ArrowDown" ? 1 : -1) +
              Math.max(1, matches.length)) %
            Math.max(1, matches.length),
        );
        return true;
      }
      if (event.key === "Enter" && matches[index]) {
        event.preventDefault();
        choose(matches[index]);
        return true;
      }
      // Never turn an unresolved @ search into a submitted chat by accident.
      if (event.key === "Enter") {
        event.preventDefault();
        return true;
      }
      return false;
    };
    return () => {
      keyboard.current = null;
    };
  }, [keyboard, matches, index, choose, dismiss]);
  return (
    <Popover
      open
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
    >
      <PopoverPrimitive.Anchor virtualRef={virtualAnchor} />
      <PopoverContent
        id={id}
        className="app-mention-menu"
        role="listbox"
        aria-label="Installed apps"
        side="top"
        align="start"
        sideOffset={10}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          if (event.target === anchor.current) event.preventDefault();
        }}
      >
        <p className="px-3 py-2 text-xs font-medium text-muted-foreground">
          Your apps
        </p>
        {matches.map((app, row) => (
          <Button variant="plain" size="none"
            type="button"
            key={app.id}
            tabIndex={-1}
            role="option"
            aria-selected={index === row}
            className={
              "app-picker-row" + (index === row ? " app-picker-row-active" : "")
            }
            onMouseDown={(event) => event.preventDefault()}
            onMouseEnter={() => setActive(row)}
            onClick={() => choose(app)}
          >
            <AppIcon app={app} />
            <span className="min-w-0">
              <b className="block truncate">{app.name}</b>
              <small className="block truncate text-muted-foreground">
                {app.manifest.publisher} · {app.manifest.name}
              </small>
            </span>
          </Button>
        ))}
        {!matches.length && (
          <p role="status" className="px-3 py-4 text-sm">
            {apps.isPending
              ? "Loading apps…"
              : apps.isError
                ? "Apps could not load. Reopen the search to try again."
                : "No matching apps. Import an app in My apps."}
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
