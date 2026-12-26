// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { SearchField } from "./search-field";
import { Input } from "./input";

afterEach(cleanup);

function Search() {
  const [value, setValue] = useState("term");
  return <SearchField label="Records" value={value} onValueChange={setValue} />;
}

test("clearing a search keeps the field focused", async () => {
  const user = userEvent.setup();
  render(<Search />);
  const field = screen.getByRole("searchbox") as HTMLInputElement;
  await user.click(screen.getByRole("button", { name: "Clear records" }));
  expect(field.value).toBe("");
  expect(document.activeElement).toBe(field);
  await user.type(field, "books{Escape}");
  expect(field.value).toBe("");
});

test("invalid fields show an inline message and still block submission", async () => {
  const user = userEvent.setup();
  const submit = vi.fn();
  render(<form onSubmit={event => { event.preventDefault(); submit(); }}>
    <fieldset><Input type="number" min={1} max={4} required /></fieldset>
    <button>Save</button>
  </form>);
  const field = screen.getByRole("spinbutton");
  await user.click(screen.getByText("Save"));
  expect(screen.getByRole("alert").textContent).toBeTruthy();
  expect(document.activeElement).toBe(field);
  expect(submit).not.toHaveBeenCalled();
  await user.type(field, "2");
  expect(screen.queryByRole("alert")).toBeNull();
  await user.click(screen.getByText("Save"));
  expect(submit).toHaveBeenCalledOnce();
});
