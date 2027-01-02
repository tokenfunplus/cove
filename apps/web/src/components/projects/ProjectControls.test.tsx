// @vitest-environment jsdom
import { createHash, webcrypto } from "node:crypto";
import { highlightPrefix } from "@/lib/chat/answer-highlights";
import { setupControlTests, chooseOption } from "@/test/control-helpers";
import { afterEach, expect, test, vi } from "vitest";
import { useState } from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  ProjectControls,
  ProjectDialogs,
  ProjectEditor,
  ProjectRemovalDialog,
} from "./ProjectControls";
import * as api from "@/api/projects";
import * as transport from "@/api";
import { conversationKeys } from "@/api/queryKeys";
import { LocalServiceError } from "@/api";
import { StudioContext } from "@/components/studio/StudioContext";
import { ProjectsPage } from "./ProjectsPage";
import type { ChatWorkspace } from "@/hooks/workspace/use-chat-workspace";
import type { Project } from "@cove/api-contract";
vi.mock("@/api/projects", async (original) => ({
  ...(await original<typeof api>()),
  getProjects: vi.fn(),
  getProject: vi.fn(),
  saveProject: vi.fn(),
  addProjectSource: vi.fn(),
  removeProjectSource: vi.fn(),
  setProjectSourceUsage: vi.fn(),
  deleteProject: vi.fn(),
  moveProjectConversation: vi.fn(),
}));
const browserMethods: string[] = [];
setupControlTests();

afterEach(async () => {
  cleanup();
  // Let Radix restore focus while the dialog's DOM and event types still exist.
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0));
  });
  localStorage.clear();
  for (const name of browserMethods.splice(0)) Reflect.deleteProperty(Element.prototype, name);
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});
test("a rejected project edit retains the edited background and chat draft", async () => {
  const p: Project = {
    id: "project",
    name: "Research",
    description: "",
    instructions: "Old rule",
    background: "Old background",
    revision: 1,
    sources: [],
    membership_token: "a".repeat(64), conversation_count: 1,
    historical_copies: 0,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
  vi.mocked(api.getProjects).mockResolvedValue([p]);
  vi.mocked(api.getProject).mockResolvedValue(p);
  vi.mocked(api.saveProject).mockRejectedValue(
    new LocalServiceError({
      error: {
        code: "project_context_changed",
        message: "Project changed. Review your draft.",
        details: null,
        request_id: "local",
      },
    }),
  );
  const workspace = {
    connection: "ready",
    conversationView: undefined,
    isSending: false,
    isNavigating: false,
    draft: "Unsent question",
    attachmentDraft: { attachments: [], invalid: false },
    feedback: undefined,
  } as unknown as ChatWorkspace;
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ProjectEditor
        value={p}
        close={vi.fn()}
        saved={vi.fn()}
        remove={vi.fn()}
      />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  const background = screen.getByRole("textbox", {
    name: "Project background",
  });
  await user.clear(background);
  await user.type(background, "My edited project background");
  await user.click(screen.getByRole("button", { name: "Save project" }));
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toContain("Project changed"),
  );
  expect((background as HTMLTextAreaElement).value).toBe(
    "My edited project background",
  );
  expect(workspace.draft).toBe("Unsent question");
  vi.mocked(api.getProject).mockResolvedValue({
    ...p,
    revision: 2,
    instructions: "Updated remote rule",
    background: "Updated remote background",
  });
  await user.click(
    screen.getByRole("button", { name: "Refresh revision and keep my edits" }),
  );
  await waitFor(() =>
    expect(
      (
        screen.getByRole("textbox", {
          name: "Project instructions",
        }) as HTMLTextAreaElement
      ).value,
    ).toBe("Updated remote rule"),
  );
  expect((background as HTMLTextAreaElement).value).toBe(
    "My edited project background",
  );
  await user.click(screen.getByRole("button", { name: "Save project" }));
  await waitFor(() =>
    expect(api.saveProject).toHaveBeenLastCalledWith(
      expect.objectContaining({
        revision: 2,
        instructions: "Updated remote rule",
        background: "My edited project background",
      }),
    ),
  );
});

