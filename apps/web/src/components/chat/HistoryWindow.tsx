import { lazyPanel } from "@/components/ui/lazy-panel";
import {
  useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState,
  type ReactNode, type RefObject,
} from "react";
import { defaultRangeExtractor, useVirtualizer, type Range } from "@tanstack/react-virtual";
import { BookOpen, Rows3 } from "lucide-react";
import type { HistoryPages } from "@/api/hooks/useHistoryPages";
import { RetainTurn } from "@/hooks/chat/use-retained-turn";
import type { SavedTurn, HistoryHandle } from "@/lib/chat/history-index";
import { Button } from "@/components/ui/button";

export const windowThreshold = 60;
const estimatedTurnHeight = 260;
const overscan = 4;

const HistoryTranscript = lazyPanel("full text", async () => (await import("./HistoryTranscript")).HistoryTranscript, props => props.close());

export function HistoryModeButton({ windowed, toggle, pending, transcriptId }: {
  windowed: boolean; toggle: () => void; pending?: boolean; transcriptId?: string;
}) {
  const [reading, setReading] = useState<string>();
  if (transcriptId && windowed) return <>
    <Button type="button" variant="ghost" size="sm" className="shrink-0 gap-1.5 px-2 text-xs text-muted-foreground"
      aria-label="Show full text transcript" title="Search and select all saved text" onClick={() => setReading(transcriptId)}>
      <BookOpen aria-hidden="true" className="size-3.5" />Full text
    </Button>
    {reading === transcriptId && <HistoryTranscript id={transcriptId} close={() => setReading(undefined)} />}
  </>;
  const label = pending ? "Loading full history" : windowed ? "Show full history" : "Use compact history";
  const Icon = windowed ? BookOpen : Rows3;
  return (
    <Button type="button" variant="ghost" size="sm"
      className="shrink-0 gap-1.5 px-2 text-xs text-muted-foreground"
      data-history-mode={windowed ? "window" : "all"}
      aria-label={label} disabled={pending} aria-busy={pending}
      title={windowed ? "Show all messages for Find, selection and screen readers" : "Render nearby messages as you scroll"}
      onClick={toggle}
    >
      <Icon aria-hidden="true" className="size-3.5" />
      <span>{pending ? "Loading…" : windowed ? "Full history" : "Compact view"}</span>
    </Button>
  );
}

type RowProps = {
  turn: SavedTurn;
  index: number;
  top?: number;
  measure?: (element: HTMLDivElement | null) => void;
  retain: (id: string) => () => void;
  children: ReactNode;
};

function HistoryRow({ turn, index, top, measure, retain, children }: RowProps) {
  const pin = useCallback(() => retain(turn.id), [retain, turn.id]);
  return (
    <div data-index={index} data-history-turn={turn.id} ref={measure}
      className="flow-root min-w-0"
      style={top === undefined ? undefined : { position: "absolute", insetInline: 0, top }}
    >
      <RetainTurn.Provider value={pin}>{children}</RetainTurn.Provider>
    </div>
  );
}

function turnId(node: Node | null, container: HTMLElement | null) {
  if (!node || !container?.contains(node)) return;
  const element = node instanceof Element ? node : node.parentElement;
  return element?.closest<HTMLElement>("[data-history-turn]")?.dataset.historyTurn;
}

