"use strict";

// Render a small Markdown subset using text nodes. Model output never becomes
// HTML, an image source or an instruction to fetch a resource.
function renderPhoneMarkdown(element, text) {
  const output = document.createDocumentFragment();
  const limit = 1500;
  let count = 0;
  function append(parent, tag, value) {
    const node = document.createElement(tag);
    if (value !== undefined) node.textContent = value;
    parent.append(node);
    count++;
    return node;
  }
  function plain() {
    const pre = document.createElement("pre");
    pre.textContent = text;
    element.replaceChildren(pre);
  }
  // Bound work on every stream update, including very long unfinished lines.
  if (text.length > 65536) return plain();
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (lines.length > 2048) return plain();

  function inline(parent, line) {
    const spans = /`([^`\n]+)`|\[([^\[\]\n]{1,256})\]\((https?:\/\/[^\s()\\<>"]{1,2048})\)|(\*\*|__|\*|_)([^*_\n]{1,2048})\4/gi;
    let start = 0;
    for (const match of line.matchAll(spans)) {
      if (count >= limit) break;
      const [raw, code, label, href, mark, content] = match;
      const end = match.index + raw.length;
      const before = line[match.index - 1] || "";
      if (mark && (content.trim() !== content || (mark.includes("_") &&
          (/\w/.test(before) || /\w/.test(line[end] || ""))))) continue;
      let url;
      if (href) {
        if (before === "!" || /[\x00-\x1f\x7f]/.test(href)) continue;
        try { url = new URL(href); } catch { continue; }
        if (url.username || url.password || !url.hostname) continue;
      }
      if (match.index > start) parent.append(line.slice(start, match.index));
      if (url) {
        const link = append(parent, "a", label);
        link.href = url.href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.referrerPolicy = "no-referrer";
      } else if (code) append(parent, "code", code);
      else append(parent, mark.length === 2 ? "strong" : "em", content);
      start = end;
    }
    if (start < line.length) parent.append(line.slice(start));
  }

  const cells = line => line.trim().replace(/^\||\|$/g, "").split("|").map(value => value.trim());
  function table(index) {
    if (!lines[index].includes("|") || !lines[index + 1]?.includes("|")) return 0;
    const header = cells(lines[index]), divider = cells(lines[index + 1]);
    if (header.length < 2 || header.length > 24 || header.length !== divider.length ||
        !divider.every(value => /^:?-{3,}:?$/.test(value))) return 0;
    const wrap = append(output, "div");
    wrap.className = "md-table";
    const grid = append(wrap, "table");
    const head = append(append(grid, "thead"), "tr");
    for (const value of header) inline(append(head, "th"), value);
    const body = append(grid, "tbody");
    let next = index + 2;
    while (count < limit && lines[next]?.includes("|")) {
      const row = cells(lines[next]);
      if (row.length !== header.length) break;
      const tr = append(body, "tr");
      for (const value of row) inline(append(tr, "td"), value);
      next++;
    }
    return next - index;
  }

  let block;
  for (let i = 0; i < lines.length && count < limit; i++) {
    const line = lines[i];
    if (!line.trim()) { block = null; continue; }
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      const start = ++i;
      while (i < lines.length && lines[i].trim() !== fence[1]) i++;
      append(append(output, "pre"), "code", lines.slice(start, i).join("\n"));
      block = null;
      continue;
    }
    const heading = /^ {0,3}(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      inline(append(output, "h" + heading[1].length), heading[2]);
      block = null;
      continue;
    }
    const rows = table(i);
    if (rows) { i += rows - 1; block = null; continue; }
    const item = /^ {0,3}(?:[-+*]|(\d{1,9})[.)])\s+(.+)$/.exec(line);
    const quote = /^ {0,3}> ?(.*)$/.exec(line);
    const tag = item ? (item[1] ? "ol" : "ul") : quote ? "blockquote" : "p";
    if (block?.localName !== tag) {
      block = append(output, tag);
      if (tag === "ol") block.start = Number(item[1]);
    }
    if (item) inline(append(block, "li"), item[2]);
    else {
      if (block.hasChildNodes()) append(block, "br");
      inline(block, quote ? quote[1] : line);
    }
  }
  if (count >= limit) return plain();
  element.replaceChildren(output);
}
