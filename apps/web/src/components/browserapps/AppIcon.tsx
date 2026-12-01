import type { BrowserApp } from "@/api/browser-apps";

export function AppIcon({
  app,
}: {
  app: { manifest: BrowserApp["manifest"]; releaseId?: string };
}) {
  return (
    <span className="browser-app-icon" aria-hidden="true">
      {app.manifest.icon && app.releaseId ? (
        <img
          alt=""
          src={
            "/browser-app-assets/" +
            app.releaseId +
            "/" +
            app.manifest.icon.split("/").map(encodeURIComponent).join("/")
          }
        />
      ) : (
        app.manifest.name.slice(0, 1)
      )}
    </span>
  );
}
