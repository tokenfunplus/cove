import { expect, test } from "vitest";
import { deliverySummary } from "./delivery";
import type { Connection } from "@/lib/provider-presets";

const local: Connection = {
  id: "local",
  kind: "local",
  name: "Local",
  endpoint: "",
};
const account: Connection = {
  id: "one",
  kind: "openai_compatible",
  name: "Work",
  endpoint: "https://example.test/v1",
};

function summary(...profiles: Connection[]) {
  return deliverySummary(
    profiles.map(({ id }) => ({ providerId: id, modelId: "shared" })),
    profiles,
  );
}

test("mixed routing makes external recipients visible before long model names", () => {
  const result = summary(local, { ...account, name: "On this Mac" });
  expect(result.allLocal).toBe(false);
  expect(result.mixed).toBe("External + On this Mac");
  expect(result.destinations[1]).toContain("example.test");
});

test("loopback servers are distinct from Cove-managed inference", () => {
  const result = summary({ ...account, endpoint: "http://localhost:11434/v1" });
  expect(result.allLocal).toBe(false);
  expect(result.summary).toBe("Work (local server) · shared");
  expect(summary(local).allLocal).toBe(true);
});

test("same-name accounts on the same host are distinct recipients", () => {
  const result = summary(account, { ...account, id: "two" });
  expect(result.destinations).toEqual([
    "example.test · Work #1",
    "example.test · Work #2",
  ]);
  expect(result.recipients[0]?.detail).toContain(account.endpoint);
});

test("different models at the same connection share one concise label", () => {
  const result = deliverySummary(
    ["one", "two"].map((modelId) => ({ providerId: account.id, modelId })),
    [account],
  );
  expect(result.summary).toBe("Work · one, two");
  expect(result.recipients).toHaveLength(2);
});

test("inactive accounts do not change the account numbers used in the model picker", () => {
  const result = deliverySummary(
    [{providerId: "one", modelId: "shared"}, {providerId: "two", modelId: "shared"}],
    [{...account, id: "removed", configured: false}, account, {...account, id: "two"}],
  );
  expect(result.destinations).toEqual(["example.test · Work #1", "example.test · Work #2"]);
});
