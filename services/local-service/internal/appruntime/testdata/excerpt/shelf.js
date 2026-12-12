const status = document.querySelector("[role=status]");
const redelivered = new Map();

async function render() {
  const rows = await cove.sql.query("SELECT body, domain, url FROM excerpts ORDER BY rowid DESC LIMIT 50");
  document.querySelector("main").replaceChildren(...rows.map(row => {
    const article = document.createElement("article");
    const body = document.createElement("blockquote");
    body.textContent = row.body;
    const source = document.createElement("small");
    source.textContent = row.url ?? row.domain;
    article.append(body, source);
    return article;
  }));
  status.textContent = rows.length ? "Saved excerpts" : "Choose Excerpt Shelf from Ask Cove to save a passage.";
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
        await render().catch(showError);
        await cove.ui.acceptBrowserSelection(s.id);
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
  await render();
  cove.ui.onContextChange(context => receive(context).catch(showError));
}
function showError(error) { status.textContent = error.message; }
start().catch(showError);
