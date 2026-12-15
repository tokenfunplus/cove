// The preview is entirely local. All content and controls use fixed fixtures.
const find = selector => document.querySelector(selector);
const icon = '<img src="../../../apps/macos/Resources/AppIcon.svg" alt="">';
const button = (state, text, style = "") =>
  `<button class="${style}" data-go="${state}">${text}</button>`;
const heading = (title, text) => `<h2>${title}</h2><p>${text}</p>`;
const primary = (state, text) => button(state, text, "primary");
const number = value => `<div class="code">${value}</div>`;
const highlights = [
  "A good field note records what surprised you, while you still remember why.",
  "Before you leave a place, look back. What changed since you arrived?",
  "Curiosity grows when you save one question to explore tomorrow."
];
const sample = "How can I keep better field notes?";
const followUp = "Turn this passage into a daily habit.";
const replies = [
  "Before you leave a place, write down one surprising detail. Add a sentence about why it caught your attention.",
  "When you leave your desk, pause at the door. Record one difference you notice each day.",
  "Finish each journal entry with a question. Start the next morning by exploring it for five minutes."
];
const mac = find("#desktop");
const phone = find("#mobile");
let timer, state, beforeDrop, withQuote, inProgress, answered, deadline;
let index = 0, offset = 0;
let chat = true, apps = false;

// Decorative modules deliberately omit QR framing and encoding.
function pattern() {
  let blocks = "";
  for (let x = 0; x < 29; x++) {
    for (let y = 0; y < 29; y++) {
      const a = Math.min(x, 28 - x), b = Math.min(y, 28 - y);
      const corner = a < 8 && b < 8 && (x < 8 || y < 8);
      const d = Math.max(Math.abs(a - 3), Math.abs(b - 3));
      if (corner ? d === 3 || d < 2 : Math.sin(x * 74 + y * 119 + x * y * 37) > 0)
        blocks += `<rect x="${x}" y="${y}" width="1" height="1"/>`;
    }
  }
  return `<svg class="qr" viewBox="-3 -3 35 35" fill="#193c30" shape-rendering="crispEdges" aria-label="Simulated QR code">${blocks}</svg>`;
}
const qr = pattern();

