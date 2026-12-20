import { memo, useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useLiveFrame, type LiveStream } from "@/hooks/chat/use-live-stream";
import type { LiveTurn } from "@/lib/chat/live-turn";
import { historyPageSize } from "@/api/hooks/useHistoryPages";
import { Popover } from "radix-ui";
import { ArrowUpRight, Bookmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTimelineBookmarks } from "@/hooks/chat/use-timeline-bookmarks";
import { useCommittedEvent } from "@/hooks/use-committed-event";
import type { TimelineEntry } from "@/lib/chat/timeline";
import { englishConversationCopy, type ApplicationCopy } from "@/messages";
import { timelineStyles as styles } from "@/styles/timeline";

export const ConversationTimeline = memo(function ConversationTimeline({
  conversationId,
  total,
  entries: saved,
  timeline,
  liveStream,
  scrollRef,
  onNavigate,
  onPreview,
  copy = englishConversationCopy,
}: {
  conversationId: string;
  entries: TimelineEntry[];
  timeline?: (frame: LiveTurn) => TimelineEntry[];
  liveStream?: LiveStream;
  total?: number;
  scrollRef: RefObject<HTMLDivElement | null>;
  onPreview?: (index: number) => void;
  onNavigate: (id: string) => void;
  copy?: ApplicationCopy;
}) {
  const [activeId, setActiveId] = useState<string>();
  const [previewId, setPreviewId] = useState<string>();
  const frame = useLiveFrame(previewId && previewId === liveStream?.getStatus()?.userMessageId ? liveStream : undefined);
  const entries = frame && timeline ? timeline(frame) : saved;
  // A brief pass across the rail must not fetch every page on the way.
  const previewIndex = previewId ? entries.findIndex(entry => entry.id === previewId && entry.unloaded) : -1;
  useEffect(() => {
    if (previewIndex < 0 || !onPreview) return;
    const timer = setTimeout(() => onPreview(previewIndex), 180);
    return () => clearTimeout(timer);
  }, [onPreview, previewIndex]);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const railRef = useRef<HTMLElement>(null);
  const { bookmarkedIds, toggleBookmark, sessionOnly } =
    useTimelineBookmarks(conversationId);
  // Content changes refresh positions, without attaching a new scroll listener per streamed token.
  const anchorIds = entries.map((entry) => entry.id).join("\n");

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const anchors = [
        ...container.querySelectorAll<HTMLElement>("[data-timeline-anchor]"),
      ];
      const readingLine = container.getBoundingClientRect().top +
        Math.min(100, container.clientHeight * 0.2);
      let current = anchors[0];
      for (const anchor of anchors) {
        if (anchor.getBoundingClientRect().top > readingLine) break;
        current = anchor;
      }
      setActiveId(current?.dataset.timelineAnchor);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    container.addEventListener("scroll", schedule, { passive: true });
    const observer = new ResizeObserver(schedule);
    const observeContent = () => {
      observer.disconnect();
      observer.observe(container);
      for (const child of container.children) observer.observe(child);
      schedule();
    };
    // A Live Turn can become a saved message without changing its timeline id.
    const mutations = new MutationObserver(observeContent);
    mutations.observe(container, { childList: true });
    observeContent();
    schedule();
    return () => {
      container.removeEventListener("scroll", schedule);
      observer.disconnect();
      mutations.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [conversationId, anchorIds, scrollRef]);

  useEffect(() => {
    const marker = railRef.current?.querySelector<HTMLElement>('[aria-current="location"]');
    const list = marker?.parentElement;
    if (marker && list) {
      // Only move the rail's own scrollport; never scroll the conversation on a hover.
      if (marker.offsetTop < list.scrollTop) list.scrollTop = marker.offsetTop;
      else if (marker.offsetTop + marker.offsetHeight > list.scrollTop + list.clientHeight)
        list.scrollTop = marker.offsetTop + marker.offsetHeight - list.clientHeight;
    }
  }, [activeId, anchorIds]);

  useEffect(() => () => clearTimeout(closeTimer.current), []);
  const keepPreview = useCallback(() => clearTimeout(closeTimer.current), []);
  const closePreview = useCallback(() => {
    keepPreview();
    closeTimer.current = setTimeout(() => setPreviewId(undefined), 180);
  }, [keepPreview]);
  const bookmark = useCommittedEvent(toggleBookmark);

  if (!entries.length) return null;
  const active = entries.find(e => e.id === activeId) ?? entries.at(-1)!;
  const count = total ? Math.max(total, (entries.at(-1)?.position ?? 0) + 1) : entries.length;
  const start = total ? Math.max(0, Math.min(count - historyPageSize, (active.position ?? count - 1) - historyPageSize / 2)) : 0;
  const visible = total ? entries.filter(e => e.position! >= start && e.position! < start + historyPageSize) : entries;
  return (
    <nav
      ref={railRef}
      className={styles.rail}
      aria-label={copy.conversationTimeline}
      data-total-turns={count}
      data-timeline-conversation={conversationId}
      onPointerEnter={keepPreview}
      onPointerLeave={closePreview}
    >
      <div className={styles.markers}>
        {visible.map((entry, index) => (
          <TimelineMarker
            key={entry.id}
            entry={entry}
            index={entry.position ?? index}
            active={activeId === entry.id}
            open={previewId === entry.id}
            saved={bookmarkedIds.has(entry.id)}
            sessionOnly={sessionOnly}
            toggleBookmark={bookmark}
            onNavigate={onNavigate}
            setPreviewId={setPreviewId}
            keepPreview={keepPreview}
            closePreview={closePreview}
            railRef={railRef}
            copy={copy}
          />
        ))}
      </div>
    </nav>
  );
});

