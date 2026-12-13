// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { processLocalFile } from "@/api/local-models";
import { setupControlTests } from "@/test/control-helpers";
import { QuickPanelTools } from "./QuickPanelTools";

vi.mock("@/api/hooks/useLocalModels", () => ({
  useLocalModels: () => ({
    data: [{
      id: "birefnet-lite", name: "BiRefNet", role: "background_removal",
      state: "installed", runtime_ready: true,
    }],
  }),
}));
vi.mock("@/api/local-models", () => ({ processLocalFile: vi.fn() }));

setupControlTests();
afterEach(cleanup);

test("Quick Panel saves a background removal result through the Launcher on request", async () => {
  const user = userEvent.setup();
  const postMessage = vi.fn();
  vi.stubGlobal("webkit", { messageHandlers: { coveQuickPanel: { postMessage } } });
  const png = btoa("synthetic foreground");
  vi.mocked(processLocalFile).mockResolvedValue({ png_base64: png });
  render(
    <QuickPanelTools
      attachments={{ addRetrievedSources: vi.fn() }}
      disabled={false}
      onUseText={vi.fn()}
    />,
  );

  await user.click(screen.getByRole("button", { name: "Tools" }));
  await user.click(await screen.findByRole("menuitem", { name: "Remove background" }));
  const image = new File(["source"], "Photo.png", { type: "image/png" });
  await user.upload(await screen.findByLabelText("Choose a file"), image);
  await user.click(screen.getByRole("button", { name: "Remove background" }));
  const save = await screen.findByRole("button", { name: "Save PNG" });
  expect(postMessage).not.toHaveBeenCalled();
  await user.click(save);
  expect(postMessage).toHaveBeenCalledExactlyOnceWith({ action: "save-photo-result", png });
});
