import { expect, test } from "vitest";
import { browserAppRequest } from "./browser-app-rpc";

test.each([
  "method",
  "Method",
  "generation",
  "Generation",
  "approved",
  "Approved",
  "destination",
  "id",
])("SQL cannot override privileged %s", (key) => {
  expect(() =>
    browserAppRequest(1, "sql.query", {
      statement: { sql: "SELECT 1" },
      [key]: key === "generation" ? 2 : "ai.generate",
    }),
  ).toThrow("Unexpected app request parameter");
});
test("unknown operations and malformed parameter containers fail closed", () => {
  for (const method of [
    "AI.GENERATE",
    "constructor",
    "toString",
    "__proto__",
    "unknown",
  ])
    expect(() => browserAppRequest(1, method, {})).toThrow("Unsupported");
  for (const params of [null, [], "text"])
    expect(() => browserAppRequest(1, "sql.query", params as never)).toThrow(
      "Invalid",
    );
});
test("ordinary SQL and host-approved AI preserve their exact intent", () => {
  const statement = { sql: "SELECT ? AS value", params: ["text"] };
  expect(browserAppRequest(7, "sql.query", { statement })).toEqual({
    generation: 7,
    method: "sql.query",
    statement,
  });
  expect(
    browserAppRequest(7, "ai.generate", {
      prompt: "hello",
      id: "task",
      approved: true,
      destination: "http://127.0.0.1/v1",
    }),
  ).toMatchObject({ generation: 7, method: "ai.generate", approved: true });
  expect(() => browserAppRequest(7, "ai.generate", { Generation: 8 })).toThrow(
    "Unexpected",
  );
});

test("boxed operation names cannot evade the bridge's AI approval branch", () => {
  const boxed = structuredClone(new String("ai.generate"));
  expect(() =>
    browserAppRequest(1, boxed as never, {
      prompt: "blocked",
      id: "task",
      approved: true,
      destination: "http://127.0.0.1/v1",
    }),
  ).toThrow("Unsupported");
});

test("reviewed tool admission forwards the host revision and never forwards App tool input", () => {
  for (const method of ["audio.open", "audio.save", "camera.capture", "web.readPage", "images.recognize", "images.generate", "images.generatePixel",
    "images.extractText", "images.removeBackground", "speech.read", "speech.record", "speech.transcribe",
    "speech.setAutoplay", "speech.autoplay"]) {
    expect(browserAppRequest(7, method, {}, 9)).toEqual({ method, generation: 7, revision: 9 });
    expect(() => browserAppRequest(7, method, { revision: 10 }, 9)).toThrow("Unexpected");
  }
  for (const key of ["cues", "photos", "count", "intervalMs", "mirror", "dataUrl"])
    expect(() => browserAppRequest(7, "camera.capture", { [key]: "private" }, 9)).toThrow("Unexpected");
  for (const method of ["audio.open", "audio.save"])
    for (const key of ["bytes", "name", "mime"])
      expect(() => browserAppRequest(7, method, { [key]: "private" }, 9)).toThrow("Unexpected");
  expect(() => browserAppRequest(7, "files.save", { text: "File contents" }, 9)).toThrow("Unexpected");
  expect(browserAppRequest(7, "files.save", {}, 9)).toEqual({ method: "files.save", generation: 7 });
  expect(browserAppRequest(7, "ai.generate", { role: "guide" }, 9)).toHaveProperty("revision", 9);
  expect(browserAppRequest(7, "ai.generate", {}, 9)).not.toHaveProperty("revision");
  expect(browserAppRequest(7, "ai.generateLocal", { role: "guide" }, 9)).toHaveProperty("revision", 9);
  expect(() => browserAppRequest(7, "ai.generateLocal", { approved: true }, 9)).toThrow("Unexpected");
});
