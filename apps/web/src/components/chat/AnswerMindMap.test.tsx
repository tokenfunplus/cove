// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test } from "vitest";
import type { AppReference, MindMapSnapshot } from "@cove/api-contract";
import { mindMapProse, sharedBranchMap } from "@/lib/chat/mind-map";
import { AnswerMindMap } from "./AnswerMindMap";

afterEach(cleanup);
const map: MindMapSnapshot = {
  version: 1,
  title: "Opening day",
  source_name: "From Cove's answer",
  branches: [
    {
      label: "Doors",
      stops: [{ label: "Open gate", quote: "Open the east gate." }],
    },
    {
      label: "Stage",
      stops: [
        {
          label: "Check sound",
          quote: "Check the microphone.",
          subtopic: "Audio",
        },
        {
          label: "Camera",
          quote: "Set the camera after rehearsal.",
          subtopic: "Broadcast",
        },
      ],
    },
  ],
};

test("the answer remains explorable without an installed app and follows keyboard focus", async () => {
  render(<AnswerMindMap map={map} />);
  expect(screen.getByText("Open the east gate.")).toBeTruthy();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Doors" }));
  await user.keyboard("{ArrowDown}");
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Stage" }),
  );
  await user.click(screen.getByRole("button", { name: "Check sound" }));
  await user.keyboard("{ArrowRight}");
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Camera" }),
  );
  expect(screen.getByText("Set the camera after rehearsal.")).toBeTruthy();
  expect(
    screen.getByText("From Cove's answer · Stage / Broadcast / Camera"),
  ).toBeTruthy();
});

test("only captured branches are projected from an older reviewed record", () => {
  const ref = {
    publisher: "cove",
    app: "branchline",
    result: {
      items: [
        {
          label: "Stage",
          content: JSON.stringify({
            title: "Opening day",
            line: 3,
            route: "Stage",
            stops: map.branches[1]!.stops,
          }),
        },
      ],
    },
  } as AppReference;
  expect(sharedBranchMap(ref)?.branches).toEqual([map.branches[1]]);
  expect(sharedBranchMap({ ...ref, app: "unrelated" })).toBeUndefined();
  const invalid = {
    label: "Stage",
    content: JSON.stringify({
      title: "Opening day",
      route: "Stage",
      stops: [{ label: "Camera", quote: " " }],
    }),
  };
  expect(
    sharedBranchMap({ ...ref, result: { items: [invalid] } }),
  ).toBeUndefined();
});

test("the map block is removed while prose and unrelated fenced examples survive", () => {
  const ticks = String.fromCharCode(96).repeat(3);
  const before = "Read the notes.\n\n" + ticks + "json\n{}\n" + ticks;
  expect(
    mindMapProse(
      before + "\n" + ticks + "cove-mind-map-v1\r\n{}\r\n" + ticks + "\nDone.",
    ),
  ).toBe(before + "\nDone.");
});
