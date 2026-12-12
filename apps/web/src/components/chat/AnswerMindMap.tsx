import {
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { QueryClientContext, useQuery } from "@tanstack/react-query";
import type { MindMapSnapshot } from "@cove/api-contract";
import { GitFork, PanelRightOpen } from "lucide-react";
import { browserApps } from "@/api/browser-apps";
import {
  useAppDraftScope,
  useAppWorkspace,
} from "@/components/browserapps/AppWorkspaceContext";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supportsMapPanel } from "@/lib/chat/mind-map";
import "./answer-mind-map.css";

interface Props {
  map: MindMapSnapshot;
  scope?: "answer" | "shared";
  instance?: string;
  excerpts?: string[];
}

function OpenMapPanel({
  map,
  branch,
  stop,
  scope = "answer",
  instance,
  excerpts,
}: Props & { branch: number; stop: number }) {
  const workspace = useAppWorkspace(),
    bind = useAppDraftScope();
  const { data, isSuccess } = useQuery({
    queryKey: ["browser-apps"],
    queryFn: browserApps.list,
    staleTime: 30_000,
  });
  const choices = (data?.apps ?? []).filter(
    (app) => supportsMapPanel(app) && (!instance || app.id === instance),
  );
  const [id, choose] = useState("");
  const target =
    choices.length === 1 ? choices[0] : choices.find((app) => app.id === id);
  if (!workspace || !bind) return null;
  if (!choices.length)
    return isSuccess ? (
      <span className="text-xs text-muted-foreground">
        Saved map · Readable here
      </span>
    ) : null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {choices.length > 1 && (
        <Select value={id} onValueChange={choose}>
          <SelectTrigger aria-label="Branchline copy">
            <SelectValue placeholder="Choose a Branchline copy…" />
          </SelectTrigger>
          <SelectContent>
            {choices.map((app) => (
              <SelectItem key={app.id} value={app.id}>
                {app.name} · {app.id.slice(-6)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <Button
        type="button"
        variant="outline"
        size="xs"
        disabled={!target}
        onClick={() => {
          if (target)
            workspace.open(bind(), target.id, false, {
              map,
              excerpts: scope === "answer" ? excerpts : undefined,
              branch,
              stop,
              scope,
              releaseId: target.releaseId,
            });
        }}
      >
        <PanelRightOpen aria-hidden="true" />
        {scope === "shared" && map.branches.length === 1
          ? "Explore shared branch"
          : "Explore map"}
      </Button>
    </div>
  );
}

function arrowSelection(event: KeyboardEvent<HTMLDivElement>) {
  if (!["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft"].includes(event.key))
    return;
  const options = Array.from(event.currentTarget.querySelectorAll("button"));
  const i = options.indexOf(event.target as HTMLButtonElement);
  if (i < 0) return;
  event.preventDefault();
  const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1;
  const next = options[(i + step + options.length) % options.length]!;
  next.focus({ preventScroll: true });
  next.click();
}

function groupIdeas(stops: MindMapSnapshot["branches"][number]["stops"]) {
  const groups = new Map<string, number[]>();
  stops.forEach((s, i) => {
    const name = s.subtopic ?? "";
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(i);
  });
  return [...groups];
}

export function AnswerMindMap({ map, scope = "answer", instance, excerpts }: Props) {
  const [branch, setBranch] = useState(0),
    [stop, setStop] = useState(0),
    [all, setAll] = useState(false);
  const cache = useContext(QueryClientContext);
  const tree = useRef<HTMLDivElement>(null),
    lines = useRef<SVGSVGElement>(null);
  const route = map.branches[branch]!,
    idea = route.stops[stop]!;
  const buttons = all ? map.branches : map.branches.slice(0, 4);
  useLayoutEffect(() => {
    const area = tree.current,
      svg = lines.current;
    if (!area || !svg) return;
    function draw() {
      if (!area || !svg) return;
      const active = area.querySelector<HTMLElement>(
        "[data-branch][aria-pressed=true]",
      );
      if (!active) return;
      const box = area.getBoundingClientRect(),
        from = active.getBoundingClientRect();
      const paths: SVGPathElement[] = [];
      function link(d: string, selected: boolean) {
        const path = document.createElementNS(
          "http://www.w3.org/2000/svg",
          "path",
        );
        path.setAttribute("d", d);
        if (selected) path.classList.add("active");
        paths.push(path);
      }
      function linkFromBranch(to: DOMRect, selected: boolean) {
        const x = from.right - box.left,
          endX = to.left - box.left;
        const y = from.top + from.height / 2 - box.top,
          endY = to.top + to.height / 2 - box.top;
        const mid = (x + endX) / 2;
        link(
          `M${x} ${y} C${mid} ${y} ${mid} ${endY} ${endX} ${endY}`,
          selected,
        );
      }
      for (const group of area.querySelectorAll<HTMLElement>(
        '.map-ideas[aria-hidden="false"] .map-group',
      )) {
        const heading = group
          .querySelector<HTMLElement>(".map-subtopic")
          ?.getBoundingClientRect();
        if (heading)
          linkFromBranch(
            heading,
            !!group.querySelector("button[aria-pressed=true]"),
          );
        for (const leaf of group.querySelectorAll<HTMLElement>("[data-idea]")) {
          const selected = leaf.getAttribute("aria-pressed") === "true",
            to = leaf.getBoundingClientRect();
          if (!heading) {
            linkFromBranch(to, selected);
            continue;
          }
          const x = heading.left + 4 - box.left,
            y = heading.bottom - box.top,
            endX = to.left - box.left,
            endY = to.top + to.height / 2 - box.top;
          link(
            `M${x} ${y} V${endY - 2} Q${x} ${endY} ${x + 2} ${endY} H${endX}`,
            selected,
          );
        }
      }
      paths.sort(
        (a, b) =>
          Number(a.classList.contains("active")) -
          Number(b.classList.contains("active")),
      );
      svg.replaceChildren(...paths);
    }
    draw();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(draw);
    observer.observe(area);
    return () => observer.disconnect();
  }, [map, branch, stop, all]);

  const count = map.branches.reduce((sum, b) => sum + b.stops.length, 0);
  return (
    <section
      className="answer-mind-map"
      aria-label={scope === "shared" ? "Saved shared map" : "Saved answer map"}
    >
      <header className="map-heading">
        <GitFork aria-hidden="true" size={18} />
        <div className="min-w-0">
          <h3>{map.title}</h3>
          <p>
            {map.branches.length}{" "}
            {map.branches.length === 1 ? "branch" : "branches"} · {count}{" "}
            {count === 1 ? "idea" : "ideas"}
            {map.total_excerpts && map.total_excerpts > count
              ? " · " + count + " of " + map.total_excerpts + " excerpts mapped"
              : ""}
          </p>
        </div>
      </header>
      <div className="map-tree" ref={tree}>
        <svg ref={lines} aria-hidden="true" className="map-connectors" />
        <div
          className="map-branches"
          role="group"
          aria-label="Map branches"
          onKeyDown={arrowSelection}
        >
          {buttons.map((b, i) => (
            <Button
              variant="plain"
              size="none"
              key={i}
              type="button"
              data-branch={i}
              aria-pressed={branch === i}
              onClick={() => {
                setBranch(i);
                setStop(0);
              }}
            >
              {b.label}
            </Button>
          ))}
        </div>
        <div className="map-idea-layers">
          {map.branches.map((r, k) => (
            <div
              key={k}
              className="map-ideas"
              inert={k !== branch}
              aria-hidden={k !== branch}
              role="group"
              aria-label={r.label + " ideas"}
              onKeyDown={arrowSelection}
            >
              {groupIdeas(r.stops).map(([name, indices]) => (
                <div className="map-group" key={name}>
                  {name && <span className="map-subtopic">{name}</span>}
                  <div
                    className={name ? "map-group-stops" : "map-direct-stops"}
                  >
                    {indices.map((i) => (
                      <Button
                        variant="plain"
                        size="none"
                        type="button"
                        key={i}
                        data-idea={k === branch ? i : undefined}
                        aria-pressed={k === branch && stop === i}
                        onClick={() => setStop(i)}
                      >
                        {r.stops[i]!.label}
                      </Button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      {map.branches.length > 4 && (
        <div className="px-4 pb-2">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-expanded={all}
            onClick={() => {
              if (all && branch >= 4) {
                setBranch(0);
                setStop(0);
              }
              setAll(!all);
            }}
          >
            {all
              ? "Show fewer branches"
              : "Show all " + map.branches.length + " branches"}
          </Button>
        </div>
      )}
      <div aria-live="polite" className="map-evidence">
        <p>
          {map.source_name ? map.source_name + " · " : ""}
          {route.label}
          {idea.subtopic ? " / " + idea.subtopic : ""} / {idea.label}
        </p>
        <blockquote
          key={branch + ":" + stop}
          tabIndex={0}
          aria-label="Source quotation"
        >
          {idea.quote}
        </blockquote>
      </div>
      {cache && (
        <footer>
          <OpenMapPanel
            map={map}
            excerpts={excerpts}
            branch={branch}
            stop={stop}
            scope={scope}
            instance={instance}
          />
        </footer>
      )}
    </section>
  );
}
