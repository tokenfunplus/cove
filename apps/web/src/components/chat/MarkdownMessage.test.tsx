// @vitest-environment jsdom

import * as clipboard from "@/lib/clipboard";
import { MarkdownMessage } from "@/components/chat/MarkdownMessage";
import { renderToStaticMarkup } from "react-dom/server";
import { render, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { afterEach, beforeAll, expect, test, vi } from "vitest";

// Exercise the first local module load before the synchronous stream fixtures.
beforeAll(async () => {
  const { container, unmount } = render(<MarkdownMessage content="$x$" />);
  await waitFor(() => expect(container.querySelector(".katex")).toBeTruthy());
  unmount();
});
afterEach(cleanup);

test("assistant messages render basic Markdown without raw HTML or remote images", () => {
  const markup = renderToStaticMarkup(
    <MarkdownMessage
      content={
        '## Heading\n\n**bold** and `code`\n\n<script>alert("x")</script>\n\n![remote image](https://example.com/image.png)'
      }
    />,
  );

  expect(markup).toContain("<h2>Heading</h2>");
  expect(markup).toContain("<strong>bold</strong>");
  expect(markup).toContain("<code>code</code>");
  expect(markup).not.toContain("<script>");
  expect(markup).not.toContain("<img");
  expect(markup).toContain("remote image");
});

test("quotes keep paragraph breaks, inline Markdown, and escaped HTML", () => {
  const { container } = render(<MarkdownMessage content={[
    "From the report:",
    "> **Note** $x_i$",
    ">",
    "> [Link](javascript:alert) <script>example</script>",
    "Outside.",
  ].join("\n")} />);
  expect(container.querySelectorAll("blockquote p")).toHaveLength(2);
  expect(container.querySelector("blockquote strong")?.textContent).toBe("Note");
  expect(container.querySelector("blockquote .katex")).toBeTruthy();
  expect(container.querySelector("blockquote p:last-child")?.textContent).toBe("Link <script>example</script>");
  expect(container.querySelector("blockquote + p")?.textContent).toBe("Outside.");
  expect(container.querySelector("a, script")).toBeNull();
});

test("tables support alignment, literal pipes, links and math without fetching images", () => {
  const { container, getByRole } = render(<MarkdownMessage content={[
    "Results",
    "| Name | Status | Score |",
    "| :--- | :---: | ---: |",
    "| **A\\|B** | `ok|done` | $|x|$ |",
    "[Source](https://example.com/a|b) | ![Alt](https://example.com/image) | 0",
    "",
    "## Notes",
  ].join("\n")} />);
  expect(getByRole("region", { name: "Table" }).tabIndex).toBe(0);
  expect(getByRole("columnheader", { name: "Score" }).className).toBe("text-end");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(2);
  expect(container.querySelector("td strong")?.textContent).toBe("A|B");
  expect(container.querySelector("td.text-center code")?.textContent).toBe("ok|done");
  expect(container.querySelector("td.text-end .katex")).toBeTruthy();
  expect(container.querySelector("td a")?.getAttribute("href")).toBe("https://example.com/a|b");
  expect(container.querySelector("img")).toBeNull();
  expect(container.querySelector("h2")?.textContent).toBe("Notes");
});

test("streamed tables keep incomplete rows visible and leave fenced Markdown literal", () => {
  const prefix = "A | B\n--- | ---\n";
  const { container, rerender } = render(<MarkdownMessage content={prefix + "| One"} />);
  expect(container.querySelector("p")?.textContent).toBe("| One");
  rerender(<MarkdownMessage content={prefix + "| One | Two |\n~~~md | example\n" + prefix + "> quote\n~~~"} />);
  expect(container.querySelectorAll("td")).toHaveLength(2);
  expect(container.querySelector("code")?.textContent).toBe(prefix + "> quote");
  expect(container.querySelector("blockquote")).toBeNull();
  rerender(<MarkdownMessage content="A | B\n--- | not a divider" />);
  expect(container.querySelector("table")).toBeNull();
});

test.each([
  [String.raw`$E = mc^2$`, "inline"],
  [String.raw`\(\rho_i + u_j^2\)`, "inline"],
  [String.raw`$$\frac{\partial \rho}{\partial t} + \nabla \cdot (\rho \mathbf{u}) = 0$$`, "display"],
  [String.raw`\[\boldsymbol{\tau} = \mu\left(\nabla \mathbf{u} + (\nabla \mathbf{u})^T\right)\]`, "display"],
  [String.raw`$$
\begin{aligned}
a_i &= \frac{1}{2} \\
b_j &= \begin{pmatrix} 1 & 2 \\ 3 & 4 \end{pmatrix}
\end{aligned}
$$`, "display"],
])("typesets %s with accessible local math output", (content, kind) => {
  const { container } = render(<MarkdownMessage content={content} />);
  const formula = container.querySelector(`[data-math="${kind}"]`)!;
  expect(formula.querySelector(".katex")).toBeTruthy();
  expect(formula.querySelector("math annotation")?.textContent).toBe(content.replace(/^(?:\$\$?|\\[([])|(?:\$\$?|\\[)\]])$/g, ""));
  expect(formula.querySelector(".katex-html")?.getAttribute("aria-hidden")).toBe("true");
  expect(formula.hasAttribute("data-math-source")).toBe(false);
  expect(container.querySelector("em, strong")).toBeNull();
});

test("math does not consume Markdown, source text, or delimiters used as currency and code", () => {
  const literal = String.raw`Prices: $5, $10.50, and $20; $10-$30; US$50. Escapes: \$x\$ and \\(y\\) and \\[z\\].`;
  const { container } = render(<MarkdownMessage content={[
    literal,
    "`$x_i$` and ``\\(a_`b\\)``",
    "```latex\n$$x_i$$\n\\[y_j\\]\n```",
    "~~~text\n$z$\n~~~",
    "    ~~~latex\n    $$q_i$$\n    ~~~",
    "## Heading with $x_i$",
    "- **Identity $a*b_c$** and _emphasis_",
    "1. Safe [reference](https://example.com/$5) and [unsafe](javascript:alert).",
    "![Image $z$](https://example.com/remote.png)",
    "\u5BC6\u5EA6 \\(\\rho\\), and $E=mc^2$.",
  ].join("\n\n")} />);
  expect(container.querySelector("p")?.textContent).toBe(literal);
  expect(Array.from(container.querySelectorAll("code"), node => node.textContent)).toEqual([
    "$x_i$", "\\(a_`b\\)", "$$x_i$$\n\\[y_j\\]", "$z$", "    $$q_i$$",
  ]);
  expect(container.querySelectorAll("[data-math]")).toHaveLength(4);
  expect(container.querySelector("h2 .katex")).toBeTruthy();
  expect(container.querySelector("li strong .katex")).toBeTruthy();
  expect(container.querySelector("li em")?.textContent).toBe("emphasis");
  expect(container.querySelector("a")?.getAttribute("href")).toBe("https://example.com/$5");
  expect(container.querySelectorAll("a")).toHaveLength(1);
  expect(container.querySelector("img, script")).toBeNull();
  expect(container.textContent).not.toContain("\uE000COVE");
});

test.each(["$", "$$", "\\(", "\\["])("keeps incomplete %s source readable until the stream closes it", (open) => {
  const close = open === "\\(" ? "\\)" : open === "\\[" ? "\\]" : open;
  const formula = `${open}\\frac{a_i}{b_j}${close}`;
  const { container, rerender } = render(<MarkdownMessage content="" />);
  for (let length = 1; length <= formula.length; length += 1) {
    const prefix = formula.slice(0, length);
    rerender(<MarkdownMessage content={`Before.\n\n${prefix}\n\n## Following heading\n\nStill **readable**.`} />);
    expect(container.querySelector("h2")?.textContent).toBe("Following heading");
    expect(container.querySelector("strong")?.textContent).toBe("readable");
    expect(container.querySelector("em")).toBeNull();
    if (length === formula.length) expect(container.querySelectorAll(".katex")).toHaveLength(1);
    else expect(container.querySelector(".katex")).toBeNull();
  }
});

test.each([
  String.raw`$\frac{a}{b$`,
  String.raw`$$\unknownCoveCommand{x}$$`,
  String.raw`\[\href{javascript:alert(1)}{click}\]`,
  String.raw`$\includegraphics{https://example.com/private.png}$`,
  String.raw`$\htmlStyle{position:fixed}{x}$`,
  String.raw`$\def\a{\a}\a$`,
  `$${"a".repeat(16_001)}$`,
])("falls back to escaped source for malformed, unsupported, or bounded math", (content) => {
  const { container } = render(<MarkdownMessage content={content} />);
  expect(container.textContent).toBe(content);
  expect(container.querySelector(".katex, img, a, script, [style]")).toBeNull();
});

test("untrusted formula text and macro definitions cannot affect other formulas", () => {
  const { container } = render(<MarkdownMessage content={String.raw`$\unsupported{<img src=x onerror=alert(1)>}$ and $\gdef\coveMacro{secret}x$ and $\coveMacro$`} />);
  expect(container.querySelector("img")).toBeNull();
  expect(container.querySelectorAll(".katex")).toHaveLength(1);
  expect(container.querySelectorAll("[data-math-source]")).toHaveLength(2);
  expect(container.textContent).toContain(String.raw`$\coveMacro$`);
});

test("TeX comments, escaped closing dollars, and user text resembling placeholders remain intact", () => {
  const { container } = render(<MarkdownMessage content={"\uE000COVE0\uE001\n\n" + String.raw`$a + \$5$**bold**$b_i$

$$
x % $$ is a TeX comment, not a closing delimiter.

+ y
$$`} />);
  expect(container.querySelectorAll(".katex")).toHaveLength(3);
  expect(container.querySelector("strong")?.textContent).toBe("bold");
  expect(container.textContent).toContain("\uE000COVE0\uE001");
  expect(container.querySelector("[data-math-source]")).toBeNull();
});


test.each([
  "\\`$x$\\`",
  '`unmatched\n\n`$x$` then `',
])("code spans restore formula source when Markdown parsers disagree: %s", content => {
  const { container } = render(<MarkdownMessage content={content.replaceAll("\\n", "\n")} />);
  expect(container.querySelector("code")?.textContent).toContain("$x$");
  expect(container.textContent).not.toContain("\uE000COVE");
});

test("a lone dollar leaves following prose, emphasis and links as Markdown", () => {
  const { container } = render(<MarkdownMessage content="Set $HOME to **path** and [docs](https://example.com/docs) first." />);
  expect(container.textContent).toBe("Set $HOME to path and docs first.");
  expect(container.querySelector("strong")?.textContent).toBe("path");
  expect(container.querySelector("a")?.getAttribute("href")).toBe("https://example.com/docs");
  expect(container.querySelector("[data-math]")).toBeNull();
});


test("single-dollar source becomes math once its closing delimiter arrives", () => {
  const { container, rerender } = render(<MarkdownMessage content="$x_i" />);
  expect(container.textContent).toBe("$x_i");
  expect(container.querySelector(".katex")).toBeNull();
  rerender(<MarkdownMessage content="$x_i$" />);
  expect(container.querySelector(".katex")).toBeTruthy();
});

test("keeps display math and the following text in one quote", () => {
  const { container } = render(<MarkdownMessage content={"> $$x_i$$\n> Next."} />);
  expect(container.querySelectorAll("blockquote")).toHaveLength(1);
  expect(container.querySelector("blockquote [data-math=display]")).toBeTruthy();
  expect(container.querySelector("blockquote")?.textContent).toContain("Next.");
});

test("display math can expose a quote marker after the parent has processed inline math", () => {
  const { container } = render(<MarkdownMessage content={"\\[x\\] > $y$ and $z_i$"} />);
  expect(container.querySelector("[data-math=display] annotation")?.textContent).toBe("x");
  const formulas = container.querySelectorAll("blockquote math annotation");
  expect(Array.from(formulas, node => node.textContent)).toEqual(["y", "z_i"]);
  expect(container.textContent).not.toContain("\uE000COVE");
});

test.each(["", "  ", "\u00a0"])("quoted math works with prefix %j and leaves outside text alone", prefix => {
  const { container } = render(<MarkdownMessage content={[
    ...["> Proof:", "> \\[", "> x_i + y_i", "> \\]", "> **Done**. $z$"].map(line => prefix + line),
    "Outside.",
  ].join("\n")} />);
  expect(container.querySelector("blockquote [data-math=display] annotation")?.textContent).toBe("\nx_i + y_i\n");
  expect(container.querySelector("blockquote [data-math=inline] annotation")?.textContent).toBe("z");
  expect(container.querySelector("blockquote strong")?.textContent).toBe("Done");
  expect(container.querySelector("blockquote + p")?.textContent).toBe("Outside.");
  expect(container.textContent).not.toContain("\uE000COVE");
});

test("keeps paths with a trailing backslash in an inline code table cell", () => {
  const { container } = render(<MarkdownMessage content={"Path | Status\n--- | ---\n`C:\\` | ready"} />);
  expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(container.querySelector("td code")?.textContent).toBe("C:\\");
});

test("a completed Mermaid fence offers a diagram and preserves the source", async () => {
  const source = "flowchart LR\nA --> B";
  const content = "~~~mermaid\n" + source;
  const { container, rerender, findByRole } = render(<MarkdownMessage content={content} streaming />);
  expect(container.querySelector("code")?.textContent).toBe(source);
  rerender(<MarkdownMessage content={content + "\n~~~"} streaming />);
  const frame = container.querySelector("iframe")!;
  expect(frame.getAttribute("aria-hidden")).toBe("true");
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
  const send = vi.spyOn(frame.contentWindow!, "postMessage");
  fireEvent.load(frame);
  expect(send).toHaveBeenCalledWith({ content: source, theme: "light" }, "*");
  reportHeight(frame, 600);
  expect(await findByRole("img", { name: "Mermaid diagram" })).toBe(frame);
  expect(frame.height).toBe("480");
  fireEvent.click(container.querySelector("button")!);
  expect(container.querySelector("code")?.textContent).toBe(source);
  expect(frame.hidden).toBe(true);
  const copy = vi.spyOn(clipboard, "copyText").mockResolvedValue(true);
  try {
    fireEvent.click(container.querySelector('button[aria-label="Copy code"]')!);
    await waitFor(() => expect(copy).toHaveBeenCalledWith(source));
  } finally {
    copy.mockRestore();
  }
});

function reportHeight(frame: HTMLIFrameElement, diagramHeight: number) {
  fireEvent.load(frame);
  fireEvent(window, new MessageEvent("message", {
    source: frame.contentWindow, origin: "null", data: { diagramHeight },
  }));
}

test("diagram errors and oversized blocks keep readable source", () => {
  const content = "```mermaid\ninvalid\n```\n\nAfter";
  const { container, rerender } = render(<MarkdownMessage content={content} />);
  reportHeight(container.querySelector("iframe")!, 0);
  expect(container.querySelector("iframe")).toBeNull();
  expect(container.querySelector("code")?.textContent).toBe("invalid");
  expect(container.querySelector("p")?.textContent).toBe("After");
  rerender(<MarkdownMessage content={content.replace("invalid", "x".repeat(12_001))} />);
  expect(container.querySelector("iframe")).toBeNull();
  expect(container.querySelector("code")?.textContent).toHaveLength(12_001);
});

test("theme changes request a fresh sequence diagram", async () => {
  const content = "~~~mermaid\nsequenceDiagram\nA->>B: Hello\n~~~";
  const { container } = render(<MarkdownMessage content={content} />);
  const frame = container.querySelector("iframe")!;
  reportHeight(frame, 180);
  document.documentElement.dataset.theme = "dark";
  try {
    await waitFor(() => expect(container.querySelector("iframe")).not.toBe(frame));
    const next = container.querySelector("iframe")!;
    const send = vi.spyOn(next.contentWindow!, "postMessage");
    fireEvent.load(next);
    expect(send).toHaveBeenCalledWith({ content: "sequenceDiagram\nA->>B: Hello", theme: "dark" }, "*");
  } finally {
    delete document.documentElement.dataset.theme;
  }
});
