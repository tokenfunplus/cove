const list = document.querySelector("#list");
const pick = document.querySelector("#pick");
const status = document.querySelector("#status");
const next = document.querySelector("#next");
const more = document.querySelector("#more");
let link, receiving, displayedPage;
let busy = false;
function controls(ctx = cove.ui.getContext()) {
  const session = ctx.browserSession;
  pick.disabled = busy || !cove.supports("browser.requestSession") || !!session;
  next.hidden = !link || !session?.hasNext || !cove.supports("browser.nextPage");
  more.hidden = !link || !session?.added || session.status !== "linked" || !cove.supports("browser.extend");
  next.disabled = more.disabled = !!busy;
  const linked = session?.status === "linked" && session.id === link?.id && session.page === displayedPage;
  for (const item of list.querySelectorAll("button")) {
    item.disabled = busy || !linked;
    item.toggleAttribute("data-active", linked && session.activeAnchor === item.dataset.anchor);
  }
}

function display(table, session) {
  displayedPage = session && cove.ui.getContext().browserSession?.page;
  list.replaceChildren();
  status.textContent = table.domain + " · " + table.rows.length + " rows";
  table.rows.forEach((row, i) => {
    const item = document.createElement(session ? "button" : "p");
    item.textContent = (i + 1) + ". " + row.map(value => value ?? "Unknown").join(" · ");
    if (session) {
      const anchor = item.dataset.anchor = table.anchors[i];
      item.onclick = () => session.locate(anchor).catch(report);
      if (cove.supports("browser.highlight")) {
        item.onfocus = item.onmouseenter = () => session.highlight(anchor).catch(report);
        item.onblur = item.onmouseleave = () => session.highlight(null).catch(report);
      }
    }
    list.append(item);
  });
}
function report(error) { status.textContent = error.message; }

await cove.ready;
cove.ui.onContextChange(ctx => {
  if (link && ctx.browserSession?.id !== link.id) {
    link = undefined;
    displayedPage = undefined;
    status.textContent = "Page disconnected. Pick again to locate rows.";
  }
  controls(ctx);
  const table = ctx.browserTable;
  if (table && table.id !== receiving && cove.supports("ui.acceptBrowserTable")) {
    receiving = table.id;
    display(table);
    cove.ui.acceptBrowserTable(table.id).catch(report);
  }
});
if (!pick.disabled && !receiving) status.textContent = "Pick a field, review the rows and tap an entry to locate it.";
async function collect(advance) {
  if (busy) return;
  busy = true;
  controls();
  try {
    if (!advance) link = await cove.browser.requestSession({purpose:"Show numbered results on this page."});
    if (!link) return;
    const table = advance === "more" ? await link.extend() : advance ? await link.nextPage() : await link.pick();
    if (!table && !advance) {
      await link?.close();
      status.textContent = "Pick canceled. Pick a list to try again.";
    }
    if (!table || !link) return;
    display(table, link);
    await link.annotate(table.anchors.map((anchor, i) => ({anchor, rank:i + 1})));
  } catch (error) {
    await link?.close().catch(() => {});
    report(error);
  } finally { busy = false; controls(); }
}
pick.onclick = () => collect(false);
more.onclick = () => collect("more");
next.onclick = () => collect(true);
