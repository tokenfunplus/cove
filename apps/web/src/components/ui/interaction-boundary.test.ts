import ts from "typescript";
import { expect, test } from "vitest";

const sources = import.meta.glob<string>(["../../**/*.tsx", "!../../**/*.test.tsx", "!./**", "!../../test/**"], {
  query: "?raw", import: "default", eager: true,
});

test("workspace controls use the shared UI components", () => {
  const controls = new Set("a audio button datalist details dialog input meter option progress select summary textarea video".split(" "));
  const violations: string[] = [];
  for (const [file, source] of Object.entries(sources)) {
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    function inspect(node: ts.Node) {
      if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && controls.has(node.tagName.getText(tree))) {
        const { line } = tree.getLineAndCharacterOfPosition(node.getStart(tree));
        violations.push(file + ":" + (line + 1) + " <" + node.tagName.getText(tree) + ">");
      }
      ts.forEachChild(node, inspect);
    }
    inspect(tree);
  }
  expect(Object.keys(sources).length).toBeGreaterThan(0);
  expect(violations).toEqual([]);
});

const runtime = import.meta.glob<string>(["../../**/*.{ts,tsx}", "!../../**/*.test.*", "!../../test/**"], {
  query: "?raw", import: "default", eager: true,
});

test("browser prompts never bypass the Cove dialog layer", () => {
  const violations: string[] = [];
  for (const [file, source] of Object.entries(runtime)) {
    if (!/\b(?:alert|confirm|prompt)\s*\(/.test(source)) continue;
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true,
      file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    function inspect(node: ts.Node) {
      if (ts.isCallExpression(node) && /^(?:(?:window|globalThis)\.)?(?:alert|prompt|confirm)$/.test(node.expression.getText(tree))) {
        violations.push(file + ":" + (tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1));
      }
      ts.forEachChild(node, inspect);
    }
    inspect(tree);
  }
  expect(violations).toEqual([]);
});
