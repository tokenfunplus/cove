import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ConversationView } from "@cove/api-contract";
import { conversationExists } from "@/api";
import { Bookmark, BookmarkCheck, ChevronRight, CornerDownLeft, Highlighter, Lightbulb, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import {
  highlightCleanupVersion, highlightKey, highlightPrefix, type HighlightRef,
  onHighlightsDeleted, readHighlights, resolveQuote, writeHighlights,
} from "@/lib/chat/answer-highlights";
import { withStorageLock } from "@/lib/storage-lock";
import { highlightStyles as styles } from "@/styles/highlights";

type RegisteredAnswer = { root: HTMLElement; prose: string; body: string };

type Highlights = {
  entries: HighlightRef[];
  roots: Map<string, RegisteredAnswer>;
  sessionOnly: boolean;
  isSaved: (messageId: string, text?: string) => boolean;
  toggle: (messageId: string, text?: string) => void;
  toggleRef: (ref: HighlightRef) => void;
  onDraft?: (text: string) => void;
  onNavigate?: (id: string) => void;
};

const Context = createContext<Highlights | undefined>(undefined);
export const useHighlights = () => useContext(Context);

type Props = {
  view?: ConversationView;
  onDraft?: (text: string) => void;
  onNavigate?: (id: string) => void;
  children: ReactNode;
};

// Retry only this window's pending edits against the latest stored list.
// A null value records a removal, including when the last item was removed.
type HighlightEdits = Map<string, HighlightRef | null>;

function applyEdits(entries: HighlightRef[], edits: HighlightEdits) {
  const saved = Array.from(edits.values()).filter(ref => ref !== null);
  return [...saved.reverse(), ...entries.filter(item => !edits.has(highlightKey(item)))];
}

// Without Web Locks a cleanup can overlap the check. Retry once because the
// deletion may have been for a different chat. Never persist an uncertain save.
async function checkFirstSave(conversationId: string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const version = highlightCleanupVersion();
    const exists = await conversationExists(conversationId);
    if (exists !== true) return exists;
    if (version === undefined) return;
    if (version === highlightCleanupVersion()) return true;
  }
}

