import { TextLink } from "@/components/ui/text-link";
import { Button } from "@/components/ui/button";
import { MermaidBlock } from "@/components/chat/MermaidBlock";
import { CodeBlock } from "@/components/chat/CodeBlock";
import { messagesStyles } from "@/styles/messages";
import { cn } from "@/lib/utils";
import { memo, useMemo, type ReactNode } from "react";
import { MathFormula } from "@/components/chat/MathFormula";
import { protectMarkdownMath, quoteMarker } from "@/lib/chat/markdown-math";
import { tableHeader, tableRow } from "@/lib/chat/markdown-table";
import {
  useSourceNavigation,
  type SourceNavigation,
} from "@/components/chat/SourceDocuments";

// Keep one bounded-by-the-message cache per mounted reply. On retries or
// edits the prefix check discards the old boundaries, even at equal length.
export function createStreamingChunks() {
  let previous = "";
  let start = 0;
  let sealed: string[] = [];
  return (content: string) => {
    const text = content.replace(/\r\n?/g, "\n");
    if (!text.startsWith(previous)) {
      sealed = [];
      start = 0;
      previous = "";
    }
    const first = text.indexOf("\n\n", Math.max(start + 512, previous.length - 1));
    previous = text;
    if (first >= 0) {
      const base = start;
      const ranges: [number, number][] = [];
      const tail = text.slice(base);
      if (/[\x60~$\\]/.test(tail)) {
        protectMarkdownMath(tail, {
          skipQuotes: true,
          protect: (from, to) => ranges.push([base + from, base + to]),
        });
      }
      let range = 0;
      for (let end = first; end >= 0;) {
        while (range < ranges.length && ranges[range][1] <= end) range++;
        if (range < ranges.length && ranges[range][0] <= end) {
          const after = ranges[range][1];
          if (!Number.isFinite(after)) break;
          end = text.indexOf("\n\n", after);
          continue;
        }
        sealed.push(text.slice(start, end));
        start = end + 2;
        end = text.indexOf("\n\n", start + 512);
      }
    }
    return [...sealed, text.slice(start)];
  };
}

export function streamingChunks(text: string) {
  return createStreamingChunks()(text);
}

const StreamingBlocks = memo(function StreamingBlocks({
  text, navigation,
}: { text:string; navigation: SourceNavigation }) {
  return <>{renderMarkdownBlocks(text, navigation)}</>;
});

export const MarkdownMessage = memo(function MarkdownMessage({
  content,
  streaming = false,
}: {
  content: string;
  streaming?: boolean;
}) {
  const navigation = useSourceNavigation();
  const chunks = useMemo(createStreamingChunks, [streaming]);
  return (
    <div
      className={cn(
        messagesStyles.message_body,
        messagesStyles.message_markdown,
      )}
    >
      {streaming && content.length > 512
        ? chunks(content).map((text,index) => (
            <StreamingBlocks key={index} text={text} navigation={navigation}/>
          ))
        : renderMarkdownBlocks(content.replace(/\r\n?/g, "\n"), navigation)}
    </div>
  );
});

