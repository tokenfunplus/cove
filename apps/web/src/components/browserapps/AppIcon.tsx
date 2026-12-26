import type { BrowserApp } from "@/api/browser-apps";

import {
  AudioLines, BookOpen, CalendarDays, Camera, ChartColumn, CheckCheck, Film,
  Folder, Headphones, Images, Lightbulb, Map, NotebookPen, Palette, Puzzle, Timer, WandSparkles,
} from "lucide-react";

function appMark(id: string, name: string, hash: number) {
  const key = id + " " + name;
  if (/audio|speech|voice|transcrib|listen|cue-room/i.test(key)) return AudioLines;
  if (/camera|angle|snap/i.test(key)) return Camera;
  if (/image|photo|gallery/i.test(key)) return Images;
  if (/paint|draw|color/i.test(key)) return Palette;
  if (/note|write|journal|memo/i.test(key)) return NotebookPen;
  if (/task|list|todo/i.test(key)) return CheckCheck;
  if (/watt|power|idea/i.test(key)) return Lightbulb;
  if (/calendar|schedule|planner/i.test(key)) return CalendarDays;
  if (/stats|chart|budget|finance/i.test(key)) return ChartColumn;
  if (/map|travel|route/i.test(key)) return Map;
  if (/book|read/i.test(key)) return BookOpen;
  return [Puzzle, Timer, Headphones, Folder, WandSparkles, Film][hash % 6];
}

export function AppIcon({
  app,
}: {
  app: { manifest: BrowserApp["manifest"]; releaseId?: string };
}) {
  const { manifest } = app;
  const hash = Array.from(manifest.publisher + "/" + manifest.app)
    .reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 0);
  const Icon = appMark(manifest.app, manifest.name, hash);
  return (
    <span className="browser-app-icon" aria-hidden="true"
      data-tint={app.manifest.icon && app.releaseId ? undefined : hash % 5}>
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
        <Icon />
      )}
    </span>
  );
}
