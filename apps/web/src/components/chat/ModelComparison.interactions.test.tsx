// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { liveTurnFromBatch } from "@/lib/chat/live-turn";
import { createWorkspaceFixture } from "@/test/workspace-fixture";
import { ConversationPanel } from "./ConversationPanel";
import { AnswerToolsContext } from "./AnswerActions";
import { StudioContext } from "../studio/StudioContext";
import { RetainTurn } from "@/hooks/chat/use-retained-turn";
import { ModelComparisonResultGrid, useComparisonTabs } from "./ModelComparison";
import { englishConversationCopy } from "@/messages";
import { ArenaContext, BlindToggle, useArenaState } from "../studio/Arena";
import { draftInputs } from "./DraftContext";

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

test("the review link counts explicit attachments separately from normal draft text", () => {
  const snapshot = {
    id: "source", name: "notes", size: 12, characters: 4, sections: [],
    extraction_version: "test", media_type: "text/plain" as const,
  };
  expect(draftInputs([], false, false)).toBe("");
  expect(draftInputs([
    { key: "1", name: snapshot.name, snapshot },
    { key: "2", name: "memory", snapshot: { ...snapshot, memory: { id: "saved", scope: "project", revision: 1 } } },
  ], true, true)).toBe("1 file · 1 memory · Project · History");
});

