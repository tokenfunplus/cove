// @vitest-environment jsdom

import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
  vi.resetModules();
});

test("an aborted write also aborts a pending CSRF session renewal", async () => {
  const client = await import("./client");
  const controller = new AbortController();
  const fetch = vi.fn(
    (_path, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener(
          "abort",
          () => reject(init.signal?.reason),
          { once: true },
        );
      }),
  );
  vi.stubGlobal("fetch", fetch);
  const result = client.request("/api/debates/test/settle", {
    method: "POST",
    signal: controller.signal,
  });
  controller.abort();
  await expect(result).rejects.toThrow();
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0][0]).toBe("/api/session");
  expect(fetch.mock.calls[0][1].signal).toBe(controller.signal);
});

test("the authenticated handoff keeps the Provider setup intent and removes the session from the URL", async () => {
  window.history.replaceState(
    null,
    "",
    "/#cove-session=fixture-session&intent=provider-setup",
  );
  const { browserSessionHeaders } = await import("./client");
  expect(browserSessionHeaders()["X-Cove-Session-Token"]).toBe(
    "fixture-session",
  );
  expect(window.location.hash).toBe("#provider-setup");
});

test("unknown handoff intents are discarded", async () => {
  window.history.replaceState(
    null,
    "",
    "/#cove-session=fixture-session&intent=delete-history",
  );
  await import("./client");
  expect(window.location.hash).toBe("");
});

test("the full-chat handoff retains only the validated conversation ID", async () => {
  const id = "12345678-1234-4234-9234-123456789abc";
  window.history.replaceState(
    null,
    "",
    `/#cove-session=fixture-session&intent=conversation&conversation_id=${id}`,
  );
  const { browserSessionHeaders } = await import("./client");
  expect(browserSessionHeaders()["X-Cove-Session-Token"]).toBe(
    "fixture-session",
  );
  expect(window.location.hash).toBe(`#conversation=${id}`);
});

test("a Chrome task retrieves the reviewed text only in a separate authenticated request", async () => {
  const id = "12345678-1234-4234-9234-123456789abc";
  window.history.replaceState(null, "", `/#cove-session=fixture-session&intent=extension-task&conversation_id=${id}&text=untrusted`);
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ csrf_token: "csrf" }))
    .mockResolvedValueOnce(Response.json({ conversation_id: id, text: "Reviewed selection" }))
    .mockResolvedValueOnce(Response.json({ conversation_id: "unrelated", text: "Wrong chat" }));
  vi.stubGlobal("fetch", fetch);
  const { claimExtensionTask } = await import("./chrome-extension");
  expect(window.location.hash).toBe("#extension-task=" + id);
  expect(fetch).not.toHaveBeenCalled();
  await expect(claimExtensionTask(id)).resolves.toEqual({ conversationId: id, text: "Reviewed selection" });
  const [path, init] = fetch.mock.calls[1];
  expect(path).toBe("/api/chrome-extension/task");
  expect(init.method).toBe("POST");
  expect(init.headers.get("X-Cove-Session-Token")).toBe("fixture-session");
  expect(init.headers.get("X-Cove-CSRF-Token")).toBe("csrf");
  await expect(claimExtensionTask(id)).rejects.toThrow("unavailable");
});

test("Quick Panel authorization replaces the session and its CSRF proof in place", async () => {
  window.history.replaceState(
    null,
    "",
    "/?surface=quick-panel#cove-session=fixture-session",
  );
  const client = await import("./client");
  const observe = vi.fn();
  client.observeBrowserSessionExpiry(observe);
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ csrf_token: "first-csrf" }))
    .mockResolvedValueOnce(
      Response.json({ error: { code: "provider_auth" } }, { status: 401 }),
    )
    .mockResolvedValueOnce(
      Response.json({ error: { code: "invalid_session" } }, { status: 401 }),
    )
    .mockResolvedValueOnce(Response.json({ csrf_token: "next-csrf" }));
  vi.stubGlobal("fetch", fetch);
  await client.getSession();
  await client.fetchLocalService("/provider-proxy");
  expect(observe).not.toHaveBeenCalled();
  await client.fetchLocalService("/api/settings");
  expect(observe).toHaveBeenCalledTimes(1);

  client.replaceBrowserSession("next-session");
  expect(window.location.search).toBe("?surface=quick-panel");
  expect(window.location.hash).toBe("");
  expect(client.browserSessionHeaders()).toEqual({
    "X-Cove-Session-Token": "next-session",
  });
  await client.getSession();
  expect(client.browserSessionHeaders()).toEqual({
    "X-Cove-Session-Token": "next-session",
    "X-Cove-CSRF-Token": "next-csrf",
  });
});

