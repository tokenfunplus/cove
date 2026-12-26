// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import { setupControlTests, chooseOption } from "@/test/control-helpers";
import { AppResultTools } from "./AppResultTools";
import { PackageExamples } from "./PackageExamples";
import { AppWorkspaceProvider, useAppWorkspace } from "./AppWorkspaceContext";

setupControlTests();
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });
const app: BrowserApp = {
  id:"source", name:"Notes", enabled:true, cloudEnabled:false, revision:1, generation:2,
  releaseId:"release", grants:[],
  manifest:{ name:"Notes", format:"cove.browser-app/1", publisher:"demo", app:"notes",
    version:"1.0.0", entry:"index.html", capabilities:[], views:{ panel:"index.html", accepts:["text/plain"] } },
};
const target = {...app, id:"target", name:"Caption", cloudEnabled:true};
const attach = vi.fn();
function Fixture() {
  const workspace = useAppWorkspace()!;
  const current = workspace.panel;
  if (!current) return <button onClick={() => workspace.open(attach, app.id)}>Open notes</button>;
  if (current.id !== app.id) return <output>{JSON.stringify(current.handoff)}</output>;
  return <>
    <button onClick={() => workspace.open(attach, app.id)}>Reopen notes</button>
    <AppResultTools app={app} text="Initial result" panel resume />
  </>;
}

test.each([true,false])("review binds edited text to a current receiving copy (changed %s)", async changed => {
  const user = userEvent.setup();
  const list = vi.spyOn(browserApps, "list").mockResolvedValue({ enabled:true, apps:[app,target,{...target, id:"off", name:"Disabled",enabled:false}] });
  const save = vi.spyOn(browserApps, "note").mockResolvedValue(undefined);
  render(<QueryClientProvider client={new QueryClient()}><AppWorkspaceProvider><Fixture /></AppWorkspaceProvider></QueryClientProvider>);
  await user.click(screen.getByText("Open notes"));
  expect(save).not.toHaveBeenCalled();
  await user.click(screen.getByText("Show on My apps"));
  expect(save).toHaveBeenCalledWith(app, "Initial result");
  expect(list).not.toHaveBeenCalled();
  await user.click(screen.getByText("Send to another app"));
  await chooseOption(user,await screen.findByLabelText("Receiving app"),"Caption · demo · target");
  expect(screen.getByText(/Cloud access is enabled/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Text to share"),{target:{value:"One selected paragraph"}});
  if (changed) list.mockResolvedValue({enabled:true,apps:[app,{...target,revision:2}]});
  await user.click(screen.getByText("Share text and open"));
  if (changed) {
    expect(await screen.findByRole("alert")).toHaveProperty("textContent",expect.stringContaining("changed"));
    expect(screen.queryByRole("status")?.textContent).not.toContain("paragraph");
  } else {
    expect(JSON.parse((await screen.findByRole("status")).textContent!)).toEqual({
      instanceId:"target", releaseId:"release", revision:1, generation:2,
      source:{origin:"passage", text:"One selected paragraph"},
    });
  }
  expect(attach).not.toHaveBeenCalled();
  expect(JSON.stringify(localStorage)).not.toContain("paragraph");
});

test("reopening the source panel cancels a transfer awaiting inventory validation", async () => {
  const user = userEvent.setup();
  const inventory = { enabled: true, apps: [app, target] };
  const list = vi.spyOn(browserApps, "list").mockResolvedValue(inventory);
  render(<QueryClientProvider client={new QueryClient()}><AppWorkspaceProvider><Fixture /></AppWorkspaceProvider></QueryClientProvider>);
  await user.click(screen.getByText("Open notes"));
  await user.click(screen.getByText("Send to another app"));
  await chooseOption(user, await screen.findByLabelText("Receiving app"), "Caption · demo · target");
  let finish!: () => void;
  list.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(inventory); }));
  await user.click(screen.getByText("Share text and open"));
  await user.click(screen.getByText("Reopen notes"));
  await act(async () => finish());
  expect(screen.queryByLabelText("Text to share")).toBeNull();
  expect(screen.getByText("Send to another app")).toBeTruthy();
  expect(attach).not.toHaveBeenCalled();
});

test("sample data stays inert before installation", () => {
  const sample = "<iframe src='https://example.invalid'></iframe>";
  const view = render(<PackageExamples examples={[{title:"Demo", text:sample}]} />);
  fireEvent.click(screen.getByText("Preview sample data"));
  expect(screen.getByText(sample)).toBeTruthy();
  expect(view.container.querySelector("iframe")).toBeNull();
});
