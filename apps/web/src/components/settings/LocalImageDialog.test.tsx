// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { generateLocalImage } from "@/api/local-models";
import { LocalImageDialog } from "./LocalImageDialog";

vi.mock("@/api/local-models", () => ({ generateLocalImage: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

test("an oversized suggested prompt is editable and never starts generation", async () => {
  const user = userEvent.setup();
  const draft = "x".repeat(1001);
  render(<LocalImageDialog model={{id:"sd-turbo", name:"SD-Turbo"}} initialPrompt={draft} onClose={() => {}} />);
  expect(screen.getByRole("alert").textContent).toContain("1,000");
  const button = screen.getByRole("button", {name:"Generate image"}) as HTMLButtonElement;
  const prompt = screen.getByRole("textbox") as HTMLTextAreaElement;
  expect(prompt.value).toEqual(draft);
  expect(button.disabled).toBe(true);
  await user.clear(prompt);
  await user.type(prompt, "A lemon");
  expect(button.disabled).toBe(false);
  expect(generateLocalImage).not.toHaveBeenCalled();
});

test("stopping or closing a local generation aborts the request and discards late images", async () => {
  const user = userEvent.setup();
  let finish!: (value: {png_base64:string}) => void;
  vi.mocked(generateLocalImage).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const {unmount} = render(<LocalImageDialog model={{id:"sd-turbo",name:"SD-Turbo"}} onClose={() => {}} />);
  const generate = screen.getByRole("button", {name:"Generate image"});
  expect((generate as HTMLButtonElement).disabled).toBe(true);
  await user.type(screen.getByRole("textbox"), "A red apple");
  await user.click(generate);
  const first = vi.mocked(generateLocalImage).mock.calls[0];
  expect(first.slice(0,2)).toEqual(["sd-turbo", "A red apple"]);
  await user.click(screen.getByRole("button", {name:"Stop"}));
  expect(first[2].aborted).toBe(true);
  await act(async () => finish({png_base64:"stale"}));
  expect(screen.queryByRole("link", {name:"Save PNG"})).toBeNull();
  vi.mocked(generateLocalImage).mockResolvedValueOnce({png_base64:"fresh"});
  await user.click(generate);
  expect(screen.getByRole("img", {name:"A red apple"}).getAttribute("src")).toBe("data:image/png;base64,fresh");
  expect(screen.getByRole("link", {name:"Save PNG"}).getAttribute("download")).toBe("sd-turbo.png");
  await user.click(generate);
  unmount();
  expect(vi.mocked(generateLocalImage).mock.calls[2][2].aborted).toBe(true);
});