test("linked long replies follow normalized scroll progress and column focus leaves context alone", async () => {
  const { completedBatch, completedView } = createWorkspaceFixture(2);
  const select = vi.fn();
  const user = userEvent.setup();
  const { container } = render(<ConversationPanel view={completedView} generationBatches={[completedBatch]} onSelectAnswer={select} />);
  expect(screen.getByText("No verification data")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Sync scroll" }));
  const [a, b] = container.querySelectorAll<HTMLElement>("[data-comparison-scroll]");
  for (const [el, height] of [[a, 500], [b, 900]] as const) {
    Object.defineProperties(el, { scrollHeight: { value: height }, clientHeight: { value: 100 } });
  }
  a.scrollTop = 100;
  fireEvent.scroll(a);
  expect(b.scrollTop).toBe(200);
  b.scrollTop = 600;
  fireEvent.scroll(b);
  expect(a.scrollTop).toBe(300);
  await user.click(screen.getByRole("button", { name: /Focus column.*model-two/ }));
  expect(screen.getByRole("radio", { name: /model-two/ }).getAttribute("aria-checked")).toBe("true");
  expect(container.querySelector("[data-comparison-scroll]")).toBeNull();
  await user.click(screen.getByRole("button", { name: /Show all columns.*model-two/ }));
  expect(container.querySelectorAll("[data-comparison-scroll]")).toHaveLength(2);
  expect(select).not.toHaveBeenCalled();
});

test("a comparison distinguishes gateway receipts, model receipts and failed checks", () => {
  const { completedBatch, completedView } = createWorkspaceFixture(2);
  const [one, two] = completedBatch.targets;
  one.generation.verification = { status: "verified_model", signature_kind: "provider_tee" };
  two.generation.verification = { status: "verified_gateway", signature_kind: "gateway" };
  const { rerender } = render(<ConversationPanel view={completedView} generationBatches={[completedBatch]} />);
  expect(screen.getByText("1 gateway-verified")).toBeTruthy();
  expect(screen.getByText("1 model-verified")).toBeTruthy();
  two.generation.verification = { status: "failed" };
  rerender(<ConversationPanel view={completedView} generationBatches={[completedBatch]} />);
  expect(screen.getByText("1 failed verification")).toBeTruthy();
  expect(screen.queryByText("1 gateway-verified")).toBeNull();
});

test("viewing a streaming comparison reply survives reconciliation without choosing context", async () => {
  const user = userEvent.setup();
  const { conversation, pendingBatch, completedBatch, completedView } = createWorkspaceFixture(2);
  const select = vi.fn();
  const cancel = vi.fn();
  const liveTurn = liveTurnFromBatch(conversation.id, "A test prompt", pendingBatch);
  const { container, rerender } = render(
    <ConversationPanel
      view={conversation}
      liveTurn={liveTurn}
      generationBatch={pendingBatch}
      onSelectAnswer={select}
      onCancelTarget={cancel}
    />,
  );

  const viewed = () => container.querySelector<HTMLElement>('[data-viewed="true"]')!;
  const first = viewed();
  expect(first.dataset.pagePosition).toBe("0");
  const second = screen.getByRole("radio", { name: /model-two/ });
  await user.click(second);
  expect(viewed().id).toBe(second.getAttribute("aria-controls"));
  expect(first.isConnected).toBe(true);
  expect(first.dataset.viewed).toBe("false");
  expect(select).not.toHaveBeenCalled();
  expect(cancel).not.toHaveBeenCalled();
  await user.click(within(viewed()).getByRole("button", { name: "Stop generation" }));
  expect(cancel).toHaveBeenCalledWith(pendingBatch.id, pendingBatch.targets[1].generation.id);

  rerender(
    <ConversationPanel
      view={completedView}
      generationBatches={[completedBatch]}
      onSelectAnswer={select}
    />,
  );
  expect(viewed().dataset.pagePosition).toBe("1");
  expect(within(viewed()).getByText("Answer from model-two")).toBeTruthy();
  expect(within(viewed()).getByRole("heading", { level: 3, name: /model-two/ })).toBeTruthy();
  expect(select).not.toHaveBeenCalled();
  await user.click(within(viewed()).getByRole("button", { name: "Use as context" }));
  expect(select).toHaveBeenCalledExactlyOnceWith(completedBatch.id, completedBatch.targets[1].generation.id);
});

test("frozen comparisons open on the saved reply and retain it while reading other models", async () => {
  const user = userEvent.setup();
  const { completedBatch, completedView } = createWorkspaceFixture(2);
  completedBatch.context_frozen = true;
  completedBatch.selected_generation_id = completedBatch.targets[1].generation.id;
  const { container } = render(
    <ConversationPanel
      view={completedView}
      generationBatches={[completedBatch]}
      onSelectAnswer={vi.fn()}
    />,
  );

  const selected = screen.getByRole("radio", { name: /model-two.*Selected for context/ });
  expect(selected.getAttribute("aria-checked")).toBe("true");
  await user.click(selected);
  await user.keyboard("{ArrowLeft>}");
  await waitFor(() => expect(selected.getAttribute("aria-checked")).toBe("false"));
  await user.keyboard("{/ArrowLeft}");
  expect(container.querySelector('[data-viewed="true"]')?.textContent).toContain("Answer from model-one");
  expect(container.querySelector(".model-answer-card--selected")?.textContent).toContain("Answer from model-two");
  expect(screen.queryByRole("button", { name: "Use as context" })).toBeNull();
});

test("all four targets stay mounted and matching model IDs remain distinguishable by provider", async () => {
  const user = userEvent.setup();
  const { pendingBatch, conversation } = createWorkspaceFixture(2);
  pendingBatch.targets.push(...pendingBatch.targets.map((target) => ({
    ...target,
    provider_id: "second-provider",
    id: target.id + "-second",
    position: target.position + 2,
    generation: {
      ...target.generation,
      id: target.generation.id + "-second",
      snapshot: {
        ...target.generation.snapshot,
        provider_id: "second-provider",
        provider_name: "Other Provider",
      },
    },
  })));
  const { container } = render(
    <ConversationPanel
      view={conversation}
      liveTurn={liveTurnFromBatch(conversation.id, "A test prompt", pendingBatch)}
      generationBatch={pendingBatch}
    />,
  );

  expect(screen.getAllByRole("radio")).toHaveLength(4);
  await user.click(screen.getByRole("radio", { name: /model-two.*Other Provider/ }));
  expect(container.querySelector('[data-viewed="true"]')?.getAttribute("data-page-position")).toBe("3");
  expect(container.querySelectorAll(".model-answer-card")).toHaveLength(4);
});

test("a new conversation search reveals the matching model without locking the view", async () => {
  const user = userEvent.setup();
  const { completedBatch, completedView } = createWorkspaceFixture(2);
  completedBatch.selected_generation_id = completedBatch.targets[0].generation.id;
  const props = { view: completedView, generationBatches: [completedBatch] };
  const { container, rerender } = render(<ConversationPanel {...props} />);
  container.querySelector<HTMLElement>(".message-list")!.scrollTo = vi.fn();
  const navigation = {
    conversationId: completedView.id,
    messageId: completedBatch.targets[1].generation.assistant_message_id!,
    requestId: "first-search",
  };

  rerender(<ConversationPanel {...props} navigation={navigation} />);
  const viewed = () => container.querySelector('[data-viewed="true"]')?.textContent;
  expect(viewed()).toContain("Answer from model-two");
  await user.click(screen.getByRole("radio", { name: /model-one/ }));
  expect(viewed()).toContain("Answer from model-one");
  rerender(<ConversationPanel {...props} navigation={{ ...navigation, requestId: "second-search" }} />);
  expect(viewed()).toContain("Answer from model-two");
  expect(container.querySelector(".model-answer-card--selected")?.textContent).toContain("Answer from model-one");
});

test("an unsuccessful target remains retryable independently of the reply chosen for context", async () => {
  const user = userEvent.setup();
  const { completedBatch, completedView } = createWorkspaceFixture(2);
  const target = completedBatch.targets[1];
  completedBatch.state = "completed_with_errors";
  completedBatch.selected_generation_id = completedBatch.targets[0].generation.id;
  target.generation.state = "failed";
  delete target.generation.assistant_message_id;
  completedView.messages.pop();
  const retry = vi.fn();
  const select = vi.fn();
  const props = {
    view: completedView,
    generationBatches: [completedBatch],
    onRetry: retry,
    onSelectAnswer: select,
  };
  const { rerender } = render(<ConversationPanel {...props} />);
  await user.click(screen.getByRole("radio", { name: /model-two.*failed/ }));
  await user.click(screen.getByRole("button", { name: "Retry generation" }));
  expect(retry).toHaveBeenCalledExactlyOnceWith(completedBatch.id, target.id);
  expect(select).not.toHaveBeenCalled();
  rerender(<ConversationPanel {...props} execution={{ localOnly: true, setLocalOnly: vi.fn(), openLocalModels: vi.fn() }} />);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Retry generation" }).disabled).toBe(true);
});

function narrowReadingColumn() {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return new DOMRect(0, 0, this.hasAttribute("data-message-content") ? 320 : 0, 0);
  });
}

