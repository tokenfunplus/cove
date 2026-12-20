import type { Conversation } from "@cove/api-contract";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

type Rows = {
  rows: Conversation[];
  selected?: string;
  children: (row: Conversation) => ReactNode;
};

// Groups can collapse and have variable heights (matches, debates and mobile
// rows). Observe relative to the actual nav instead of assuming a row height.
function Segment({ rows, selected, children }: Rows) {
  const element = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [focused, setFocused] = useState(false);
  const height = useRef(rows.length * 44);
  const mounted = visible || focused || rows.some(row => row.id === selected);
  useLayoutEffect(() => {
    const node = element.current!;
    const observer = new IntersectionObserver(entries => {
      const entry = entries.at(-1);
      if (entry) setVisible(entry.isIntersecting);
    }, { root: node.closest("nav"), rootMargin: "480px 0px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!mounted) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.height > 0) height.current = entry.contentRect.height;
    });
    observer.observe(element.current!);
    return () => observer.disconnect();
  }, [mounted]);
  return (
    <div ref={element} style={mounted ? undefined : { height: height.current }}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
      {mounted && rows.map(children)}
    </div>
  );
}

export function ConversationWindow({ rows, selected, children }: Rows) {
  const [expanded, setExpanded] = useState(false);
  if (rows.length <= 40 || typeof IntersectionObserver === "undefined") return <>{rows.map(children)}</>;
  return <>
    <Button variant="ghost" size="xs" onClick={() => setExpanded(!expanded)} type="button">
      {expanded ? "Window this list" : "Show all loaded chats"}
    </Button>
    {expanded ? rows.map(children) : Array.from({ length: Math.ceil(rows.length / 16) }, (_, index) =>
      <Segment key={index} rows={rows.slice(index * 16, index * 16 + 16)} selected={selected}>
        {children}
      </Segment>)}
  </>;
}