function startsBlock(line: string) {
  return quoteMarker.test(line) || /^(?:#{1,3}\s+|\s*(?:[-*]\s+|\d+\.\s+)|[ \t]*(?:`{3,}|~{3,}))/.test(line);
}

function renderMarkdownBlocks(
  content: string,
  navigation: SourceNavigation,
  inQuote = false,
): ReactNode[] {
  const math = protectMarkdownMath(content, { skipQuotes: !inQuote });
  const lines = math.text.split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (line.trim() === "") {
      index += 1;
      continue;
    }
    const formula = math.expressions.get(line.trim());
    if (formula?.display) {
      blocks.push(<MathFormula key={`math-${blocks.length}`} {...formula} />);
      index += 1;
      continue;
    }
    const fence = line.match(/^[ \t]*(`{3,}|~{3,})(.*)$/);
    if (fence) {
      const language = fence[2].trim().split(/\s+/)[0] ?? "";
      const closingFence = new RegExp(`^[ \\t]*${fence[1][0]}{${fence[1].length},}[ \\t]*$`);
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !closingFence.test(lines[index] ?? "")) {
        code.push(lines[index] ?? "");
        index += 1;
      }
      const closed = index < lines.length;
      if (closed) index += 1;
      const Block = closed && language.toLowerCase() === "mermaid" ? MermaidBlock : CodeBlock;
      blocks.push(
        <Block
          key={`code-${blocks.length}`}
          content={code.join("\n")}
          language={language}
        />,
      );
      continue;
    }
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      const Heading = `h${heading[1].length}` as "h1" | "h2" | "h3";
      blocks.push(
        <Heading key={`heading-${blocks.length}`}>
          {renderInline(heading[2], navigation, math)}
        </Heading>,
      );
      index += 1;
      continue;
    }
    if (!inQuote && quoteMarker.test(line)) {
      const quote: string[] = [];
      while (index < lines.length && quoteMarker.test(lines[index])) {
        quote.push(lines[index++].replace(quoteMarker, ""));
      }
      // Display math can move a mid-line quote marker to the start of a line.
      const source = math.restore(quote.join("\n"));
      blocks.push(
        <blockquote key={`quote-${blocks.length}`} className={messagesStyles.markdownQuote}>
          {renderMarkdownBlocks(source, navigation, true)}
        </blockquote>,
      );
      continue;
    }
    const table = tableHeader(lines[index], lines[index + 1]);
    if (table) {
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length && !startsBlock(lines[index])) {
        const row = tableRow(lines[index]);
        // Leave partial streamed rows and mismatched input visible as text.
        if (!row || row.length !== table.headers.length) break;
        rows.push(row);
        index += 1;
      }
      blocks.push(
        <div key={`table-${blocks.length}`} className={messagesStyles.markdownTable}
          role="region" aria-label="Table" tabIndex={0}>
          <table>
            <thead>
              <tr>{table.headers.map((text, column) => (
                <th key={column} scope="col" className={table.align[column]}>
                  {renderInline(text, navigation, math)}
                </th>
              ))}</tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i}>{row.map((text, column) => (
                  <td key={column} className={table.align[column]}>
                    {renderInline(text, navigation, math)}
                  </td>
                ))}</tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const items: ReactNode[] = [];
      while (index < lines.length && /^\s*[-*]\s+/.test(lines[index] ?? "")) {
        items.push(
          <li key={`item-${items.length}`}>
            {renderInline(
              (lines[index] ?? "").replace(/^\s*[-*]\s+/, ""),
              navigation,
              math,
            )}
          </li>,
        );
        index += 1;
      }
      blocks.push(<ul key={`list-${blocks.length}`}>{items}</ul>);
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: ReactNode[] = [];
      while (index < lines.length && /^\s*\d+\.\s+/.test(lines[index] ?? "")) {
        items.push(
          <li key={`item-${items.length}`}>
            {renderInline(
              (lines[index] ?? "").replace(/^\s*\d+\.\s+/, ""),
              navigation,
              math,
            )}
          </li>,
        );
        index += 1;
      }
      blocks.push(<ol key={`list-${blocks.length}`}>{items}</ol>);
      continue;
    }
    const paragraph: string[] = [line];
    index += 1;
    while (
      index < lines.length &&
      lines[index]?.trim() !== "" &&
      !startsBlock(lines[index]) &&
      !tableHeader(lines[index], lines[index + 1])
    ) {
      paragraph.push(lines[index] ?? "");
      index += 1;
    }
    blocks.push(
      <p key={`paragraph-${blocks.length}`}>
        {renderInline(paragraph.join("\n"), navigation, math)}
      </p>,
    );
  }
  return blocks;
}

function renderInline(
  text: string,
  navigation: SourceNavigation,
  math: ReturnType<typeof protectMarkdownMath>,
): ReactNode[] {
  function renderText(value: string) {
    const parts: ReactNode[] = [];
    let copied = 0;
    math.pattern.lastIndex = 0;
    let token: RegExpExecArray | null;
    while ((token = math.pattern.exec(value))) {
      parts.push(value.slice(copied, token.index));
      const formula = math.expressions.get(token[0]);
      if (formula) parts.push(<MathFormula key={token[0]} {...formula} />);
      copied = math.pattern.lastIndex;
    }
    parts.push(value.slice(copied));
    return parts;
  }
  const nodes: ReactNode[] = [];
  const pattern =
    /!\[([^\]]*)\]\(([^)\s]+)\)|\[([^\]]+)\]\(([^)\s]+)\)|(?<!`)(`+)(?!`)([\s\S]+?)(?<!`)\5(?!`)|\*\*(.+?)\*\*|__(.+?)__|\*([^*]+)\*|_([^_]+)_/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(...renderText(text.slice(lastIndex, match.index)));
    }
    const key = `inline-${nodes.length}`;
    if (match[1] !== undefined) {
      nodes.push(
        <span className="markdown-image-alt" key={key}>
          {match[1]}
        </span>,
      );
    } else if (match[3] !== undefined) {
      const openSource = navigation.resolve(match[4] ?? "");
      if (openSource) {
        nodes.push(
          <Button variant="plain" size="none"
            type="button"
            className="cursor-pointer text-primary underline underline-offset-2"
            key={key}
            onClick={openSource}
          >
            {renderText(match[3])}
          </Button>,
        );
        lastIndex = pattern.lastIndex;
        continue;
      }
      const href = safeMarkdownHref(match[4]);
      nodes.push(
        href ? (
          <TextLink href={href} key={key} rel="noreferrer" target="_blank">
            {renderText(match[3])}
          </TextLink>
        ) : (
          <span key={key}>{renderText(match[3])}</span>
        ),
      );
    } else if (match[5] !== undefined) {
      nodes.push(<code key={key}>{math.restore(match[6])}</code>);
    } else if (match[7] !== undefined || match[8] !== undefined) {
      nodes.push(<strong key={key}>{renderText(match[7] ?? match[8])}</strong>);
    } else {
      nodes.push(<em key={key}>{renderText(match[9] ?? match[10])}</em>);
    }
    lastIndex = pattern.lastIndex;
  }
  if (lastIndex < text.length) {
    nodes.push(...renderText(text.slice(lastIndex)));
  }
  return nodes;
}

function safeMarkdownHref(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  return /^(?:https?:\/\/|\/|#)/i.test(value) ? value : undefined;
}