test.each(["regular", "focus", "quick"])("%s compact comparisons separate reading from the next turn", async surface => {
  narrowReadingColumn();
  const user = userEvent.setup();
  const { completedBatch, completedView } = createWorkspaceFixture(2);
  const onSelectAnswer = vi.fn();
  const onSkipContext = vi.fn();
  const props = {
    view: completedView, onSelectAnswer, onSkipContext, generationBatches: [completedBatch],
    focusMode: surface === "focus", quickPanel: surface === "quick",
    onDraftChange: vi.fn(), onSend: vi.fn(),
  };
  const { rerender } = render(<ConversationPanel {...props} />);
  expect(screen.getByText(/No reply chosen/)).toBeTruthy();
  const viewed = screen.getByRole("radio", { name: /model-two/ });
  await user.click(viewed);
  expect(onSelectAnswer).not.toHaveBeenCalled();
  const use = screen.getByRole("button", { name: /Use this reply.*model-two/ });
  use.focus();
  await user.keyboard("{Enter}");
  expect(onSelectAnswer).toHaveBeenCalledExactlyOnceWith(completedBatch.id, completedBatch.targets[1].generation.id);
  expect(onSkipContext).not.toHaveBeenCalled();
  expect(props.onSend).not.toHaveBeenCalled();

  const selected = { ...completedBatch, selected_generation_id: completedBatch.targets[1].generation.id };
  rerender(<ConversationPanel {...props} generationBatches={[selected]} />);
  expect(screen.queryByRole("button", { name: /Use this reply/ })).toBeNull();
  await user.click(screen.getByRole("radio", { name: /model-one/ }));
  expect(screen.getByText(/model-two/, { selector: '[data-next-context="selected"] strong' })).toBeTruthy();
  expect(screen.getByRole("button", { name: /Use this reply.*model-one/ })).toBeTruthy();
  expect(onSelectAnswer).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Skip this turn" }));
  expect(onSkipContext).toHaveBeenCalledExactlyOnceWith(completedBatch.id);
  rerender(<ConversationPanel {...props} generationBatches={[{ ...completedBatch, context_skipped: true }]} />);
  expect(screen.getByText("Turn skipped")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Skip this turn" })).toBeNull();
});

test("a failed or unverified target cannot replace an earlier selected answer", async () => {
  narrowReadingColumn();
  const user = userEvent.setup();
  const { completedBatch, completedView } = createWorkspaceFixture(2);
  const props = {
    view: completedView, generationBatches: [completedBatch],
    onSelectAnswer: vi.fn(), onSkipContext: vi.fn(), onDraftChange: vi.fn(), onSend: vi.fn(),
  };
  const first = completedBatch.targets[0].generation;
  completedBatch.selected_generation_id = "original";
  completedBatch.selected_answer = {
    generation_id: "original", assistant_message_id: "original-answer",
    model_id: first.snapshot.model_id, provider_name: first.snapshot.provider_name,
  };
  first.snapshot.provider_kind = "nearai";
  first.verification = { status: "failed" };
  const { rerender } = render(<ConversationPanel {...props} />);
  expect(screen.getByText(/Earlier reply/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Use this reply/ })).toBeNull();
  expect(screen.getAllByRole<HTMLButtonElement>("button", { name: "Use as context" })[0].disabled).toBe(true);
  await user.click(screen.getByRole("radio", { name: /model-two/ }));
  expect(screen.getByRole("button", { name: /Use this reply.*model-two/ })).toBeTruthy();
  rerender(<ConversationPanel {...props} navigationBusy />);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: /Use this reply/ }).disabled).toBe(true);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Skip this turn" }).disabled).toBe(true);
  rerender(<ConversationPanel {...props} generationBatches={[{ ...completedBatch, context_frozen: true }]} />);
  expect(screen.queryByRole("button", { name: /Use this reply|Skip this turn/ })).toBeNull();
  expect(props.onSelectAnswer).not.toHaveBeenCalled();
});

