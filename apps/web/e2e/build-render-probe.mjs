// Test-only Vite build. Keep counters out of the shipped application and
// collect component invocation counts without recording props or content.
import { build } from "vite";
import ts from "typescript";

const names = new Set([
  "ChatWorkspacePage", "WorkspaceHeader", "ModelSelector", "ConversationList",
  "ConversationPanel", "HistoryArticle", "ChatComposer", "LiveMessages",
  "ConversationTimeline", "ComparisonGrid", "ModelAnswerCard", "MessageMeta",
  "AssistantMessage", "MarkdownMessage",
]);
const found = new Set();
await build({ plugins: [{
  name: "cove-render-probe",
  enforce: "pre",
  transform(code, id) {
    if (!id.endsWith(".tsx") || !id.includes("/src/")) return;
    const file = ts.createSourceFile(id, code, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX);
    const edits = [];
    function visit(node) {
      const name = node.name?.text;
      if ((ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) &&
          node.body && names.has(name)) {
        const offset = node.body.getStart(file) + 1;
        edits.push({ offset, name });
        found.add(name);
      }
      ts.forEachChild(node, visit);
    }
    visit(file);
    if (!edits.length) return;
    for (const {offset, name} of edits.reverse()) {
      const counter = "globalThis.__coveRenders." + name;
      code = code.slice(0, offset) + "if(globalThis.__coveRenders)" + counter +
        "=(" + counter + "??0)+1;" + code.slice(offset);
    }
    return code;
  },
}] });
for (const name of names) if (!found.has(name)) throw new Error("Missing render probe for " + name);
