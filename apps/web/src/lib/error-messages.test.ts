import { expect, test } from "vitest";
import { LocalServiceError } from "@/api/client";
import { applicationMessages } from "@/messages";
import { generationErrorMessage } from "./error-messages";

test("a waiting app save directs the user to Activity instead of suggesting another model run", () => {
  const error = new LocalServiceError({
    error: {
      code: "task_save_pending",
      message: "An app save is pending.",
      details: null,
      request_id: "fixture",
    },
  });
  const message = generationErrorMessage(error, applicationMessages("en"));
  expect(message).toContain("Open Activity");
  expect(message).toContain("retry saving");
  expect(message).not.toBe(applicationMessages("en").generationFailed);
});

test("a busy conversation displays the scoped service message", () => {
  const message = "Wait for the current reply in this conversation to finish.";
  const error = new LocalServiceError({
    error: {
      code: "generation_batch_in_progress",
      message,
      details: null,
      request_id: "fixture",
    },
  });
  expect(generationErrorMessage(error, applicationMessages("en"))).toBe(message);
});

test("a waiting ordinary save keeps the same explanation when stop is refused", () => {
  const error = new LocalServiceError({
    error: { code: "generation_save_pending", message: "Pending", details: null, request_id: "fixture" },
  });
  const copy = applicationMessages("ja");
  expect(generationErrorMessage(error, copy)).toBe(copy.generationSaving);
});
