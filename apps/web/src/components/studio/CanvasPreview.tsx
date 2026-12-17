import { createElement, useMemo, type ReactNode } from "react";
import { MarkdownMessage } from "@/components/chat/MarkdownMessage";

// Parse only inside an inert template. Rebuild basic typography and tables
// without copying attributes, styles, external resources or custom elements.
const tags = new Set(
  "h1 h2 h3 h4 h5 h6 blockquote b strong em i u small span section p br hr pre code div article aside header footer main ul ol li table thead tbody tfoot tr td th caption figure figcaption del mark details summary".split(
    " ",
  ),
);
export function CanvasPreview({ body }: { body: string }) {
  const html = useMemo(() => {
    const raw = body.trim();
    const match = /^```html\s*\n([\s\S]+)\n```$/i.exec(raw);
    if (!match && !/^<(?:!doctype html|html|main|article|section|div|h1|table)[\s>]/i.test(raw))
      return null;
    const template = document.createElement("template");
    template.innerHTML = match?.[1] ?? raw;
    function render(node: Node, index: number, depth: number): ReactNode {
      if (node.nodeType === Node.TEXT_NODE) return node.textContent;
      if (depth > 32 || node.nodeType !== Node.ELEMENT_NODE) return null;
      const tag = (node as Element).localName;
      if (["script", "style", "title", "iframe", "object", "svg", "noscript"].includes(tag))
        return null;
      return createElement(
        tags.has(tag) ? tag : "span",
        { key: index },
        ...Array.from(node.childNodes, (child, i) => render(child, i, depth + 1)),
      );
    }
    return Array.from(template.content.childNodes, (child, i) => render(child, i, 0));
  }, [body]);
  return html ? (
    <div className="space-y-3 break-words text-sm leading-relaxed [&_h1]:text-2xl [&_h2]:text-xl [&_h3]:font-bold [&_li]:ml-5 [&_ol]:list-decimal [&_ul]:list-disc [&_td]:border [&_td]:p-2 [&_th]:border [&_th]:p-2">
      <p className="text-xs text-muted-foreground">HTML reading preview · Text and layout only</p>
      {html}
    </div>
  ) : (
    <MarkdownMessage content={body} />
  );
}
