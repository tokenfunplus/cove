import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/components/ui/disclosure";
import { FrontSelect } from "@/components/ui/front-select";
import { useMemo, useState, useRef, useContext } from "react";
import { BookOpen, Highlighter, Focus, X } from "lucide-react";
import { Dialog, DialogContent, DialogOverlay, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useHighlights } from "../chat/ChatHighlights";
import { AnswerToolsContext, type AnswerSource } from "../chat/AnswerActions";
import { passages, passageOffsets } from "@/lib/chat/reading-blocks";
import { MarkdownMessage } from "../chat/MarkdownMessage";
import { useStudio } from "./StudioContext";

export default function Reader({
  source,
  prose,
  close,
}: {
  source: AnswerSource;
  prose: string;
  close: () => void;
}) {
  const tools = useContext(AnswerToolsContext);
  const studio = useStudio();
  const highlights = useHighlights();
  const [focus, toggle] = useState(false),
    [active, choose] = useState(0);
  const [quote, setQuote] = useState("");
  const article = useRef<HTMLElement>(null);
  const blocks = useMemo(() => passages(prose), [prose]);
  const headings = blocks.flatMap((part, i) => (part.heading ? [{ i, title: part.heading }] : []));
  const section = headings.filter((h) => h.i <= active).at(-1)?.i;
  const selected = quote || blocks[active]?.text || "";
  const offsets = useMemo(
    () => passageOffsets(source.body, prose, blocks),
    [source.body, prose, blocks],
  );
  const marked = useMemo(
    () =>
      new Set(
        highlights?.entries
          .filter(
            (v) =>
              v.id === source.messageId && v.kind === "idea" && v.length === source.body.length,
          )
          .map((v) => v.from + ":" + v.to),
      ),
    [highlights?.entries, source.messageId, source.body.length],
  );
  const bounds = offsets[active];
  const raw = bounds && source.body.slice(bounds.from, bounds.to);
  const index = raw?.indexOf(quote) ?? -1;
  const range = !quote
    ? bounds
    : bounds && index >= 0 && index === raw?.lastIndexOf(quote)
      ? { from: bounds.from + index, to: bounds.from + index + quote.length }
      : undefined;
  const saved = range && marked.has(range.from + ":" + range.to);
  function jump(i: number) {
    choose(i);
    setQuote("");
    article.current?.children.item(i)?.scrollIntoView({ block: "center" });
  }
  function capture() {
    const s = window.getSelection();
    if (
      !s ||
      s.isCollapsed ||
      !article.current?.contains(s.anchorNode) ||
      !article.current.contains(s.focusNode)
    ) {
      setQuote("");
      return;
    }
    const value = s.toString().trim();
    if (value) setQuote(value);
  }
  return (
    <Dialog
      open
      label="Reading room"
      onClose={close}
      className="fixed inset-0 z-50 flex items-center justify-center sm:p-5"
    >
      <DialogOverlay />
      <DialogContent className="flex h-full w-full max-w-5xl flex-col overflow-hidden rounded-none p-0 sm:h-[88dvh] sm:rounded-3xl">
        <header className="flex items-center gap-2 border-b px-4 py-3">
          <BookOpen className="text-primary" size={18} />
          <DialogTitle className="mr-auto text-base">Reading room</DialogTitle>
          <Button
            size="sm"
            variant={focus ? "secondary" : "ghost"}
            aria-pressed={focus}
            onClick={() => toggle(!focus)}
          >
            <Focus />
            Focus
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label="Close reader" onClick={close}>
            <X />
          </Button>
        </header>
        <div className="flex min-h-0 flex-1 max-sm:flex-col">
          {!!headings.length && (
            <nav
              className="shrink-0 overflow-auto bg-muted/40 px-3 py-2 sm:w-56 sm:py-5"
              aria-label="Contents"
            >
              <div className="sm:hidden">
                <FrontSelect
                  ariaLabel="Jump to section"
                  placeholder="Contents"
                  value={section === undefined ? "" : String(section)}
                  onValueChange={(value) => jump(Number(value))}
                  options={headings.map(({ i, title }) => ({ value: String(i), label: title }))}
                />
              </div>
              <div className="hidden space-y-1 sm:block">
                <p className="px-3 pb-3 text-xs text-muted-foreground">Contents</p>
                {headings.map(({ i, title }) => (
                  <Button
                    variant="plain"
                    size="none"
                    key={i}
                    className="text-left rounded-lg text-sm w-full px-3 py-2 hover:bg-muted aria-[current=location]:bg-primary/10 aria-[current=location]:text-primary aria-[current=location]:font-medium break-words max-sm:whitespace-nowrap"
                    aria-current={section === i ? "location" : undefined}
                    onClick={() => jump(i)}
                  >
                    {title}
                  </Button>
                ))}
              </div>
            </nav>
          )}
          <article
            ref={article}
            className="min-h-0 min-w-0 flex-1 overflow-auto px-3 py-5 sm:px-10 sm:py-8"
            onMouseUp={capture}
            onKeyUp={capture}
          >
            {blocks.map(({ text, code }, i) => (
              <div
                key={i}
                tabIndex={0}
                onFocus={() => {
                  choose(i);
                  setQuote("");
                }}
                onMouseDown={() => {
                  choose(i);
                  setQuote("");
                }}
                className={
                  "mx-auto mb-2 max-w-[66ch] rounded-xl px-4 py-2 leading-8 focus-visible:ring-2 " +
                  (focus && i !== active ? "opacity-65 hover:opacity-100 " : "") +
                  (marked.has(offsets[i]?.from + ":" + offsets[i]?.to)
                    ? "bg-amber-300/20 "
                    : i === active
                      ? "bg-primary/5 "
                      : "")
                }
              >
                {code ? (
                  <Disclosure defaultOpen={text.split("\n").length <= 10}>
                    <DisclosureTrigger className="sticky top-0 cursor-pointer truncate rounded-md border bg-card p-2 text-xs">
                      {code} · {Math.max(0, text.split("\n").length - 2)} lines
                    </DisclosureTrigger>
                    <DisclosureContent>
                      <MarkdownMessage content={text} />
                    </DisclosureContent>
                  </Disclosure>
                ) : (
                  <MarkdownMessage content={text} />
                )}
              </div>
            ))}
          </article>
        </div>
        <footer className="flex flex-wrap items-center gap-2 border-t p-3 sm:px-6">
          <span className="mr-auto text-xs text-muted-foreground">
            {quote ? "Selected text" : "Passage " + (active + 1) + " / " + blocks.length}
          </span>
          {highlights && (
            <Button
              size="sm"
              variant="ghost"
              disabled={!range}
              title={
                range ? undefined : "Select a unique excerpt within one passage to highlight it."
              }
              aria-pressed={!!saved}
              onClick={() =>
                range &&
                highlights.toggleRef({
                  id: source.messageId,
                  kind: "idea",
                  ...range,
                  length: source.body.length,
                })
              }
            >
              <Highlighter />
              {saved ? "Unmark" : "Highlight"}
            </Button>
          )}
          {tools?.append && (
            <Button
              size="sm"
              variant="outline"
              disabled={tools.busy || selected.length > 8000}
              onClick={() => {
                close();
                tools.append?.(
                  { ...source, saveProjectId: studio?.project || undefined },
                  "> " + selected.replaceAll("\n", "\n> ") + "\n\nNotes\n",
                );
              }}
            >
              Annotate
            </Button>
          )}
          {tools && (
            <Button
              size="sm"
              disabled={tools.busy || selected.length > 8000}
              onClick={() => {
                close();
                tools.ask(source, selected, "Explain this passage in simpler terms.");
              }}
            >
              Explain
            </Button>
          )}
        </footer>
      </DialogContent>
    </Dialog>
  );
}
