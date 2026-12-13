import type { BrowserApp } from "@/api/browser-apps";

export function AppIcon({
  app,
}: {
  app: { manifest: BrowserApp["manifest"]; releaseId?: string };
}) {
  return (
    <span className="browser-app-icon" aria-hidden="true"
      data-tint={app.manifest.icon ? undefined : app.manifest.name.charCodeAt(0) % 5}>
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
        Array.from(app.manifest.name)[0]
      )}
    </span>
  );
}