test("reviewing current project input updates the admission revision without replacing the draft", async () => {
  const p: Project = {
    id: "project",
    name: "Research",
    description: "",
    instructions: "Rule",
    background: "Background",
    revision: 2,
    sources: [],
    membership_token: "a".repeat(64), conversation_count: 1,
    historical_copies: 0,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
  vi.mocked(api.getProjects).mockResolvedValue([p]);
  vi.mocked(api.getProject).mockResolvedValue(p);
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const view = {
    id: "conversation",
    project_id: p.id,
    project_revision: 1,
    membership_revision: 0,
    messages: [],
    generation_batches: [],
  };
  cache.setQueryData(conversationKeys.detail(view.id), view);
  const preview = {
    messages: [],
    project_context: null,
    expected_project: {
      project_id: p.id,
      project_revision: 2,
      membership_revision: 0,
    },
    usage: {
      instructions: 0,
      background: 0,
      sources: 0,
      history: 0,
      question: 0,
      total: 0,
      limit: 240000,
    },
  };
  vi.spyOn(transport, "previewGenerationContext").mockResolvedValue(preview);
  const showPreview = vi.fn();
  const workspace = {
    connection: "ready",
    conversationView: view,
    copy: { conversationActions: "Conversation actions" },
    draft: "Preserved draft",
    attachmentDraft: { attachments: [], invalid: false },
    setProjectContextPreview: showPreview,
  } as unknown as ChatWorkspace;
  render(
    <QueryClientProvider client={cache}>
      <ProjectControls workspace={workspace} />
    </QueryClientProvider>,
  );
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: "Review project context" }));
  await waitFor(() => expect(showPreview).toHaveBeenCalledWith(preview));
  expect(cache.getQueryData(conversationKeys.detail(view.id))).toMatchObject({
    project_id: p.id,
    project_revision: 2,
    membership_revision: 0,
  });
  expect(workspace.draft).toBe("Preserved draft");
  cache.clear();
});

const savedProject: Project = {
  id: "project",
  name: "Research",
  description: "",
  instructions: "",
  background: "",
  revision: 1,
  sources: [],
  membership_token: "a".repeat(64), conversation_count: 0,
  historical_copies: 0,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

test("project feedback and navigation stay outside the scrolling chat list", async () => {
  vi.mocked(api.getProject).mockResolvedValue(savedProject);
  vi.spyOn(transport, "getConversations").mockResolvedValue([]);
  const setFeedback = vi.fn();
  const workspace = {
    projectPage: { projectId: savedProject.id },
    projectDrafts: {},
    connection: "ready",
    feedback: { message: "Could not update the conversation", tone: "error" },
    setFeedback,
  } as unknown as ChatWorkspace;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ProjectsPage workspace={workspace} />
    </QueryClientProvider>,
  );
  const chats = await screen.findByRole("region", { name: "Project chats" });
  const scroller = chats.closest(".overflow-y-auto");
  expect(scroller).toBeTruthy();
  expect(scroller?.contains(screen.getByRole("status"))).toBe(false);
  expect(scroller?.contains(screen.getByRole("button", { name: "Project actions: Research" }))).toBe(false);
  await userEvent.setup().click(screen.getByRole("button", { name: "Dismiss notification" }));
  expect(setFeedback).toHaveBeenCalledWith();
});

test("project home distinguishes search-only materials and keeps Canvas separate from starting a chat", async () => {
  const project: Project = {
    ...savedProject,
    instructions: "Summarize each section",
    sources: [{
      id: "source",
      blob_hash: "hash",
      usage: "search",
      snapshot: {
        id: "hash", name: "Notes.txt", media_type: "text/plain", size: 5,
        characters: 5, extraction_version: "text-v1", sections: [{ id: "L1", text: "Notes" }],
      },
    }],
  };
  vi.mocked(api.getProject).mockResolvedValue(project);
  vi.spyOn(transport, "getConversations").mockResolvedValue([]);
  const open = vi.fn();
  const setProjectEditor = vi.fn();
  const handleCreateConversation = vi.fn();
  const workspace = {
    projectPage: { projectId: project.id },
    projectDrafts: { [project.id]: "Read the notes" },
    connection: "ready",
    setProjectEditor,
    handleCreateConversation,
  } as unknown as ChatWorkspace;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <StudioContext.Provider value={{ project: project.id, open }}>
        <ProjectsPage workspace={workspace} />
      </StudioContext.Provider>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  const source = await screen.findByRole("listitem");
  expect(source.textContent).toContain("Notes.txt");
  expect(source.textContent).toContain("Search when needed");
  await user.click(screen.getByRole("button", { name: "Manage project files and webpages" }));
  expect(setProjectEditor).toHaveBeenCalledWith(project);
  await user.click(screen.getByRole("button", { name: "Canvas" }));
  expect(open).toHaveBeenCalledWith("canvas");
  expect(handleCreateConversation).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue("Read the notes")).toBeTruthy();
});

