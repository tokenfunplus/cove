import { useVisualField } from "./visual-field";
import { Slider } from "@/components/ui/slider";
import { useState, type ReactNode } from "react";
import { trajectory } from "@/lib/chat/visual-runtime";
import { useStudio } from "./StudioContext";
import { Button } from "@/components/ui/button";
import { ArrowRight } from "lucide-react";

export function diagramFor(prompt: string, body: string) {
  if (body.length > 10000 || /[\x60<>]/.test(body.replaceAll("->", ""))) return;
  if (/projectile motion|ballistic trajectory|\u629b\u4f53\u8fd0\u52a8/iu.test(prompt))
    return "trajectory" as const;
  if (!/flow|pipeline|diagram|map|process|\u6d41\u7a0b/iu.test(prompt)) return;
  const paths = body
    .split("\n")
    .filter((line) => /→|->/.test(line))
    .map((line) => line.replace(/^[-*] /, "").split(/\s*(?:→|->)\s*/));
  if (
    paths.length &&
    paths.length <= 6 &&
    paths.every(
      (path) =>
        path.length >= 2 && path.length <= 7 && path.every((label) => label && label.length <= 42),
    )
  )
    return paths;
}

export function InteractiveDiagram({
  spec,
  flight,
  report,
}: {
  spec: NonNullable<ReturnType<typeof diagramFor>>;
  flight?: {
    speed: number;
    angle: number;
    setSpeed: (n: number) => void;
    setAngle: (n: number) => void;
  };
  report?: (value: string) => ReactNode;
}) {
  const [localSpeed, changeSpeed] = useState(22);
  const [localAngle, changeAngle] = useState(40);
  const { speed, angle, setSpeed, setAngle } = flight ?? {
    speed: localSpeed,
    angle: localAngle,
    setSpeed: changeSpeed,
    setAngle: changeAngle,
  };
  const [chosen, choose] = useVisualField("chosen", "");
  const studio = useStudio();
  const { range, peak } = trajectory(speed, angle);
  const scale = Math.min(3, 124 / peak);
  const center = 10 + (range * scale) / 2;
  return (
    <section
      data-visual-content
      className="mt-3 space-y-3 rounded-2xl border bg-gradient-to-b from-primary/5 to-card p-4 text-sm"
    >
      {report?.(
        spec === "trajectory"
          ? "Projectile motion · " +
              speed +
              " m/s · " +
              angle +
              "°\nRange " +
              range.toFixed(1) +
              " m · Peak " +
              peak.toFixed(1) +
              " m"
          : spec.map((path) => path.join(" → ")).join("\n") +
              (chosen ? "\nSelected step · " + chosen : ""),
      )}
      {spec === "trajectory" ? (
        <>
          <div className="flex flex-wrap justify-between gap-2">
            <strong>Projectile motion</strong>
            <span className="tabular-nums">
              Range {range.toFixed(1)} m · Peak {peak.toFixed(1)} m
            </span>
          </div>
          <svg
            viewBox="0 0 400 160"
            className="w-full max-h-56"
            aria-label="Ideal trajectory with equal horizontal and vertical scales"
            role="img"
          >
            <path stroke="currentColor" opacity=".25" d="M10 140H390M10 140V5" />
            <path
              d={`M10 140 Q${center} ${140 - peak * scale * 2} ${10 + range * scale} 140`}
              fill="none"
              stroke="var(--primary)"
              strokeWidth="2.5"
            />
            <circle cx={center} cy={140 - peak * scale} r="4" fill="var(--primary)" />
            <text x="10" y="155" fontSize="10" fill="currentColor">
              0 m
            </text>
            {[25, 50, 75, 100, 125, 150, 175]
              .filter((m) => m * scale < 372)
              .map((m) => (
                <g key={m} transform={`translate(${10 + m * scale} 140)`}>
                  <path d="M0 -4v8" opacity=".25" stroke="currentColor" />
                  <text y="15" textAnchor="middle" fontSize="10" fill="currentColor">
                    {m} m
                  </text>
                </g>
              ))}
          </svg>
          {(
            [
              [speed, setSpeed, 35, "Speed", " m/s"],
              [angle, setAngle, 85, "Angle", "°"],
            ] as const
          ).map(([value, set, max, name, unit]) => (
            <label key={name} className="flex gap-4 items-center">
              {name}
              <Slider
                min={5}
                max={max}
                aria-label={name}
                value={value}
                onValueChange={set}
                className="flex-1 min-w-0 accent-primary"
              />
              {String(value) + unit}
            </label>
          ))}
          <p className="text-xs text-muted-foreground">
            Ideal flight on level ground · gravity 9.81 m/s² · no drag
          </p>
        </>
      ) : (
        <>
          <strong>Explore the flow</strong>
          {spec.map((path, i) => (
            <div key={i} className="flex flex-wrap gap-1.5 items-center">
              {path.map((node, j) => (
                <span className="inline-flex max-w-full gap-2 items-center" key={j}>
                  {j > 0 && <ArrowRight size={14} />}
                  <Button
                    variant="plain"
                    size="none"
                    type="button"
                    className="border bg-card rounded-lg min-w-0 whitespace-normal px-3 py-1.5 break-words aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                    aria-pressed={chosen === node}
                    onClick={() => choose(node)}
                  >
                    {node}
                  </Button>
                </span>
              ))}
            </div>
          ))}
          {studio?.appendDraft && (
            <Button
              size="sm"
              variant="outline"
              disabled={!chosen}
              onClick={() =>
                studio.appendDraft?.("Explain the role of " + chosen + " in this process.")
              }
            >
              Ask about this step
            </Button>
          )}
        </>
      )}
    </section>
  );
}