const TimelineMarker = memo(function TimelineMarker({
  entry, index, active, open, saved, sessionOnly, toggleBookmark, onNavigate,
  setPreviewId, keepPreview, closePreview, railRef, copy,
}: {
  entry: TimelineEntry;
  index: number;
  active: boolean;
  open: boolean;
  saved: boolean;
  sessionOnly: boolean;
  toggleBookmark: (id: string) => void;
  onNavigate: (id: string) => void;
  setPreviewId: (id: string | undefined) => void;
  keepPreview: () => void;
  closePreview: () => void;
  railRef: RefObject<HTMLElement | null>;
  copy: ApplicationCopy;
}) {
  return (
    <Popover.Root
      open={open}
      onOpenChange={(open) => setPreviewId(open ? entry.id : undefined)}
    >
      <Popover.Trigger asChild>
        <Button variant="plain" size="none"
          type="button"
          className={styles.marker}
          data-timeline-marker={entry.id}
          aria-label={`${copy.timelineTurn} ${index + 1}: ${entry.title || copy.you}${saved ? ` (${copy.bookmarked})` : ""}`}
          aria-current={active ? "location" : undefined}
          onPointerEnter={() => { keepPreview(); setPreviewId(entry.id); }}
          onFocus={() => { keepPreview(); setPreviewId(entry.id); }}
          onBlur={closePreview}
          onClick={(event) => {
            event.preventDefault();
            keepPreview();
            setPreviewId(entry.id);
            onNavigate(entry.id);
          }}
        >
          <span aria-hidden="true" className={styles.line} data-chapter={entry.chapter} data-active={active} data-bookmarked={saved} />
          {saved && <span aria-hidden="true" className={styles.saved} />}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className={styles.preview}
          side="left"
          sideOffset={6}
          collisionPadding={12}
          aria-label={`${copy.timelinePreview} ${index + 1}`}
          data-timeline-preview={entry.id}
          onPointerEnter={keepPreview}
          onPointerLeave={closePreview}
          onFocusCapture={keepPreview}
          onBlur={closePreview}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => {
            event.preventDefault();
            const marker = railRef.current?.querySelector<HTMLButtonElement>(`[data-timeline-marker][aria-expanded="true"]`);
            marker?.focus({ preventScroll: true });
            keepPreview();
            setPreviewId(undefined);
          }}
        >
          {entry.chapter&&<p className="mb-1 text-xs font-medium text-primary">Chapter {entry.chapter}</p>}
          <div className={styles.previewHeader}>
            <h3 className={styles.title}>{entry.title || copy.you}</h3>
            <Button
              type="button" variant="ghost" className={styles.bookmark}
              aria-label={saved ? copy.removeBookmark : copy.saveBookmark}
              aria-pressed={saved}
              onClick={() => toggleBookmark(entry.id)}
            >
              <Bookmark aria-hidden="true" fill={saved ? "currentColor" : "none"} />
            </Button>
          </div>
          <p className={styles.excerpt}>{entry.unloaded ? "Open this turn to read the answer." : entry.excerpt || copy.timelineNoResponse}</p>
          <div className={styles.foot}>
            <span role="status">{sessionOnly ? copy.bookmarkSessionOnly : saved ? copy.bookmarked : `${copy.timelineTurn} ${index + 1}`}</span>
            <Button type="button" variant="ghost" className={styles.jump} onClick={() => onNavigate(entry.id)}>
              {copy.timelineJump}<ArrowUpRight aria-hidden="true" />
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
});