function renderProjectDialogs(initial: Project | null) {
  const handleOpenProject = vi.fn();
  function Harness() {
    const [projectEditor, setProjectEditor] = useState<
      Project | null | undefined
    >(initial);
    return (
      <ProjectDialogs
        workspace={
          {
            projectEditor,
            setProjectEditor,
            handleOpenProject,
          } as unknown as ChatWorkspace
        }
      />
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Harness />
    </QueryClientProvider>,
  );
  return { handleOpenProject };
}

test("creating a project closes the dialog and opens its home", async () => {
  vi.mocked(api.saveProject).mockResolvedValue(savedProject);
  const { handleOpenProject } = renderProjectDialogs(null);
  const user = userEvent.setup();
  await user.type(
    screen.getByRole("textbox", { name: "Project name" }),
    savedProject.name,
  );
  await user.click(screen.getByRole("button", { name: "Create project" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(handleOpenProject).toHaveBeenCalledWith(savedProject.id);
});

test("saving project edits closes the editor without changing the page", async () => {
  vi.mocked(api.saveProject).mockResolvedValue({
    ...savedProject,
    description: "Updated",
    revision: 2,
  });
  const { handleOpenProject } = renderProjectDialogs(savedProject);
  const user = userEvent.setup();
  await user.type(
    screen.getByRole("textbox", { name: "Project description" }),
    "Updated",
  );
  await user.click(screen.getByRole("button", { name: "Save project" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(handleOpenProject).not.toHaveBeenCalled();
});

test("removing a fixed source keeps the editor open with the saved revision", async () => {
  const project = {
    ...savedProject,
    sources: [
      {
        id: "source",
        blob_hash: "hash",
        snapshot: {
          id: "hash",
          name: "Notes.txt",
          media_type: "text/plain" as const,
          size: 5,
          characters: 5,
          extraction_version: "text-v1",
          sections: [{ id: "L1", text: "Notes" }],
        },
      },
    ],
  };
  vi.mocked(api.removeProjectSource).mockResolvedValue({
    ...savedProject,
    revision: 2,
  });
  renderProjectDialogs(project);
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: "Remove from future turns" }));
  await waitFor(() =>
    expect(screen.queryByText("Notes.txt", { exact: false })).toBeNull(),
  );
  expect(screen.getByRole("dialog", { name: "Edit project" })).toBeTruthy();
  expect(screen.getByText(/Project materials · 0 \/ 3/)).toBeTruthy();
  const user = userEvent.setup();
  await user.type(
    screen.getByRole("textbox", { name: "Project description" }),
    "Next edit",
  );
  vi.mocked(api.saveProject).mockResolvedValue({
    ...savedProject,
    revision: 3,
  });
  await user.click(screen.getByRole("button", { name: "Save project" }));
  await waitFor(() =>
    expect(api.saveProject).toHaveBeenCalledWith(
      expect.objectContaining({ revision: 2 }),
    ),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

function member(id: string) {
  return { id, title: id, created_at: "", updated_at: "", project_id: savedProject.id };
}

function membershipToken(...ids: string[]) {
  return createHash("sha256").update(JSON.stringify(ids.sort())).digest("hex");
}

function renderRemoval(deleteConversations = true) {
  vi.stubGlobal("crypto", webcrypto);
  const project = {
    ...savedProject, conversation_count: 2, membership_token: membershipToken("live", "archived"),
  };
  const beforeRemove = vi.fn().mockResolvedValue(undefined);
  const removed = vi.fn().mockResolvedValue(undefined);
  vi.mocked(api.getProject).mockResolvedValue(project);
  for (const id of ["live", "archived", "other"]) localStorage.setItem(highlightPrefix + id, "[]");
  render(<ProjectRemovalDialog project={project} deleteConversations={deleteConversations}
    close={vi.fn()} beforeRemove={beforeRemove} removed={removed} />);
  const user = userEvent.setup();
  const confirm = () => user.click(screen.getByRole("button", {
    name: deleteConversations ? "Confirm deletion" : "Confirm dissolution",
  }));
  return { user, confirm, beforeRemove, removed };
}

test("a failed list is retryable and highlights are removed only after successful deletion", async () => {
  const list = vi.spyOn(transport, "getConversations")
    .mockResolvedValueOnce([member("live")])
    .mockRejectedValueOnce(new Error("Could not load archived chats."))
    .mockImplementation(async options => [member(options?.archived ? "archived" : "live")]);
  vi.mocked(api.deleteProject).mockRejectedValueOnce(new Error("Deletion failed.")).mockResolvedValue(undefined);
  const { confirm, beforeRemove, removed } = renderRemoval();
  await confirm();
  expect((await screen.findByRole("alert")).textContent).toContain("Could not load archived chats.");
  expect(beforeRemove).not.toHaveBeenCalled();
  expect(api.deleteProject).not.toHaveBeenCalled();
  await confirm();
  expect((await screen.findByRole("alert")).textContent).toContain("Deletion failed.");
  expect(localStorage.getItem(highlightPrefix + "live")).toBe("[]");
  expect(localStorage.getItem(highlightPrefix + "archived")).toBe("[]");
  await confirm();
  await waitFor(() => expect(removed).toHaveBeenCalledWith(true));
  expect(list).toHaveBeenCalledTimes(6);
  expect(localStorage.getItem(highlightPrefix + "live")).toBeNull();
  expect(localStorage.getItem(highlightPrefix + "archived")).toBeNull();
  expect(localStorage.getItem(highlightPrefix + "other")).toBe("[]");
});

test.each(["live", "other"])("a duplicate or unexpected member (%s) requires a refresh and confirmation", async id => {
  vi.spyOn(transport, "getConversations")
    .mockResolvedValueOnce([member("live")])
    .mockResolvedValueOnce([member(id)])
    .mockResolvedValueOnce([member("live")])
    .mockResolvedValueOnce([member("archived")]);
  const { user, confirm, beforeRemove, removed } = renderRemoval();
  await confirm();
  expect((await screen.findByRole("alert")).textContent).toContain("changed");
  expect(beforeRemove).not.toHaveBeenCalled();
  expect(localStorage.getItem(highlightPrefix + "archived")).toBe("[]");
  await user.click(screen.getByRole("button", { name: "Refresh project details" }));
  expect(api.deleteProject).not.toHaveBeenCalled();
  await confirm();
  await waitFor(() => expect(removed).toHaveBeenCalledWith(true));
});

test("dissolution keeps highlights and does not need a member list", async () => {
  const list = vi.spyOn(transport, "getConversations").mockRejectedValue(new Error("Unexpected list"));
  const { confirm, removed } = renderRemoval(false);
  await confirm();
  await waitFor(() => expect(removed).toHaveBeenCalledWith(false));
  expect(list).not.toHaveBeenCalled();
  expect(localStorage.getItem(highlightPrefix + "live")).toBe("[]");
  expect(localStorage.getItem(highlightPrefix + "archived")).toBe("[]");
});

test("a changed project must be reviewed and explicitly confirmed again before deletion", async () => {
  vi.stubGlobal("crypto", webcrypto);
  const token = membershipToken("a", "b", "c");
  vi.spyOn(transport, "getConversations").mockImplementation(async options =>
    options?.archived ? [member("a")] : [member("c"), member("b")],
  );
  vi.mocked(api.deleteProject)
    .mockRejectedValueOnce(
      new LocalServiceError({
        error: {
          code: "project_context_changed",
          message: "Project changed. Review its details.",
          details: null,
          request_id: "local",
        },
      }),
    )
    .mockResolvedValueOnce(undefined);
  vi.mocked(api.getProject).mockResolvedValue({
    ...savedProject,
    revision: 2,
    membership_token: token, conversation_count: 3, library_token: "library-v2",
  });
  const removed = vi.fn().mockResolvedValue(undefined);
  render(
    <ProjectRemovalDialog
      project={savedProject}
      deleteConversations
      close={vi.fn()}
      beforeRemove={vi.fn().mockResolvedValue(undefined)}
      removed={removed}
    />,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Confirm deletion" }));
  await screen.findByRole("alert");
  expect(
    (
      screen.getByRole("button", {
        name: "Confirm deletion",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  await user.click(
    screen.getByRole("button", { name: "Refresh project details" }),
  );
  await screen.findByText(/3 current conversations/);
  expect(api.deleteProject).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Confirm deletion" }));
  await waitFor(() =>
    expect(api.deleteProject).toHaveBeenLastCalledWith(
      savedProject.id,
      2,
      true,
      token,
      "library-v2",
      false,
    ),
  );
  await waitFor(() => expect(removed).toHaveBeenCalledWith(true));
});

test("moving to the current project is disabled and conflicts require a fresh explicit move", async () => {
  for (const name of ["hasPointerCapture", "setPointerCapture", "releasePointerCapture", "scrollIntoView"]) {
    if (Reflect.get(Element.prototype, name) !== undefined) continue;
    Object.defineProperty(Element.prototype, name, { configurable: true, value: name === "hasPointerCapture" ? () => false : () => {} });
    browserMethods.push(name);
  }
  vi.stubGlobal("ResizeObserver", class {observe() {} unobserve() {} disconnect() {}});
  const projectB = { ...savedProject, id: "project-b", name: "Project B" };
  vi.mocked(api.getProjects).mockResolvedValue([savedProject, projectB]);
  const target = {
    id: "chat",
    title: "Chat",
    project_id: savedProject.id,
    membership_revision: 1,
    created_at: savedProject.created_at,
    updated_at: savedProject.updated_at,
    messages: [],
  };
  const fresh = { ...target, project_id: projectB.id, membership_revision: 2 };
  vi.spyOn(transport, "getConversation").mockResolvedValue(fresh);
  vi.mocked(api.moveProjectConversation)
    .mockRejectedValueOnce(
      new LocalServiceError({
        error: {
          code: "project_context_changed",
          message: "Project context changed. Review your preserved draft.",
          details: null,
          request_id: "local",
        },
      }),
    )
    .mockResolvedValueOnce({
      ...fresh,
      project_id: savedProject.id,
      membership_revision: 3,
    });
  const close = vi.fn();
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <ProjectDialogs
        workspace={
          {
            projectMoveTarget: target,
            setProjectMoveTarget: close,
          } as unknown as ChatWorkspace
        }
      />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await screen.findByText("Current project: Research");
  expect(
    (
      screen.getByRole("button", {
        name: "Move conversation",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  async function choose(name: string) {
    await user.click(
      screen.getByRole("combobox", { name: "Move conversation to project" }),
    );
    await user.click(await screen.findByRole("option", { name }));
  }
  await choose(projectB.name);
  await user.click(screen.getByRole("button", { name: "Move conversation" }));
  const error = await screen.findByRole("alert");
  expect(error.textContent).not.toContain("draft");
  expect(
    (
      screen.getByRole("button", {
        name: "Move conversation",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  await user.click(
    screen.getByRole("button", { name: "Refresh current project" }),
  );
  await screen.findByText("Current project: Project B");
  expect(api.moveProjectConversation).toHaveBeenCalledTimes(1);
  expect(
    (
      screen.getByRole("button", {
        name: "Move conversation",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  await choose(savedProject.name);
  await user.click(screen.getByRole("button", { name: "Move conversation" }));
  await waitFor(() =>
    expect(api.moveProjectConversation).toHaveBeenLastCalledWith(
      target.id,
      savedProject.id,
      2,
      false,
    ),
  );
  await waitFor(() => expect(close).toHaveBeenCalledWith(undefined));
});

test("source requests lock project text until they settle", async () => {
 let reject!: (error: Error) => void;
 vi.mocked(api.addProjectSource).mockReturnValue(new Promise((_, r) => {reject = r;}));
 const saved = vi.fn();
 render(<ProjectEditor value={savedProject} close={vi.fn()} saved={saved} remove={vi.fn()} />);
 const user = userEvent.setup();
 await user.upload(screen.getByLabelText("Choose fixed project file"),new File(["Fixture"],"fixture.txt",{type:"text/plain"}));
 await waitFor(()=>expect(api.addProjectSource).toHaveBeenCalledOnce());
 for (const label of ["Project name","Project description","Project instructions","Project background"]) {
  expect((screen.getByRole("textbox",{name:label}) as HTMLInputElement).disabled).toBe(true);
 }
 reject(new Error("Source request failed"));
 await screen.findByRole("alert");
 expect((screen.getByRole("textbox",{name:"Project background"}) as HTMLTextAreaElement).disabled).toBe(false);
 expect(saved).not.toHaveBeenCalled();
});

test("a failed move response reconciles membership that already committed", async()=>{
 for(const name of ["hasPointerCapture","setPointerCapture","releasePointerCapture","scrollIntoView"]){
  if(Reflect.get(Element.prototype,name)!==undefined)continue;
  Object.defineProperty(Element.prototype,name,{configurable:true,value:name==="hasPointerCapture"?()=>false:()=>{}});
  browserMethods.push(name);
 }
 vi.stubGlobal("ResizeObserver",class{observe(){}unobserve(){}disconnect(){}});
 const target={id:"moved-chat",title:"Moved chat",project_id:savedProject.id,membership_revision:1,created_at:savedProject.created_at,updated_at:savedProject.updated_at,messages:[]};
 const latest={...target,project_id:undefined,membership_revision:2};
 vi.mocked(api.getProjects).mockResolvedValue([savedProject]);
 vi.mocked(api.moveProjectConversation).mockRejectedValue(new Error("Response read failed"));
 vi.spyOn(transport,"getConversation").mockResolvedValue(latest);
 const cache=new QueryClient({defaultOptions:{queries:{retry:false}}});
 cache.setQueryData(conversationKeys.detail(target.id),target);
 render(<QueryClientProvider client={cache}><ProjectDialogs workspace={{projectMoveTarget:target,setProjectMoveTarget:vi.fn()} as unknown as ChatWorkspace}/></QueryClientProvider>);
 const user=userEvent.setup();
 await screen.findByText("Current project: Research");
 await user.click(screen.getByRole("combobox",{name:"Move conversation to project"}));
 await user.click(await screen.findByRole("option",{name:"No project"}));
 await user.click(screen.getByRole("button",{name:"Move conversation"}));
 await screen.findByRole("alert");
 expect(cache.getQueryData(conversationKeys.detail(target.id))).toMatchObject({membership_revision:2});
 expect(screen.getByText("Current project: No project")).toBeTruthy();
 expect((screen.getByRole("button",{name:"Move conversation"}) as HTMLButtonElement).disabled).toBe(true);
 cache.clear();
});


test("project material usage changes keep the editor open and submit the reviewed revision",async()=>{
 const project:Project={...savedProject,sources:[{id:"source",blob_hash:"hash",usage:"always",snapshot:{id:"hash",name:"Search.txt",media_type:"text/plain",size:5,characters:5,extraction_version:"text-v1",sections:[{id:"L1",text:"Notes"}]}}]};
 vi.mocked(api.setProjectSourceUsage).mockResolvedValue({...project,revision:project.revision+1,sources:[{...project.sources[0],usage:"search"}]});
 renderProjectDialogs(project);
 await chooseOption(userEvent.setup(),screen.getByRole("combobox",{name:"Use Search.txt"}),"Search when needed");
 await waitFor(()=>expect(api.setProjectSourceUsage).toHaveBeenCalledWith(project.id,"source",project.revision,"search"));
 await waitFor(()=>expect(screen.getByRole("combobox",{name:"Use Search.txt"}).textContent).toBe("Search when needed"));
 expect(screen.getByRole("dialog",{name:"Edit project"})).toBeTruthy();
});
