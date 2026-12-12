const status = document.querySelector("[role=status]");
const redelivered = new Map();
let renderVersion = 0;

async function render() {
  const version = ++renderVersion;
  try {
    const rows = [];
    let before;
    while (rows.length < 50) {
      // Three maximum-length excerpts with bounded source labels fit in 256 KiB,
      // even when JSON escapes each character as six bytes.
      const limit = Math.min(3, 50 - rows.length);
      const afterFirstPage = before !== undefined;
      const page = await cove.sql.query(
        `SELECT rowid, body,
          CASE WHEN length(coalesce(url, domain)) > 2048
            THEN substr(coalesce(url, domain), 1, 2048) || '…'
            ELSE coalesce(url, domain) END AS source
          FROM excerpts ${afterFirstPage ? "WHERE rowid < ?" : ""}
          ORDER BY rowid DESC LIMIT ?`,
        afterFirstPage ? [before, limit] : [limit],
      );
      if (version !== renderVersion) return;
      rows.push(...page);
      if (page.length < limit) break;
      before = page.at(-1).rowid;
    }
    document.querySelector("main").replaceChildren(...rows.map(row => {
      const article = document.createElement("article");
      const body = document.createElement("blockquote");
      body.textContent = row.body;
      const source = document.createElement("small");
      source.textContent = row.source;
      article.append(body, source);
      return article;
    }));
    status.textContent = rows.length ? "Saved excerpts" : "Choose Excerpt Shelf from Ask Cove to save a passage.";
  } catch (error) {
    if (version === renderVersion) showError(error);
  }
}

async function receive(context) {
  const s = context.browserSelection;
  if (context.surface !== "panel" || s?.format !== "cove.browser-selection/1" ||
      !cove.supports("ui.acceptBrowserSelection")) return;
  if (redelivered.has(s.id)) {
    redelivered.set(s.id, true);
    return;
  }
  try {
    for (;;) {
      redelivered.set(s.id, false);
      try {
        await cove.sql.execute("INSERT INTO excerpts(id,body,domain,url) VALUES(?,?,?,?) ON CONFLICT(id) DO NOTHING",
          [s.id, s.text, s.domain, s.url ?? null]);
        const rendered = render();
        try {
          await cove.ui.acceptBrowserSelection(s.id);
        } finally {
          await rendered;
        }
        break;
      } catch (error) {
        if (!redelivered.get(s.id)) throw error;
      }
    }
  } finally {
    redelivered.delete(s.id);
  }
}

async function start() {
  await cove.ready;
  await cove.sql.migrate([[{sql: "CREATE TABLE excerpts(id TEXT PRIMARY KEY, body TEXT NOT NULL, domain TEXT, url TEXT)"}]]);
  cove.ui.onContextChange(context => receive(context).catch(showError));
  await render();
}
function showError(error) { status.textContent = error.message; }
start().catch(showError);
