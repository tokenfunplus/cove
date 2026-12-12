import type { AppReference, MindMapSnapshot } from "@cove/api-contract";
import type { BrowserApp } from "@/api/browser-apps";

export type MapPanelSource = {
  map: MindMapSnapshot;
  excerpts?: string[];
  branch: number;
  stop: number;
  scope: "answer" | "shared";
  releaseId: string;
};

export const pastAnswerFilename = "From Cove's answer.txt";
export const pastAnswerRequest = "Make a mind map of the attached answer.";

export function mindMapProse(body: string) {
  const lines = body.split(/\r?\n/);
  const opening = lines.findIndex((line) =>
    /^ {0,3}`{3}cove-mind-map-v1\s*$/.test(line),
  );
  if (opening < 0) return body;
  const closing = lines.findIndex(
    (line, i) => i > opening && /^ {0,3}`{3}\s*$/.test(line),
  );
  return [
    ...lines.slice(0, opening),
    ...(closing >= 0 ? lines.slice(closing + 1) : []),
  ]
    .join("\n")
    .trim();
}

export function supportsMapPanel(app: BrowserApp) {
  const [major, minor] = app.manifest.version.split(".").map(Number);
  return (
    app.enabled &&
    app.manifest.publisher === "cove" &&
    app.manifest.app === "branchline" &&
    (major! > 1 || (major === 1 && minor! >= 6)) &&
    !!app.manifest.views?.panel
  );
}

// Only reviewed records may cross from an old shared card to its installed copy.
export function sharedBranchMap(
  reference: AppReference,
): MindMapSnapshot | undefined {
  if (
    reference.publisher !== "cove" ||
    reference.app !== "branchline" ||
    !reference.result.items?.length
  )
    return;
  try {
    const records = reference.result.items.map((item) =>
      JSON.parse(item.content),
    );
    const title = records[0].title;
    if (
      typeof title !== "string" ||
      !title.trim() ||
      records.length > 12 ||
      !records.every(
        (r) =>
          r &&
          r.title === title &&
          typeof r.route === "string" &&
          Array.isArray(r.stops) &&
          r.stops.length > 0 &&
          r.stops.length <= 96 &&
          r.stops.every(
            (s: Record<string, unknown>) =>
              s &&
              typeof s.label === "string" &&
              typeof s.quote === "string" &&
              !!s.quote.trim() &&
              (s.subtopic === undefined || typeof s.subtopic === "string"),
          ),
      )
    )
      return;
    return {
      version: 1,
      title,
      branches: records.map((r) => ({
        label: r.route,
        stops: r.stops.map(
          (s: { label: string; quote: string; subtopic?: string }) => ({
            label: s.label,
            quote: s.quote,
            ...(s.subtopic ? { subtopic: s.subtopic } : {}),
          }),
        ),
      })),
    };
  } catch {
    return;
  }
}