// Keep the scroll subscription here. Moving the viewport should never update
// the composer, render a stream or rebuild the saved-history index.
export function HistoryWindow({
  turns, turnByKey, windowed, historyRef, history, children,
}: {
  history?: HistoryPages;
  turns: SavedTurn[];
  turnByKey: Map<string, number>;
  windowed: boolean;
  historyRef: RefObject<HistoryHandle | null>;
  children: (turn: SavedTurn) => ReactNode;
}) {
  const content = useRef<HTMLDivElement>(null);
  const pins = useRef(new Map<string, number>());
  const selected = useRef<string[]>([]);
  const focused = useRef<string | undefined>(undefined);
  const [requested, setRequested] = useState<{ id: string; ordinal?: number; ready: (resolved?: string) => void }>();
  const target = requested && (requested.ordinal ?? turnByKey.get(requested.id));
  const retain = useCallback((id: string) => {
    const active = pins.current;
    active.set(id, (active.get(id) ?? 0) + 1);
    return () => {
      const left = (active.get(id) ?? 1) - 1;
      if (left) active.set(id, left);
      else active.delete(id);
    };
  }, []);

  useEffect(() => {
    if (!windowed) return;
    const update = () => {
      const selection = document.getSelection();
      selected.current = !selection || selection.isCollapsed ? [] :
        [selection.anchorNode, selection.focusNode].flatMap(node => turnId(node, content.current) ?? []);
    };
    document.addEventListener("selectionchange", update);
    return () => document.removeEventListener("selectionchange", update);
  }, [windowed]);

  const rangeExtractor = useCallback((range: Range) => {
    const indices = new Set(defaultRangeExtractor(range));
    // The final row may own a live comparison, current interactive card
    // controller or the Quick Panel's question anchor.
    indices.add(range.count - 1);
    for (const id of [...pins.current.keys(), focused.current]) {
      const index = id ? turnByKey.get(id) : undefined;
      if (index !== undefined) indices.add(index);
    }
    // Keep the text between both selection endpoints for native copying.
    const selection = selected.current.flatMap(id => turnByKey.get(id) ?? []);
    if (selection.length)
      for (let i = Math.min(...selection); i <= Math.max(...selection); i++) indices.add(i);
    if (target !== undefined)
      for (let i = Math.max(0, target - overscan); i <= Math.min(range.count - 1, target + overscan); i++)
        indices.add(i);
    return [...indices].sort((a, b) => a - b);
  }, [target, turnByKey]);

  const virtual = useVirtualizer<HTMLDivElement, HTMLDivElement>({
    count: turns.length,
    enabled: windowed,
    // Parent refs are assigned after child layout effects. Resolve the
    // viewport from our own mounted root even on the very first commit.
    getScrollElement: () => content.current?.closest<HTMLDivElement>('[data-workspace-region="messages"]') ?? null,
    getItemKey: useCallback((i: number) => turns[i]?.id ?? `slot-${i}`, [turns]),
    estimateSize: () => estimatedTurnHeight,
    initialRect: { width: 800, height: 800 },
    initialOffset: () => Math.max(0, (turns.length - 3) * estimatedTurnHeight),
    overscan,
    rangeExtractor,
  });

  // A search, bookmark or persisted position can target a row outside the
  // current viewport. Mount that row first and align its real text block in
  // the layout phase; estimates alone are not precise enough for Markdown.
  useImperativeHandle(historyRef, () => ({
    beforeCompact() {
      if (!history || windowed || !content.current) return;
      const viewport = content.current.closest('[data-workspace-region="messages"]')?.getBoundingClientRect();
      const positions = [...pins.current.keys()].flatMap(id => turnByKey.get(id) ?? []);
      if (viewport) {
        for (const row of content.current.children) {
          const rect = row.getBoundingClientRect();
          if (rect.top > viewport.bottom) break;
          if (rect.bottom >= viewport.top) positions.push(Number(row.getAttribute("data-index")));
        }
      }
      history.show(positions);
    },
    cancel() { setRequested(undefined); },
    reveal(key, ready) {
      const ordinal = /^@turn\/\d+$/.test(key) ? Number(key.slice(6)) : undefined;
      if (ordinal !== undefined && ordinal >= turns.length) return false;
      const index = ordinal ?? turnByKey.get(key);
      if (!windowed || (index === undefined && !history)) return false;
      // Authoritative saved references can also be assistant or target IDs.
      if (index === undefined) history!.around(key);
      setRequested({ id: key, ordinal, ready });
      return true;
    },
  }), [windowed, turns.length, turnByKey, history?.around, history?.show]);

  const visible = virtual.range;
  const items = virtual.getVirtualItems();
  const show = history?.show;
  const ready = target !== undefined && !!turns[target]?.messages.length;
  useEffect(() => {
    if (!windowed || !show) return;
    // When a jump lands on a page boundary, request its containing page
    // before the previous page used only by the overscan rows.
    if (target !== undefined && !ready) {
      show([target]);
      return;
    }
    show(items.map(item => item.index));
  }, [windowed, show, items, target, ready]);
  useLayoutEffect(() => {
    if (ready && requested) requested.ready(requested.ordinal === undefined ? undefined : turns[requested.ordinal]?.id);
  }, [requested, ready, turns]);
  useEffect(() => {
    if (requested && (!windowed || (ready && visible && target !== undefined &&
      target >= visible.startIndex && target <= visible.endIndex)))
      setRequested(undefined);
  }, [requested, ready, target, visible, windowed]);

  const row = (index: number, top?: number) => {
    const turn = turns[index] ?? { id: `slot-${index}`, messages: [] };
    return <HistoryRow key={turn.id} turn={turn} index={index} top={top}
      retain={retain} measure={windowed ? virtual.measureElement : undefined}>
      {turn.messages.length ? children(turn) : (
        <div className="flex items-center justify-center text-xs text-muted-foreground"
          aria-busy={!history?.failed} style={{ height: estimatedTurnHeight }}>
          {history?.failed ? "History unavailable" : "Loading earlier messages…"}
        </div>
      )}
    </HistoryRow>;
  };
  return (
    <div ref={content} className="relative min-w-0" style={windowed ? { height: virtual.getTotalSize() } : undefined}
      onFocusCapture={event => { focused.current = turnId(event.target, content.current); }}
      onBlurCapture={() => { focused.current = undefined; }}
    >
      {windowed ? items.map(item => row(item.index, item.start))
        : turns.map((_, i) => row(i))}
    </div>
  );
}
