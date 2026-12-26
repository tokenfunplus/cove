// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { SettingsDialogContent } from "./SettingsDialog";
import { LocalModelDiscoveryCard } from "./LocalModelDiscoveryCard";
import { ProviderSettings } from "@/components/providers/ProviderSettings";
import { localModelCatalog } from "@/lib/local-model-catalog";
import { setupControlTests } from "@/test/control-helpers";
setupControlTests();
afterEach(cleanup);
test("Explore-only GGUF cards lead to local setup without guessing IDs, testing or replacing a draft", async () => {
  const user = userEvent.setup();
  const testServer = vi.fn().mockResolvedValue({ models: ["my-local-alias"] });
  const choices = localModelCatalog.filter(model => model.availability === "explore");
  const target = choices.find(model => model.id === "qwen-coder")!;
  render(<SettingsDialogContent initialSection="local-models">
    <section data-settings-section="provider">
      <ProviderSettings profiles={[]} onTest={testServer} onSave={vi.fn()} onDelete={vi.fn()} onDeleteKey={vi.fn()} />
    </section>
    <section data-settings-section="local-models">
      {choices.map(model => <LocalModelDiscoveryCard key={model.id} model={model} manage={false} />)}
    </section>
  </SettingsDialogContent>);
  const connect = () => screen.getByRole("button", { name: `Connect a local server for ${target.name}` });
  expect(screen.getAllByRole("button", { name: /^Connect a local server/ })).toHaveLength(4);
  await user.click(connect());
  expect(screen.getByText(`Connect ${target.name}`)).toBeTruthy();
  const endpoint = screen.getByLabelText("Endpoint");
  expect(endpoint).toHaveProperty("value", "http://127.0.0.1:8080/v1");
  expect(testServer).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Test connection" }));
  await screen.findByText(/Model list refreshed/);
  expect(testServer).toHaveBeenCalledWith(expect.objectContaining({ model_id: "", auth_method: "none" }));
  expect(screen.getByRole("combobox", { name: "Model" })).toHaveProperty("value", "my-local-alias");
  await user.clear(endpoint);
  await user.type(endpoint, "http://localhost:9090/v1");
  await user.click(screen.getByRole("tab", { name: "On this Mac" }));
  await user.click(connect());
  expect(screen.getByLabelText("Endpoint")).toHaveProperty("value", "http://localhost:9090/v1");
  expect(testServer).toHaveBeenCalledOnce();
});

test("search jumps to a setting without exposing form values or invoking the action", async () => {
  const clear = vi.fn();
  const user = userEvent.setup();
  render(<SettingsDialogContent>
    <section data-settings-section="general">
      <input aria-label="Draft" defaultValue="Unpublished draft" />
    </section>
    <section data-settings-section="chat-data">
      <div data-setting="clear" role="group" aria-label="Clear chat data" tabIndex={-1}>
        <button onClick={clear}>Clear</button>
      </div>
    </section>
  </SettingsDialogContent>);
  const search = screen.getByRole("combobox", { name: "Search settings" });
  await user.type(search, "Unpublished");
  expect(screen.getByText("No matching settings")).toBeTruthy();
  await user.clear(search);
  await user.type(search, "delete history{Enter}");
  const destination = await screen.findByRole("group", { name: "Clear chat data" });
  await waitFor(() => expect(document.activeElement).toBe(destination));
  expect(clear).not.toHaveBeenCalled();
  await user.click(screen.getByRole("tab", { name: "General" }));
  expect(screen.getByRole("textbox", { name: "Draft" })).toHaveProperty("value", "Unpublished draft");
});
test("external local-model navigation works again after returning through the Provider tab",async()=>{
 function Settings(){const [section,setSection]=useState<"general"|"provider"|"local-models"|"web-search"|"chat-data"|"network">("provider");return <SettingsDialogContent initialSection={section} onSectionChange={setSection}><button onClick={()=>setSection("local-models")}>Manage fixture models</button></SettingsDialogContent>;}
 const user=userEvent.setup();render(<Settings/>);
 for(let i=0;i<2;i++){await user.click(screen.getByRole("button",{name:"Manage fixture models"}));expect(screen.getByRole("tab",{name:"On this Mac"}).getAttribute("aria-selected")).toBe("true");await user.click(screen.getByRole("tab",{name:"Provider settings"}));expect(screen.getByRole("tab",{name:"Provider settings"}).getAttribute("aria-selected")).toBe("true");}
});

test("unvisited settings do not mount and visited forms keep unsaved input", async () => {
  const user = userEvent.setup();
  const { container } = render(
    <SettingsDialogContent>
      <section data-settings-section="general">General content</section>
      <section id="settings-network" data-settings-section="network">
        <input aria-label="Proxy draft" />
      </section>
    </SettingsDialogContent>,
  );
  const panel = container.querySelector("#settings-network")!;
  expect(panel.hasAttribute("hidden")).toBe(true);
  expect(panel.childElementCount).toBe(0);
  await user.click(screen.getByRole("tab", { name: "Network" }));
  const input = screen.getByRole("textbox", { name: "Proxy draft" });
  await user.type(input, "draft");
  await user.click(screen.getByRole("tab", { name: "General" }));
  expect(screen.queryByRole("textbox", { name: "Proxy draft" })).toBeNull();
  await user.click(screen.getByRole("tab", { name: "Network" }));
  expect(screen.getByRole("textbox", { name: "Proxy draft" })).toBe(input);
  expect(input).toHaveProperty("value", "draft");
});

test("vertical arrow keys follow the visible settings rows after a resize", async () => {
  const user = userEvent.setup();
  let compact = true;
  vi.stubGlobal("matchMedia", () => ({ matches: compact }));
  render(<SettingsDialogContent>{null}</SettingsDialogContent>);
  await user.click(screen.getByRole("tab", { name: "General" }));
  await user.keyboard("{ArrowDown}");
  expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Network", selected: true }));
  await user.keyboard("{ArrowRight}{ArrowUp}");
  expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Provider settings", selected: true }));
  compact = false;
  await user.keyboard("{ArrowDown}");
  expect(document.activeElement).toBe(screen.getByRole("tab", { name: "On this Mac", selected: true }));
});