test("a pending write obtains the new session's proof before sending", async () => {
  window.sessionStorage.setItem("cove.browser-session", "first-session");
  const { request, replaceBrowserSession } = await import("./client");
  let finishFirst!: (response: Response) => void;
  const first = new Promise<Response>((resolve) => {
    finishFirst = resolve;
  });
  const fetch = vi
    .fn()
    .mockReturnValueOnce(first)
    .mockResolvedValueOnce(Response.json({ csrf_token: "second-proof" }))
    .mockResolvedValueOnce(Response.json({ saved: true }));
  vi.stubGlobal("fetch", fetch);

  const write = request("/api/settings", { method: "PATCH" });
  replaceBrowserSession("second-session");
  finishFirst(Response.json({ csrf_token: "first-proof" }));

  await expect(write).resolves.toEqual({ saved: true });
  expect(fetch.mock.calls.map(([path]) => path)).toEqual([
    "/api/session",
    "/api/session",
    "/api/settings",
  ]);
  const [, init] = fetch.mock.calls[2]!;
  expect(init.method).toBe("PATCH");
  expect(init.headers.get("X-Cove-Session-Token")).toBe("second-session");
  expect(init.headers.get("X-Cove-CSRF-Token")).toBe("second-proof");
});

test("a second renewal while retrying the proof leaves the write unsent", async () => {
  window.sessionStorage.setItem("cove.browser-session", "first-session");
  const { request, replaceBrowserSession } = await import("./client");
  let finishFirst!: (response: Response) => void;
  let finishSecond!: (response: Response) => void;
  const first = new Promise<Response>((resolve) => {
    finishFirst = resolve;
  });
  const second = new Promise<Response>((resolve) => {
    finishSecond = resolve;
  });
  const fetch = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
  vi.stubGlobal("fetch", fetch);

  const write = request("/api/settings", { method: "PATCH" });
  replaceBrowserSession("second-session");
  finishFirst(Response.json({ csrf_token: "first-proof" }));
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  replaceBrowserSession("third-session");
  finishSecond(Response.json({ csrf_token: "second-proof" }));

  await expect(write).rejects.toThrow(
    "Could not authorize this request with the current Browser Session.",
  );
  expect(fetch.mock.calls.map(([path]) => path)).toEqual([
    "/api/session",
    "/api/session",
  ]);
});


test.each([
  "cove-session=fixture-session&intent=conversation&conversation_id=",
  "intent=conversation&cove-session=fixture-session&conversation_id=",
  "conversation_id=ID&intent=conversation&cove-session=fixture-session",
])("conversation launch consumes a session in any fragment position: %s", async (query) => {
  const id = "12345678-1234-4234-9234-123456789abc";
  const fragment = query.includes("ID") ? query.replace("ID", id) : query + id;
  window.history.replaceState(null, "", "/?surface=quick-panel#" + fragment);
  const { browserSessionHeaders } = await import("./client");
  expect(browserSessionHeaders()["X-Cove-Session-Token"]).toBe("fixture-session");
  expect(window.location.hash).toBe("#conversation=" + id);
  expect(window.location.search).toBe("?surface=quick-panel");
});

test("ordinary fragments preserve the stored session and navigation intent", async () => {
  window.sessionStorage.setItem("cove.browser-session", "stored-session");
  window.history.replaceState(null, "", "/#settings");
  const { browserSessionHeaders } = await import("./client");
  expect(browserSessionHeaders()["X-Cove-Session-Token"]).toBe("stored-session");
  expect(window.location.hash).toBe("#settings");
});