test("blind comparisons withhold model identities and shortcuts until revealed", async () => {
  narrowReadingColumn();
  const user = userEvent.setup();
  const { completedBatch, completedView } = createWorkspaceFixture(2);
  const select = vi.fn();
  function BlindFixture() {
    const arena = useArenaState();
    return (
      <ArenaContext.Provider value={arena}>
        <BlindToggle />
        <ConversationPanel view={completedView} generationBatches={[completedBatch]}
          onSelectAnswer={select} onSkipContext={vi.fn()} />
      </ArenaContext.Provider>
    );
  }
  const { container } = render(<BlindFixture />);
  await user.click(screen.getByRole("checkbox", { name: "Blind comparison" }));
  const context = container.querySelector("[data-next-context]")!;
  expect(context.textContent).toContain("Reveal models");
  expect(context.outerHTML).not.toMatch(/model-one|model-two|Test Provider|data-use-viewed/);
  await user.click(screen.getByRole("button", { name: "Reveal models" }));
  expect(screen.getByRole("button", { name: /Use this reply.*model-one/ })).toBeTruthy();
  expect(select).not.toHaveBeenCalled();
});

test("a narrow Arena vote opens the winning tab without selecting it for context", async () => {
  narrowReadingColumn();
  const user = userEvent.setup();
  const { completedBatch, completedView } = createWorkspaceFixture(2);
  const select = vi.fn();
  const skip = vi.fn();
  function Fixture() {
    const arena = useArenaState();
    return (
      <ArenaContext.Provider value={arena}>
        <ConversationPanel view={completedView} generationBatches={[completedBatch]}
          onSelectAnswer={select} onSkipContext={skip} />
      </ArenaContext.Provider>
    );
  }
  const { container } = render(<Fixture />);
  expect(screen.getByRole("radio", { name: /model-one/, checked: true })).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Arena" }));
  const cards = await screen.findAllByRole("article", { name: /Answer [AB]/ });
  const second = cards.find(card => card.dataset.generationTarget === completedBatch.targets[1].id)!;
  const label = second.getAttribute("aria-label")!;
  await user.click(within(second).getByRole("button", { name: "Pick " + label }));
  expect(container.querySelector('[data-viewed="true"]')?.textContent).toContain("Your pick");
  expect(screen.getByRole("radio", { name: /model-two/, checked: true }).getAttribute("aria-label")).toContain(label);
  expect(screen.getByRole("button", { name: /Use this reply.*model-two/ })).toBeTruthy();
  expect(screen.getByText(/No reply chosen/)).toBeTruthy();
  expect(select).not.toHaveBeenCalled();
  expect(skip).not.toHaveBeenCalled();
});

