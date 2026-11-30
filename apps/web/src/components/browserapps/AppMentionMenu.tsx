import {
  useLayoutEffect,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { findApps, readAppPreferences } from "@/lib/browser-app-workspace";
import { AppIcon } from "./AppIcon";
import "./browser-apps.css";

export function AppMentionMenu({
  query,
  id,
  choose,
  dismiss,
  keyboard,
}: {
  query: string;
  id: string;
  choose: (app: BrowserApp) => void;
  dismiss: () => void;
  keyboard: RefObject<
    ((event: KeyboardEvent<HTMLTextAreaElement>) => boolean) | null
  >;
}) {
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
            (value +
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
    <div
      id={id}
      className="app-mention-menu"
      role="listbox"
      aria-label="Installed apps"
    >
      <p className="px-3 py-2 text-xs font-medium text-muted-foreground">
        Your apps · choose to open beside Chat
      </p>
      {matches.map((app, row) => (
        <button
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
        </button>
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
    </div>
  );
}
