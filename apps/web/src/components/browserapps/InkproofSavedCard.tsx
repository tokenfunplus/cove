import { useId, useState, type CSSProperties } from "react";
import { ArrowUpRight, ChevronDown, PanelRightOpen } from "lucide-react";
import type { AppReference, AppReferenceItem } from "@cove/api-contract";
import { Button } from "@/components/ui/button";
import { isLocalThumbnail } from "./AppReferenceRecord";
import "./inkproof-saved-card.css";

type Variant = "A" | "B";
type Proof = {
  item: AppReferenceItem;
  title: string;
  caption: string;
  layout: string;
  active: Variant;
  colors: Record<Variant, string[]>;
};

const formats: Record<string, string> = {
  card: "Event card",
  poster: "Poster",
  ticket: "Ticket",
};

function parseProof(item: AppReferenceItem): Proof | null {
  const [title, caption, first, second, format, ...extra] =
    item.content.split("\n");
  const inks = /^([AB]) {2}(#[0-9a-f]{6}(?: {2}#[0-9a-f]{6}){3})$/i;
  const a = first?.match(inks);
  const b = second?.match(inks);
  const meta = format?.match(/^(card|poster|ticket) · Proof ([AB]) · [^\n]+$/);
  if (
    !title?.trim() ||
    caption === undefined ||
    a?.[1] !== "A" ||
    b?.[1] !== "B" ||
    !meta ||
    (extra.length > 0 &&
      !(extra.length === 1 && extra[0]!.startsWith("Locked: ")))
  )
    return null;
  return {
    item,
    title,
    caption,
    layout: formats[meta[1]!]!,
    active: meta[2] as Variant,
    colors: { A: a[2]!.split("  "), B: b[2]!.split("  ") },
  };
}

// Only interpret the saved schema emitted by these Inkproof releases.
// Other records keep Cove's standard saved-reference view.
export function savedInkproofs(reference: AppReference) {
  if (
    reference.publisher !== "cove" ||
    reference.app !== "inkproof" ||
    !/^1\.[0-4]\.0$/.test(reference.version) ||
    !reference.result.items?.length
  )
    return null;
  const proofs: Proof[] = [];
  for (const item of reference.result.items) {
    const proof = parseProof(item);
    if (!proof) return null;
    proofs.push(proof);
  }
  return proofs;
}

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const v = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return r! * 0.2126 + g! * 0.7152 + b! * 0.0722;
}

function readable(ink: string, ground: string) {
  const a = luminance(ink),
    b = luminance(ground);
  if ((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5) return ink;
  return b > 0.179 ? "#000000" : "#ffffff";
}

function ProofPrint({ proof }: { proof: Proof }) {
  const [variant, setVariant] = useState(proof.active);
  const [ground, accent, titleInk, paper] = proof.colors[variant] as [
    string,
    string,
    string,
    string,
  ];
  const style = {
    "--ip-ground": ground,
    "--ip-accent": accent,
    "--ip-paper": paper,
    "--ip-type": readable(titleInk, ground),
    "--ip-copy": readable(paper, ground),
  } as CSSProperties;
  return (
    <div className="ip-print" style={style}>
      <div className="ip-sheet">
        <div className="ip-mast">
          <span className="ip-imprint">
            <i aria-hidden="true" />
            Inkproof
          </span>
          <span className="ip-format">
            {proof.layout} <span aria-hidden="true">/</span> {variant}
          </span>
        </div>
        <div className="ip-composition">
          <div className="ip-copy">
            <p className="ip-edition">{proof.item.label}</p>
            <h3>{proof.title}</h3>
            {proof.caption && <p className="ip-caption">{proof.caption}</p>}
          </div>
          {isLocalThumbnail(proof.item.thumbnail) ? (
            <div className="ip-mount">
              <img
                src={proof.item.thumbnail}
                alt={`Thumbnail for ${proof.item.label}`}
                onLoad={({ currentTarget: img }) => {
                  img.parentElement?.style.setProperty(
                    "--ip-pixels",
                    img.naturalWidth + "px",
                  );
                }}
              />
            </div>
          ) : (
            <div className="ip-overprint" aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
          )}
        </div>
      </div>
      <div
        className="ip-variants"
        role="group"
        aria-label={`Preview palette for ${proof.title}`}
      >
        {(["A", "B"] as const).map((key) => (
          <Button
            variant="plain"
            size="none"
            key={key}
            type="button"
            aria-label={`Preview palette ${key}`}
            aria-pressed={variant === key}
            onClick={() => setVariant(key)}
          >
            {key}
            <span className="ip-strip" aria-hidden="true">
              {proof.colors[key].map((color, index) => (
                <i key={index} style={{ backgroundColor: color }} />
              ))}
            </span>
          </Button>
        ))}
      </div>
    </div>
  );
}

export function InkproofSavedCard({
  reference,
  proofs,
  onOpen,
  onPanel,
  status,
}: {
  reference: AppReference;
  proofs: Proof[];
  onOpen?: () => void;
  onPanel?: () => void;
  status?: string;
}) {
  const [details, setDetails] = useState(false);
  const detailId = useId();
  return (
    <section className="ip-card" aria-label={reference.name + " saved view"}>
      {proofs.map((proof, i) => (
        <ProofPrint key={i} proof={proof} />
      ))}
      <div className="ip-actions">
        <Button
          variant="plain"
          size="none"
          type="button"
          className="ip-details-button"
          aria-expanded={details}
          aria-controls={detailId}
          onClick={() => setDetails(!details)}
        >
          Details <ChevronDown aria-hidden="true" size={14} />
        </Button>
        <div className="ip-open-actions">
          {onOpen && (
            <Button
              variant="plain"
              size="none"
              type="button"
              className="ip-open"
              onClick={onOpen}
            >
              Open proof <ArrowUpRight aria-hidden="true" size={15} />
            </Button>
          )}
          {onPanel && (
            <Button
              variant="plain"
              size="none"
              type="button"
              className="ip-panel"
              aria-label="Open beside Chat"
              title="Open beside Chat"
              onClick={onPanel}
            >
              <PanelRightOpen aria-hidden="true" size={16} />
            </Button>
          )}
        </div>
      </div>
      {status && <p className="ip-status">{status}</p>}
      <div id={detailId} className="ip-details" hidden={!details}>
        <p>
          Saved context · {reference.name} v{reference.version}
        </p>
        {proofs.map(({ item }, i) => (
          <div key={i}>
            <strong>{item.label}</strong>
            <p>{item.content}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