test("Arena reveals the voted card while a different answer can be chosen for context", async () => {
  const user = userEvent.setup();
  const { completedBatch, completedView } = createWorkspaceFixture(2);
  const select = vi.fn();
  const open = vi.fn();
  function Fixture() {
    const arena = useArenaState();
    const tabs = useComparisonTabs(completedView.id);
    return (
      <ArenaContext.Provider value={arena}>
        <StudioContext.Provider value={{ project: "", open }}>
          <ModelComparisonResultGrid tabs={tabs} batch={completedBatch} onSelectAnswer={select}
            messages={completedView.messages} copy={englishConversationCopy} />
        </StudioContext.Provider>
      </ArenaContext.Provider>
    );
  }
  render(<Fixture />);
  await user.click(screen.getByRole("button", { name: "Personal picks" }));
  expect(open).toHaveBeenCalledWith("arena");
  await user.click(screen.getByRole("button", { name: "Arena", pressed: false }));
  const anonymous = await screen.findByRole("article", { name: "Answer B" });
  expect(screen.queryByRole("button", { name: "Use as context" })).toBeNull();
  expect(screen.queryByRole("radiogroup", { name: "View a reply" })).toBeNull();
  const votedTarget = anonymous.getAttribute("data-generation-target");
  await user.click(within(anonymous).getByRole("button", { name: "Pick Answer B" }));
  expect(select).not.toHaveBeenCalled();
  const voted = screen.getByText("Your pick").closest("article")!;
  expect(voted.getAttribute("data-generation-target")).toBe(votedTarget);
  expect(within(voted).getByText("Answer B")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Arena" })).toBeNull();
  const other = completedBatch.targets.find(target => target.id !== votedTarget)!;
  const otherCard = screen.getByText("Answer A").closest("article")!;
  await user.click(within(otherCard).getByRole("button", { name: "Use as context" }));
  expect(select).toHaveBeenCalledExactlyOnceWith(completedBatch.id, other.generation.id);
});

test("a replacement attempt and a reloaded model vote never inherit the picked answer badge", async () => {
  const user = userEvent.setup();
  const { completedBatch, completedView } = createWorkspaceFixture(2);
  const key = "cove.arena.vote." + completedBatch.client_request_id;
  const target = completedBatch.targets[1];
  const replacement = {
    ...target.generation, id: "new-attempt", assistant_message_id: "new-answer",
  };
  function Fixture({ retry = false }: { retry?: boolean }) {
    const arena = useArenaState();
    const tabs = useComparisonTabs(completedView.id);
    const batch = retry ? {
      ...completedBatch, targets: [completedBatch.targets[0], { ...target, generation: replacement }],
    } : completedBatch;
    const messages = completedView.messages.map(message =>
      retry && message.id === target.generation.assistant_message_id
        ? { ...message, id: "new-answer", body: "A different reply" }
        : message);
    return (
      <ArenaContext.Provider value={arena}>
        <ModelComparisonResultGrid tabs={tabs} batch={batch}
          messages={messages} copy={englishConversationCopy} />
      </ArenaContext.Provider>
    );
  }
  const { rerender } = render(<Fixture />);
  await user.click(screen.getByRole("button", { name: "Arena" }));
  const cards = await screen.findAllByRole("article", { name: /Answer [AB]/ });
  const second = cards.find(card => card.dataset.generationTarget === target.id)!;
  await user.click(within(second).getByRole("button", { name: /Pick Answer/ }));
  expect(screen.getByText("Your pick")).toBeTruthy();
  const label = localStorage.getItem(key);
  expect(label).toBe(target.model_id + " · " + target.generation.snapshot.provider_name);
  rerender(<Fixture retry />);
  expect(screen.queryByText("Your pick")).toBeNull();
  expect(screen.getByText("Picked model · " + label)).toBeTruthy();
  rerender(<Fixture key="reload" />);
  expect(screen.queryByText("Your pick")).toBeNull();
  expect(screen.getByText("Picked model · " + label)).toBeTruthy();
});

test("a comparison keeps its unsaved passages mounted until they reach the canvas", async () => {
  const user = userEvent.setup();
  const { completedBatch, completedView } = createWorkspaceFixture(2);
  const release = vi.fn();
  const retain = vi.fn(() => release);
  const append = vi.fn(() => true);
  const appendDraft = vi.fn();
  function Fixture() {
    const arena = useArenaState();
    const tabs = useComparisonTabs(completedView.id);
    return (
      <RetainTurn.Provider value={retain}>
        <ArenaContext.Provider value={arena}>
          <AnswerToolsContext.Provider value={{ busy: false, ask: vi.fn(), edit: vi.fn(), append }}>
            <StudioContext.Provider value={{ project: "", open: vi.fn(), appendDraft }}>
              <ModelComparisonResultGrid tabs={tabs} batch={completedBatch}
                messages={completedView.messages} copy={englishConversationCopy} />
            </StudioContext.Provider>
          </AnswerToolsContext.Provider>
        </ArenaContext.Provider>
      </RetainTurn.Provider>
    );
  }
  render(<Fixture />);
  await user.click(await screen.findByRole("button", { name: "Best of both" }));
  expect(retain).not.toHaveBeenCalled();
  await user.click(screen.getByRole("checkbox", { name: /Answer from model-two/ }));
  expect(retain).toHaveBeenCalledOnce();
  const compare = screen.getByRole<HTMLButtonElement>("button", { name: "Compare passages" });
  expect(compare.disabled).toBe(true);
  const first = screen.getByRole("checkbox", { name: /Answer from model-one/ });
  await user.click(first);
  await user.click(compare);
  const differences = within(screen.getByRole("region", { name: "Selected passage differences" }));
  expect(appendDraft).not.toHaveBeenCalled();
  await user.click(differences.getByRole("button", { name: "Draft differences" }));
  expect(appendDraft).toHaveBeenCalledWith(expect.stringContaining("Answer from model-two"));
  await user.click(first);
  await user.click(screen.getByRole("button", { name: "Arena" }));
  expect(screen.queryByRole("button", { name: "Add to canvas" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Compare" }));
  expect(screen.getByRole("checkbox", { name: /Answer from model-two/, checked: true })).toBeTruthy();
  expect(release).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Add to canvas" }));
  expect(append).toHaveBeenCalledWith(expect.anything(), "Answer from model-two");
  expect(release).toHaveBeenCalledOnce();
});
