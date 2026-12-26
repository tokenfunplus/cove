import { expect, test } from "vitest";
import { matchGroups } from "./arena-results";

test("picks use the same task and exact opponents regardless of presentation order", () => {
  const a = { label: "A", providerId: "one", modelId: "model", ms: 100 };
  const b = { label: "B", providerId: "two", modelId: "model", usd: 0 };
  const c = { ...a, modelId: "other" };
  const groups = matchGroups([
    { task: "Code", winner: 0, candidates: [a,b] },
    { task: "Code", winner: 1, candidates: [b,{...a,ms:undefined}] },
    { task: "Writing", winner: 1, candidates: [a,b] },
    { task: "Code", winner: 1, candidates: [a,c] },
  ]);
  expect(groups).toHaveLength(3);
  expect(groups[0]).toMatchObject({task:"Code", n:2});
  expect(groups[0].rows[0]).toMatchObject({count:2,time:{value:100,n:1},cost:undefined});
  expect(groups[0].rows[1]).toMatchObject({count:0,cost:{value:0,n:2}});
});
