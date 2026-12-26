// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { createWorkspaceFixture } from "@/test/workspace-fixture";
import { addTrial, changeStudy, observeReply, observeSubmission, readStudy, trialResults } from "./workspace-study";

afterEach(() => {
  changeStudy("delete");
  vi.useRealTimers();
});

test("a study is opt-in, counts each observed comparison once and stores no chat or model identifiers", () => {
  const {completedBatch: batch} = createWorkspaceFixture(2);
  observeSubmission(batch.id);
  observeReply(batch);
  expect(readStudy()).toBeUndefined();
  vi.useFakeTimers();
  changeStudy("start");
  observeSubmission(batch.id);
  vi.advanceTimersByTime(2150);
  observeReply(batch);
  observeReply(batch);
  const follow = {...batch, id: "follow", targets: [batch.targets[0]]};
  observeSubmission(follow.id, batch.id);
  observeReply(follow);
  const result = readStudy()!;
  expect(result).toEqual({started: expect.any(Number), firstReplyMs: 2150, comparisons: 1, continued: 1, trials: []});
  expect(localStorage.getItem("cove.quality.v1")).toBe(JSON.stringify(result));
  changeStudy("stop");
  expect(addTrial("Wattline", "Completed", 1)).toBe(false);
  observeSubmission(batch.id);
  observeReply(batch);
  expect(readStudy()!.comparisons).toBe(1);
  changeStudy("delete");
  expect(readStudy()).toBeUndefined();
});

test("repeat checks need another day within one week and preserve missing observations", () => {
  vi.useFakeTimers();
  changeStudy("start");
  addTrial("Same Angle", "Completed", 14);
  addTrial("Same Angle", "Completed", 18);
  addTrial("Same Angle", "Missing follow-up", 0);
  expect(trialResults(readStudy()!)[0]).toMatchObject({ repeated: false, total: 3, completed: 2, meanSeconds: 16, missing: 1 });
  vi.advanceTimersByTime(7 * 86400000);
  addTrial("Same Angle", "Completed", 22);
  expect(trialResults(readStudy()!)[0].repeated).toBe(true);
});
