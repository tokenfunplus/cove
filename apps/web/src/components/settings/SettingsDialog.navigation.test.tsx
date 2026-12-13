// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { SettingsDialogContent } from "./SettingsDialog";
import { setupControlTests } from "@/test/control-helpers";
setupControlTests();
afterEach(cleanup);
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
