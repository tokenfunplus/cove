import { useRef, useState, useEffect } from "react";
import type { GenerationBatch } from "@cove/api-contract";

export function ReplyLight({ batch, search }: { batch?: GenerationBatch; search: boolean }) {
  const active = batch?.state === "pending" || batch?.state === "streaming";
  const last = useRef<string | undefined>(undefined);
  const [finished, pulse] = useState("");
  useEffect(() => {
    if (active) {
      last.current = batch?.id;
      pulse("");
      return;
    }
    if (batch && last.current === batch.id && batch.state === "completed") {
      last.current = undefined;
      pulse(batch.id);
      const timer = setTimeout(() => pulse(""), 1050);
      return () => clearTimeout(timer);
    }
    last.current = undefined;
    pulse("");
  }, [active, batch?.id, batch?.state]);
  if (!active && (!finished || finished !== batch?.id || batch.state !== "completed")) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none relative h-0 z-[1]">
      <div
        className="cove-reply-light"
        data-reply-light={active ? (search ? "search" : "thinking") : "complete"}
      />
    </div>
  );
}
