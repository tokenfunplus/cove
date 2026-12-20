import { modelMetadataForTarget } from "@/components/providers/model-selection";
import { useActiveChat } from "./StudioContext";
import { modelRates, tokens } from "@/lib/chat/context-budget";

export function DraftEstimate({ body }: { body: string }) {
  const w = useActiveChat();
  if (!w) return null;
  const count = tokens(body);
  const estimates = w.activeModelSet.map((target) => {
    const [rate] = modelRates(target.providerId, target.modelId, modelMetadataForTarget(w.catalogs, target));
    return (
      target.modelId +
      " · " +
      (rate === undefined ? "No price" : "$" + ((rate * count) / 1e6).toFixed(5))
    );
  });
  return (
    <span
      className="hidden @min-[580px]:inline text-xs text-muted-foreground tabular-nums"
      title={["Draft only · estimated input cost", ...estimates].join("\n")}
    >
      ~{count.toLocaleString()} tokens
    </span>
  );
}