export function ChatHighlightsProvider({ view, onDraft, onNavigate, children }: Props) {
  const conversationId = view?.debate_id ? undefined : view?.id;
  const key = conversationId ? highlightPrefix + conversationId : "";
  const temporary = useRef(new Map<string, { entries: HighlightRef[]; edits: HighlightEdits }>());
  const [storage, setStorage] = useState(() => ({
    key, entries: key ? readHighlights(key) ?? [] : [], sessionOnly: false, deleted: false,
  }));
  const roots = useMemo(() => new Map<string, RegisteredAnswer>(), [key]);
  useEffect(() => onHighlightsDeleted(keys => {
    if (keys) for (const removed of keys) temporary.current.delete(removed);
    else temporary.current.clear();
    setStorage(previous => !keys || keys.has(previous.key)
      ? { key: previous.key, entries: [], sessionOnly: false, deleted: true }
      : previous);
  }), []);
  useEffect(() => {
    if (!key) return;
    function reload() {
      const fallback = temporary.current.get(key);
      const stored = readHighlights(key);
      if (fallback && stored) fallback.entries = applyEdits(stored, fallback.edits);
      setStorage(previous => previous.key === key && previous.deleted ? previous :
        { key, entries: fallback?.entries ?? stored ?? [], sessionOnly: !!fallback, deleted: false });
    }
    function sync(event: StorageEvent) {
      if (event.key === key || event.key === null) reload();
    }
    reload();
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);

  const answers = useMemo(() => new Map(
    view?.messages.filter(m => m.role === "assistant" && m.conversation_id === view.id)
      .map(m => [m.id, m.body])
  ), [view?.id, view?.messages]);
  const entries = useMemo(() => storage.key === key ?
    storage.entries.filter(ref => view?.history_index || answers.has(ref.id)) : [], [key, storage, answers, view?.history_index]);

  function toggleRef(ref: HighlightRef) {
    if (!conversationId) return;
    const id = highlightKey(ref);
    // Take the intent from the visible button, but apply it to the latest list.
    // Another window may already have performed the same action.
    const save = !entries.some(item => highlightKey(item) === id);
    if (save && !answers.has(ref.id)) return;
    const update = async () => {
      // An absent key can mean either a first save or a chat deleted elsewhere.
      // Check inside the cleanup lock, including when retrying window-only edits.
      let stored = readHighlights(key);
      let verified = true;
      if (stored?.length === 0 && (save || temporary.current.has(key))) {
        const exists = await checkFirstSave(conversationId);
        if (exists === false) {
          temporary.current.delete(key);
          setStorage(previous => previous.key === key
            ? { key, entries: [], sessionOnly: false, deleted: true }
            : previous);
          return;
        }
        verified = exists === true;
        stored = readHighlights(key);
      }
      const fallback = temporary.current.get(key);
      const edits = fallback?.edits ?? new Map<string, HighlightRef | null>();
      edits.delete(id);
      edits.set(id, save ? ref : null);
      const next = applyEdits(stored ?? fallback?.entries ?? entries, edits);
      const sessionOnly = !stored || !verified || !writeHighlights(key, next);
      if (sessionOnly) temporary.current.set(key, { entries: next, edits });
      else temporary.current.delete(key);
      // A pending lock can resolve after the user has switched conversations.
      setStorage(previous => previous.key === key ? { key, entries: next, sessionOnly, deleted: false } : previous);
    };
    void withStorageLock(highlightPrefix, update);
  }

  function reference(id: string, text?: string): HighlightRef | undefined {
    const body = answers.get(id);
    if (!body) return;
    if (text === undefined) return { id, kind: "answer", from: 0, to: body.length, length: body.length };
    const from = body.indexOf(text);
    if (from >= 0 && text.trim())
      return { id, kind: "idea", from, to: from + text.length, length: body.length };
  }

  const value = useMemo<Highlights | undefined>(() => key && (answers.size || entries.length) && !(storage.key === key && storage.deleted) ? {
    entries, roots, sessionOnly: storage.sessionOnly, onDraft, onNavigate, toggleRef,
    isSaved(id, text) {
      const ref = reference(id, text);
      return !!ref && entries.some(item => highlightKey(item) === highlightKey(ref));
    },
    toggle(id, text) {
      const ref = reference(id, text);
      if (ref) toggleRef(ref);
    },
  } : undefined, [key, answers, storage, entries, roots, onDraft, onNavigate]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

const highlightName = "cove-chat-quote";

// Keep the message DOM and source immutable, including during React updates.
// Older browsers still have access to their saved excerpts in the popover.
export function useHighlightSource(
  ref: RefObject<HTMLElement | null>,
  { messageId: id, body }: { messageId: string; body: string },
  prose: string,
) {
  const highlights = useHighlights();
  const roots = highlights?.roots;
  const entries = highlights?.entries;
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || !roots) return;
    roots.set(id, { root, prose, body });
    return () => { roots.delete(id); };
  }, [id, roots, ref, prose, body]);

  useEffect(() => {
    const root = ref.current;
    if (!root || !entries || !prose || typeof Highlight === "undefined" || !globalThis.CSS?.highlights) return;
    const quotes = entries.filter(item => item.id === id && item.kind === "quote");
    if (!quotes.length) return;
    let ranges: Range[] = [];
    const paint = CSS.highlights.get(highlightName) ?? new Highlight();
    CSS.highlights.set(highlightName, paint);
    function refresh() {
      for (const range of ranges) paint.delete(range);
      ranges = quotes.flatMap(item => resolveQuote(root!, item)?.ranges ?? []);
      for (const range of ranges) paint.add(range);
    }
    refresh();
    const observer = new MutationObserver(refresh);
    observer.observe(root, { childList: true, subtree: true, attributeFilter: ["hidden"] });
    return () => {
      observer.disconnect();
      for (const range of ranges) paint.delete(range);
      if (!paint.size) CSS.highlights.delete(highlightName);
    };
  }, [entries, id, ref, prose]);
  return highlights;
}

export function SaveAnswerButton({ id }: { id: string }) {
  const highlights = useHighlights();
  if (!highlights) return null;
  const saved = highlights.isSaved(id);
  const label = saved ? "Remove saved answer" : "Save answer";
  return (
    <Tooltip content={label}>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={label}
        className={styles.save} aria-pressed={saved} onClick={() => highlights.toggle(id)}>
        {saved ? <BookmarkCheck aria-hidden="true" /> : <Bookmark aria-hidden="true" />}
      </Button>
    </Tooltip>
  );
}

function excerpt(source: RegisteredAnswer | undefined, item: HighlightRef) {
  if (!source) return;
  if (item.kind === "quote") return resolveQuote(source.root, item)?.text;
  if (source.body.length !== item.length) return;
  if (item.kind === "answer") return source.prose;
  // Idea offsets are in the original reply. Only offer visible text to the draft.
  const idea = source.body.slice(item.from, item.to);
  if (source.prose.includes(idea)) return idea;
  // Only titles rendered from a validated visual reply can resolve outside prose.
  const titles = source.root.querySelectorAll("[data-visual-reply] [data-visual-idea]");
  return Array.from(titles).some(node => node.getAttribute("data-visual-idea") === idea)
    ? idea : undefined;
}