function render(next) {
  clearInterval(timer);
  if (next === "drop") beforeDrop = state;
  if (next === "resume") next = beforeDrop;
  if (next === "scan") {
    deadline = Date.now() + 120000;
    index = 0;
    chat = true;
    apps = withQuote = inProgress = answered = false;
  }
  if (next === "draft") {
    withQuote = highlights[index];
    next = "chat";
  }
  if (next === "next") {
    index = (index + 1) % highlights.length;
    next = "apps";
  }
  if (next === "send") {
    offset = 0;
    inProgress = true;
    next = "chat";
  }
  if (next === "done" || next === "stop") {
    answered = next === "done";
    inProgress = false;
    next = "chat";
  }
  state = next;
  const live = ["chat", "apps", "drop"].includes(state);
  const step = live ? (state === "drop" ? beforeDrop : state) : ["scan", "connect"].includes(state) ? "scan"
    : ["compare", "mismatch"].includes(state) ? "compare" : "ended";
  document.querySelectorAll("nav button").forEach(item => {
    if (item.dataset.go === step) item.setAttribute("aria-current", "step");
    else item.removeAttribute("aria-current");
  });
  find(".phone").classList.toggle("camera", state === "scan");
  phone.classList.toggle("live", live && state !== "drop");
  let hint, scenario = "";
  if (step === "scan") {
    mac.innerHTML = heading("Pair a phone", "Join the same Wi‑Fi and scan with your camera. Internet is needed to connect.") +
      qr + '<span class="timer">Expires in 2:00</span>' + button("ended", "Cancel pairing");
    const tick = () => {
      const left = Math.ceil((deadline - Date.now()) / 1000);
      if (left <= 0) return render("expired");
      find(".timer").textContent = `Expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    };
    timer = setInterval(tick, 1000);
    tick();
    if (state === "expired") return;
    if (state === "scan") {
      phone.innerHTML = '<b>Camera</b>' + qr + primary("connect", "Simulate scan ↗") + '<p>Open in Safari or Chrome</p>';
      hint = "Start with Pair a Phone… in the Cove menu. Try the scan on the phone.";
    } else {
      phone.innerHTML = icon + heading("Connect to Cove", "Allow local network access if asked. Your Mac will ask you to compare a code.") +
        primary("compare", "Connect") + button("ended", "Cancel");
      hint = "The phone opens a secure page. Only the Mac can grant access.";
    }
    scenario = button("blocked", "Wi-Fi isolated") + button("expired", "Expire QR");
  } else if (step === "compare") {
    timer = setTimeout(() => render("expired"), Math.max(0, deadline - Date.now()));
    const mismatch = state === "mismatch";
    mac.innerHTML = heading("Do the codes match?", "Allow only if you see these digits on your phone.") +
      number("482 916") + `<div class="box">
        <label><input id="chat" type="checkbox" ${chat ? "checked" : ""}><span><b>New chat · On this Mac</b><small>One conversation saved here. No chat history access.</small></span></label>
        <label><input id="apps" type="checkbox" ${apps ? "checked" : ""}><span><b>Reading Inbox · Personal</b><small>Allow reading saved highlights in this copy.</small></span></label>
      </div><div class="actions">${button("rejected", "Reject", "danger")}${primary("approve", "Allow Once")}</div>`;
    const update = () => {
      chat = find("#chat").checked;
      apps = find("#apps").checked;
      find('[data-go="approve"]').disabled = !chat && !apps;
    };
    find("#chat").onchange = find("#apps").onchange = update;
    update();
    phone.innerHTML = icon + heading("Check your Mac", "Compare these digits before allowing access.") +
      number(mismatch ? "281 043" : "482 916") + '<p>Waiting for approval…</p>' + button("rejected", "Cancel");
    hint = mismatch ? "The digits differ. Reject the request on the Mac and start again." :
      "Select Reading Inbox on the Mac to try Mini Apps. You can also pair for Apps alone.";
    scenario = button(mismatch ? "compare" : "mismatch", mismatch ? "Matching codes" : "Simulate mismatch");
  } else if (live) {
    const lost = state === "drop";
    const scopes = [chat && "New chat", apps && "Reading Inbox · Personal"].filter(Boolean).join(" + ");
    mac.innerHTML = `<span class="label">${lost ? "Connection interrupted" : "●  Direct Wi-Fi connection"}</span>` +
      heading(lost ? "Reconnecting…" : "Phone connected", "Access ends when this Mac locks or sleeps.") +
      `<div class="box"><b>Allowed this session</b><p>${scopes}</p>${apps ? "<p>Highlights are read-only.</p>" : ""}${inProgress || answered ? "<p>Chat saved on this Mac.</p>" : ""}</div>` +
      `<div class="actions">${button("ended", "Disconnect", "danger")}${inProgress || answered ? primary("takeover", inProgress ? "Stop and Continue on Mac" : "Continue on Mac") : ""}</div>`;
    if (lost) {
      phone.innerHTML = icon + heading("Connection paused", "Waiting for the same connection to return. Your message will not be sent twice.") + primary("resume", "Simulate recovery");
      hint = "After 30 seconds without recovery, access expires. Reconnect with a fresh scan.";
      scenario = button("timeout", "Simulate timeout");
      timer = setTimeout(() => render("timeout"), 30000);
    } else {
      phone.innerHTML = `<div class="row"><strong>Cove</strong>${button("ended", "Disconnect", "danger")}</div>` +
        (chat && apps ? `<div class="tabs">${button("chat", "Chat")}${button("apps", "Mini Apps")}</div>` : "");
      if (chat && apps) find(`.tabs [data-go="${state}"]`).setAttribute("aria-pressed", "true");
      if (state === "apps") {
        phone.innerHTML += `<div class="thread"><small>MINI APPS / READ ONLY</small><h3>Reading Inbox</h3>
          <p>Personal · Saved on Mac</p><div class="book">${highlights[index]}</div><small>Field journal · ${index + 1} of ${highlights.length}</small></div>`;
        phone.innerHTML += button("next", "Next highlight →");
        if (chat && !inProgress && !answered) phone.innerHTML += button("draft", "Preview in Chat");
        hint = chat ? "Only the selected copy appears. Previewing a highlight creates an unsent draft." :
          "This phone can read approved highlights without a chat model or Chat access.";
      } else {
        const prompt = withQuote ? `“${withQuote}” ${followUp}` : sample;
        const reply = replies[withQuote ? highlights.indexOf(withQuote) : 0];
        const active = inProgress || answered;
        const turn = active ? `<div class="question">${prompt}</div><b>Cove</b><p id="reply">${answered ? reply : reply.slice(0, offset) || "Thinking…"}</p>` :
          '<div class="center"><h3>New chat</h3><p>Answers run on your Mac.<br>Chats are saved there.</p></div>';
        phone.innerHTML += `<small>● &nbsp; On this Mac</small><div class="thread">${turn}</div>` +
          (active ? "" : `<div class="draft">${prompt}</div>`) +
          (inProgress ? button("stop", "Stop") : answered ? button("another", "Try another example") : primary("send", "Send example ↑"));
        if (inProgress) {
          timer = setInterval(() => {
            offset += 4;
            if (offset > reply.length) return render("done");
            find("#reply").textContent = reply.slice(0, offset);
            find(".thread").scrollTop = find(".thread").scrollHeight;
          }, 95);
        }
        hint = answered ? "Take the chat back to your Mac, or try a different connection state." :
          inProgress ? "Drop Wi-Fi mid-answer to try recovery without a duplicate send." :
          "Send the sample text to try a local answer. This preview uses a scripted reply.";
      }
      scenario = button("drop", "Drop Wi-Fi") + button("locked", "Lock Mac");
    }
  } else {
    const messages = {
      blocked: ["No direct connection", "Check local network access and use Wi-Fi that allows devices to reach each other."],
      expired: ["QR code expired", "The invitation is no longer valid."],
      rejected: ["Pairing declined", "No access was granted. Use a new code to try again."],
      locked: ["Mac locked", "Access ended when the Mac locked. Unlock it before pairing again."],
      timeout: ["Connection expired", "Cove could not restore the same connection."],
      takeover: ["Continue on Mac", "Phone access ended. The saved chat is now open on your Mac."],
      ended: ["Phone access off", "Pair again to start a new session."]
    };
    const [title, detail] = messages[state];
    mac.innerHTML = heading(title, detail) + primary("scan", "Pair a Phone…");
    phone.innerHTML = icon + heading(state === "takeover" ? "Chat moved to Mac" : title, "To reconnect, scan a new code from Cove.");
    hint = "The old code and session cannot be reused. Saved data stays on the Mac.";
  }
  find("#hint").textContent = hint;
  find("#scenario").innerHTML = scenario;
}

document.addEventListener("click", event => {
  const target = event.target.closest("[data-go]");
  if (!target) return;
  let next = target.dataset.go;
  if (target.closest("nav")) {
    deadline = Date.now() + 120000;
    chat = true;
    apps = next !== "compare";
    withQuote = answered = inProgress = false;
  }
  if (next === "approve") next = state === "mismatch" ? "rejected" : chat ? "chat" : "apps";
  if (next === "another") {
    withQuote = answered = false;
    next = "chat";
  }
  render(next);
});
render("scan");
