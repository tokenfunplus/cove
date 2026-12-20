import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

async function example() {
  const source = await readFile(new URL("../services/local-service/internal/appruntime/testdata/page-list/list.js", import.meta.url), "utf8");
  const rows = [];
  const list = {
    replaceChildren() { rows.length = 0; },
    append(item) { rows.push(item); },
    querySelectorAll() { return rows; },
  };
  const elements = { list, pick: {}, next: {}, more: {}, status: {} };
  const document = {
    querySelector: selector => elements[selector.slice(1)],
    createElement: () => ({ dataset: {}, toggleAttribute() {} }),
  };
  let context = {}, listener;
  function publish(status, page = 1, id = "first") {
    context = status ? { browserSession: { id, status, page, hasNext: true, added: 1 } } : {};
    listener(context);
  }
  const session = {
    id: "first",
    async pick() {
      publish("linked");
      return { domain: "example.org", anchors: ["row-1"], rows: [["Title"]] };
    },
    async close() { publish(); },
    async annotate() {},
  };
  const cove = {
    supports: () => true,
    ui: {
      getContext: () => context,
      onContextChange(fn) { listener = fn; fn(context); },
    },
    browser: { async requestSession() { publish("ready"); return session; } },
  };
  await vm.runInNewContext("(async () => {\n" + source + "\n})()", { cove, document });
  return { ...elements, rows, session, publish };
}

test("Page List releases a retained session after canceling the first pick", async () => {
  const { pick, session, rows } = await example();
  const retry = session.pick;
  session.pick = async () => null;
  await pick.onclick();
  assert.equal(pick.disabled, false);
  session.pick = retry;
  await pick.onclick();
  assert.equal(rows[0].disabled, false);
});

test("Page List restores only the linked rows of the original page after cancellation", async () => {
  const { pick, next, more, session, rows, publish } = await example();
  await pick.onclick();
  const row = rows[0];
  for (const [button, method, status] of [[next, "nextPage", "navigating"], [more, "extend", "picking"]]) {
    session[method] = async () => {
      publish(status);
      assert.equal(row.disabled, true);
      publish("linked");
      return null;
    };
    await button.onclick();
    assert.equal(rows[0], row);
    assert.equal(row.disabled, false);
  }
  publish("linked", 2);
  assert.equal(row.disabled, true);
  publish("linked", 1, "another");
  assert.equal(row.disabled, true);
});