function markdownQuote(text: string) {
  return text.trim().split(/\r?\n/).map(line => "> " + line).join("\n") + "\n\n";
}

export function ChatHighlightsButton({ answerId }: { answerId?: string }) {
  const highlights = useHighlights();
  const [open, setOpen] = useState(false);
  const quoting = useRef(false);
  useEffect(() => { setOpen(false); }, [highlights?.roots]);
  if (!highlights) return null;
  const { onDraft, sessionOnly, toggleRef, roots } = highlights;
  const entries = answerId
    ? highlights.entries.filter(item => item.id === answerId && item.kind === "quote")
        .sort((a, b) => a.from - b.from)
    : highlights.entries;
  if (answerId && !entries.length) return null;
  const label = answerId ? "Answer highlights" : "Chat highlights";
  const panel = (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {answerId ? (
          <Button type="button" variant="ghost" size="xs" className={styles.count}>
            <Highlighter aria-hidden="true" />
            {entries.length === 1 ? "1 highlight" : entries.length + " highlights"}
            <ChevronRight aria-hidden="true" />
          </Button>
        ) : (
          <Button type="button" variant="ghost" size="icon-sm" className={styles.trigger}
            aria-label={label} title={label}>
            <Bookmark aria-hidden="true" />
            {!!entries.length && <span className={styles.dot} aria-hidden="true" />}
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent aria-label={label} align={answerId ? "start" : "end"} className={styles.panel}
        onCloseAutoFocus={event => {
          if (quoting.current) event.preventDefault();
          quoting.current = false;
        }}>
        <div className={styles.heading}>
          <Highlighter className="size-4 text-highlight-quote-foreground" aria-hidden="true" />
          {label}
          <span className="text-xs font-normal tabular-nums text-muted-foreground" role="status">{entries.length}</span>
          <Button type="button" variant="ghost" size="icon-sm" className="ml-auto"
            aria-label="Close highlights" onClick={() => setOpen(false)}>
            <X aria-hidden="true" />
          </Button>
        </div>
        {sessionOnly && <p role="status" className={styles.hint}>Changes are only available in this window.</p>}
        {!entries.length && <p className={styles.hint}>Select text in a reply and choose Keep quote, or save an entire answer using its bookmark.</p>}
        {open && entries.map(item => {
          const text = excerpt(roots.get(item.id), item);
          const Icon = item.kind === "answer" ? Bookmark : item.kind === "quote" ? Highlighter : Lightbulb;
          return (
            <section className={styles.item} key={highlightKey(item)}>
              <div className={styles.label}>
                <Icon className="size-3.5" aria-hidden="true" />
                {item.kind === "quote" ? "Quote" : item.kind === "idea" ? "Idea" : "Answer"}
                <Button type="button" variant="ghost" size="icon-sm" className={styles.remove}
                  aria-label="Remove highlight" title="Remove highlight" onClick={() => {
                    if (answerId && entries.length === 1) setOpen(false);
                    toggleRef(item);
                  }}>
                  <Trash2 className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
              <p className={styles.passage}>{text || "Open the original answer to view this passage."}</p>
              {!text && highlights.onNavigate && (
                <Button type="button" variant="ghost" size="xs" className={styles.quote}
                  onClick={() => { setOpen(false); highlights.onNavigate?.(item.id); }}>
                  Open answer
                </Button>
              )}
              {onDraft && text && (
                <Button type="button" variant="ghost" size="xs" className={styles.quote}
                  onClick={() => {
                    quoting.current = true;
                    setOpen(false);
                    onDraft(markdownQuote(text));
                  }}>
                  <CornerDownLeft aria-hidden="true" />Quote in reply
                </Button>
              )}
            </section>
          );
        })}
      </PopoverContent>
    </Popover>
  );
  if (!answerId) return panel;
  return (
    <div className={styles.strip}>
      {panel}
      {onDraft && (
        <Button type="button" variant="ghost" size="xs" className={styles.quote}
          onClick={() => {
            const quotes = entries.map(item => excerpt(roots.get(answerId), item));
            if (quotes.every(text => text !== undefined)) onDraft(quotes.map(markdownQuote).join(""));
            else setOpen(true);
          }}>
          <CornerDownLeft aria-hidden="true" />Quote in reply
        </Button>
      )}
    </div>
  );
}
