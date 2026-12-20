import { TextLink } from "@/components/ui/text-link";
import { Button } from "@/components/ui/button";
import { useSourceNavigation } from "./SourceDocuments";
import { useOptionalRenderer } from "@/hooks/chat/use-optional-renderer";

const loadReferences = () => import("@/lib/chat/source-references");

export function SourceReferences({ content }: { content: string }) {
  const navigation = useSourceNavigation();
  const renderer = useOptionalRenderer(
    !!navigation.sources?.length && content.includes("](") &&
      (content.includes("cove:") || content.includes("&") || content.includes("\\")),
    loadReferences,
  );
  if (!renderer) return null;
  const references = renderer.citedSources(content, (navigation.sources ?? []).map(item => item.document));
  if (!references.length) return null;
  return <section aria-label="References" className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground">
    <p className="mb-2 font-medium">References</p>
    <ol className="space-y-2">{references.map(({ source, section }, index) => <li key={source.id}>
      <Button variant="plain" size="none" type="button" className="cursor-pointer text-left text-primary underline underline-offset-2" onClick={navigation.resolve(`cove:${source.id}:${section}`)}>{index + 1}. {source.name}</Button>
      {source.web && <><span className="ml-2">{sourceDomain(source.web.final_url)} · {source.web.kind === "search_result" ? "Search excerpt" : "Retrieved page"} · {new Date(source.web.fetched_at).toLocaleString()}</span><TextLink href={source.web.final_url} target="_blank" rel="noopener noreferrer" className="ml-2 underline">Original</TextLink>{source.web.published_at && <span className="ml-2">Published {source.web.published_at}</span>}</>}
    </li>)}</ol>
  </section>;
}

function sourceDomain(url: string) { try { return new URL(url).hostname; } catch { return "Source"; } }
