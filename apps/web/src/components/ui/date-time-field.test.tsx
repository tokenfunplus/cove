// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, expect, test } from "vitest";
import { setupControlTests, chooseOption } from "@/test/control-helpers";
import { DateTimeField } from "./date-time-field";

setupControlTests();
afterEach(cleanup);

function Field({ kind }: { kind: "date" | "time" }) {
  const [value, setValue] = useState(kind === "date" ? "2028-01-31" : "09:05");
  return <DateTimeField kind={kind} id="field" label={kind} value={value} onValueChange={setValue} />;
}

test("the calendar preserves leap days and rejects invalid typed dates", async () => {
  const user = userEvent.setup();
  render(<Field kind="date" />);
  await user.click(screen.getByRole("button", { name: "Choose date" }));
  screen.getByRole("button", { name: "2028-01-31" }).focus();
  await user.keyboard("{ArrowRight}");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("2028-02-01");
  await user.click(screen.getByRole("button", { name: "2028-02-29" }));
  const field = screen.getByRole("textbox");
  expect((field as HTMLInputElement).value).toBe("2028-02-29");
  await user.clear(field);
  await user.type(field, "2027-02-29");
  expect(field.getAttribute("aria-invalid")).toBe("true");
});

test("time changes require an explicit selection", async () => {
  const user = userEvent.setup();
  render(<Field kind="time" />);
  const open = screen.getByRole("button", { name: "Choose time" });
  await user.click(open);
  await chooseOption(user, screen.getByRole("combobox", { name: "Hour" }), "20");
  await user.keyboard("{Escape}");
  expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("09:05");
  await user.click(open);
  await chooseOption(user, screen.getByRole("combobox", { name: "Minute" }), "03");
  await user.click(screen.getByRole("button", { name: "Set time" }));
  expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("09:03");
});
