import { useIntentModel } from "@/api/hooks/useIntentModel";
import { IntentModelControls } from "../settings/IntentModelSettings";
import { useStudio } from "../studio/StudioContext";
import { useLayoutEffect, useRef, useState } from "react";
import { Bookmark, LayoutGrid, Plus, Wrench, X } from "lucide-react";
import type { LocalMemory, LocalSuggestions, MemoryScope, PreparedWebSource } from "@cove/api-contract";
import { releaseWebSource } from "@/api";
import { localSuggestions } from "@/api/local-suggestions";
import { Button } from "@/components/ui/button";
import { ConfirmationDialog } from "@/components/ui/ConfirmationDialog";
import { Dialog, DialogContent, DialogOverlay } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useWorkspaceActive } from "@/lib/workspace-active";
import {
  CorrectionEditor,
  MemoryEditor,
  SuggestionSettings,
  kindLabel,
  memoryKey,
  scopeLabel,
} from "./LocalSuggestionsForms";

type Props = {
  conversationId: string;
  projectId?: string;
  draft: string;
  destinations: string[];
  disabled: boolean;
  initialPage?: "matches" | "memories" | "settings";
  proposedMemories?: string[];
  onDismissProposal?: (text: string) => void;
  onClose: () => void;
  onApp?: (id: string) => void;
  onSkill: (id: string) => void;
  onAttach: (source: PreparedWebSource) => boolean;
};

const kinds = { skill: Wrench, app: LayoutGrid, memory: Bookmark };
const pages = { matches: "Matches", memories: "Memories", train: "Improve", settings: "Settings" };
type Page = keyof typeof pages;
type Review = { action: "attach" | "delete"; memory: LocalMemory } | { action: "reset" };

function reviewCopy(item: Review, scope: string, destinations: string[]) {
  if (item.action === "reset")
    return {
      title: "Clear training examples?",
      description: `This removes the saved examples for ${scope}. Saved memories stay on this Mac.`,
      confirmLabel: "Clear training examples",
    };
  if (item.action === "delete")
    return {
      title: "Delete memory?",
      description: `Saved messages keep their attached copies.\n\n${item.memory.text}`,
      confirmLabel: "Delete memory",
    };
  const recipients = destinations.length ? destinations.join(", ") : "the models you choose";
  return {
    title: "Attach memory to this draft?",
    description: `Sending this draft will share the text below with ${recipients}. The preview expires in 15 minutes.\n\n${item.memory.text}`,
    confirmLabel: "Attach memory",
  };
}

export function LocalSuggestionsDialog(props: Props) {
  const active = useWorkspaceActive();
  if (!active || props.disabled) return null;
  // A replacement draft or destination needs a fresh review and its own request lifetime.
  const { conversationId, projectId, draft, destinations } = props;
  const identity = JSON.stringify([conversationId, projectId, draft, destinations]);
  return <Suggestions key={identity} {...props} />;
}

function Suggestions({
  conversationId,
  projectId,
  draft,
  destinations,
  onClose,
  onApp,
  onAttach,
  onSkill,
  initialPage,
  proposedMemories = [],
  onDismissProposal,
}: Props) {
  const { model } = useIntentModel();
  const characters = Array.from(draft.trim());
  const query = characters.slice(0, 512).join("");
  const scope = projectId ? "this project" : "all chats outside projects";
  const scopes: MemoryScope[] = ["global"];
  if (projectId) scopes.unshift("project");
  if (conversationId) scopes.unshift("conversation");
  const [dismissed, setDismissed] = useState<string[]>([]);
  const seen = new Set(dismissed);
  const proposals = proposedMemories
    .filter((text) => {
      const key = memoryKey(text);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 3);
  const studio = useStudio();
  const [page, setPage] = useState<Page>(
    initialPage ?? (query && !proposals.length ? "matches" : "memories"),
  );
  const [filter, setFilter] = useState("");
  const [editor, setEditing] = useState<{ memory?: LocalMemory; proposal?: string }>();
  const editing = editor?.proposal && !proposals.includes(editor.proposal) ? undefined : editor;
  const [review, setReview] = useState<Review>();
  const [data, setData] = useState<LocalSuggestions>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const active = useRef<AbortController | undefined>(undefined);

  async function work(label: string, perform: (signal: AbortSignal) => Promise<void>) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setBusy(label);
    setError("");
    setNotice("");
    try {
      await perform(controller.signal);
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(
          reason instanceof Error ? reason.message : "The local operation failed. Please try again.",
        );
      }
    } finally {
      if (!controller.signal.aborted) setBusy("");
    }
  }

  function inspect(semantic = false) {
    void work(semantic ? "Searching by meaning…" : "Checking this Mac…", async (signal) => {
      const result = await localSuggestions.inspect(conversationId, query, semantic, signal, projectId);
      if (signal.aborted) return;
      setData(result);
      if (semantic && !result.semantic_used)
        setNotice("Semantic search was unavailable. Showing standard matches.");
    });
  }

  useLayoutEffect(() => {
    if (page !== "settings" && page !== "memories" && !model?.installed) {
      setData(undefined);
      setBusy("");
    } else if (page !== "settings") {
      inspect();
    }
    return () => active.current?.abort();
  }, [model?.revision]);

  function close() {
    active.current?.abort();
    onClose();
  }

  function changePage(next: Page) {
    setPage(next);
    setEditing(undefined);
    setError("");
    setNotice("");
  }

  function dismissProposal(text: string) {
    setDismissed((previous) => [...previous, memoryKey(text)]);
    onDismissProposal?.(text);
  }

  function update(
    operation: () => Promise<unknown>,
    message: string,
    next: Page = page,
    savedProposal?: string,
  ) {
    void work("Updating suggestions…", async (signal) => {
      await operation();
      if (signal.aborted) return;
      if (savedProposal) dismissProposal(savedProposal);
      changePage(next);
      setFilter("");
      setData(undefined);
      setNotice(message);
      const result = await localSuggestions.inspect(conversationId, query, false, signal, projectId);
      if (!signal.aborted) setData(result);
    });
  }

  function confirm(item: Review) {
    setReview(undefined);
    if (item.action === "reset") {
      update(() => localSuggestions.reset(conversationId, projectId), "Training examples cleared.");
    } else if (item.action === "delete") {
      update(() => localSuggestions.remove(conversationId, item.memory, projectId), "Memory deleted.");
    } else {
      void work("Preparing memory…", async (signal) => {
        const source = await localSuggestions.prepare(conversationId, item.memory, signal, projectId);
        if (signal.aborted) {
          void releaseWebSource(source.source_token).catch(() => undefined);
          return;
        }
        if (!onAttach(source)) {
          throw new Error("Check for a duplicate or remove another source to make room, then try again.");
        }
        close();
      });
    }
  }

  const matches = data?.matches.filter((match) => match.kind !== "app" || onApp) ?? [];
  const term = filter.trim().toLowerCase();
  const memories = data?.memories.filter((entry) => !term || entry.text.toLowerCase().includes(term)) ?? [];
  const locked = Boolean(busy);
  return (
    <Dialog
      open
      label="Local suggestions"
      onClose={close}
      className="fixed inset-0 z-80 flex items-center justify-center p-2 sm:p-4"
    >
      <DialogOverlay />
      <DialogContent className="flex max-h-full w-full max-w-xl flex-col overflow-hidden rounded-2xl text-sm [@media(max-height:300px)]:overflow-y-auto">
        <header className="shrink-0 space-y-2 border-b border-border px-3 py-3 sm:px-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Local suggestions</h2>
            <Button type="button" size="icon-sm" variant="ghost" onClick={close} aria-label="Close">
              <X aria-hidden="true" />
            </Button>
          </div>
          {!editing && (
            <div className="flex flex-wrap gap-1" role="group" aria-label="Suggestion views">
              {(Object.keys(pages) as Page[]).map((key) => (
                <Button
                  key={key}
                  type="button"
                  size="sm"
                  variant={page === key ? "secondary" : "ghost"}
                  aria-pressed={page === key}
                  disabled={locked}
                  onClick={() => {
                    changePage(key);
                    if (!data && (key === "memories" || (key !== "settings" && model?.installed))) inspect();
                  }}
                >
                  {pages[key]}
                </Button>
              ))}
            </div>
          )}
          {busy && (
            <p role="status" className="text-xs text-muted-foreground">
              {busy}
            </p>
          )}
          {notice && !locked && (
            <p role="status" className="text-xs text-muted-foreground">
              {notice}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {!data && error && (
            <Button type="button" size="sm" variant="outline" onClick={() => inspect()}>
              Retry
            </Button>
          )}
        </header>
        <div
          key={editing ? "editor" : page}
          className="min-h-0 space-y-4 overflow-y-auto overscroll-contain px-3 py-4 [overflow-wrap:anywhere] sm:px-5 [@media(max-height:300px)]:flex-none"
        >
          {!model?.installed && page !== "memories" && (
            <section className="space-y-2" aria-label="Cove Intent">
              <h3 className="font-medium">Cove Intent</h3>
              <IntentModelControls />
            </section>
          )}
          {model?.installed && page === "settings" && <SuggestionSettings />}
          {model?.installed && data && page === "matches" && (
            <>
              {query && (
                <p className="line-clamp-3 whitespace-pre-wrap rounded-xl bg-muted px-3 py-2 leading-relaxed">
                  {query}
                </p>
              )}
              <p className="text-xs leading-relaxed text-muted-foreground">
                {query
                  ? "Matched on this Mac. Choose what to open or attach."
                  : "Type a message in the chat to see matching skills, apps, and memories."}
                {characters.length > 512 && " Only the first 512 characters were checked."}
              </p>
              {query && !matches.length && (
                <p className="rounded-xl bg-muted p-3">
                  No close matches. You can send your draft as usual.
                </p>
              )}
              {matches.map((match) => {
                const Icon = kinds[match.kind];
                const entry = match.kind === "memory" && data.memories.find((item) => item.id === match.id);
                if (match.kind === "memory" && !entry) return null;
                const name = entry ? scopeLabel[entry.scope] : match.name;
                return (
                  <article key={match.kind + match.id} className="flex flex-wrap items-start gap-3">
                    <span className="rounded-xl bg-muted p-2">
                      <Icon aria-hidden="true" className="size-4" />
                    </span>
                    <div className="min-w-32 flex-1">
                      <p className="text-xs text-muted-foreground">{kindLabel[match.kind]}</p>
                      <h3 className="font-medium">{name}</h3>
                      <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                        {entry ? entry.text : match.description}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={locked}
                      aria-label={(entry ? "Review memory in " : "Open ") + name}
                      onClick={() => {
                        if (entry) return setReview({ action: "attach", memory: entry });
                        close();
                        if (match.kind === "app") onApp?.(match.id);
                        else onSkill(match.id);
                      }}
                    >
                      {entry ? "Review" : "Open"}
                    </Button>
                  </article>
                );
              })}
              {data.semantic_used ? (
                <p className="text-xs text-muted-foreground">Matched with a local embedding model.</p>
              ) : (
                query &&
                data.semantic_available && (
                  <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={locked}
                      onClick={() => inspect(true)}
                    >
                      Search by meaning
                    </Button>
                    <p className="min-w-36 flex-1 text-xs text-muted-foreground">
                      Loading the local embedding model may unload your local chat model.
                    </p>
                  </div>
                )
              )}
            </>
          )}
          {page === "memories" && studio && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={locked}
              onClick={() => {
                close();
                studio.open("memory");
              }}
            >
              Manage named and paused memories
            </Button>
          )}
          {data &&
            page === "memories" &&
            (editing ? (
              <MemoryEditor
                memory={editing.memory}
                proposal={editing.proposal}
                existing={data.memories}
                scopes={scopes}
                busy={locked}
                cancel={() => changePage("memories")}
                save={(text, scope) =>
                  update(
                    () =>
                      localSuggestions.save(conversationId, { ...editing.memory, scope, text }, projectId),
                    "Memory saved.",
                    "memories",
                    editing.proposal,
                  )
                }
              />
            ) : (
              <>
                {proposals.length > 0 && (
                  <section aria-label="Suggested memories" className="space-y-2 rounded-xl bg-muted p-3">
                    <h3 className="font-medium">From your draft · {proposals.length} to review</h3>
                    <p className="whitespace-pre-wrap">{proposals[0]}</p>
                    <div className="flex flex-wrap gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={locked}
                        onClick={() => setEditing({ proposal: proposals[0] })}
                      >
                        Review suggestion
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={locked}
                        onClick={() => dismissProposal(proposals[0])}
                      >
                        Ignore
                      </Button>
                    </div>
                  </section>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-medium">Saved on this Mac · {data.memories.length}</h3>
                  <Button type="button" size="sm" disabled={locked} onClick={() => setEditing({})}>
                    <Plus aria-hidden="true" /> New memory
                  </Button>
                </div>
                {!data.memories.length && (
                  <p className="text-muted-foreground">
                    Save preferences or facts here, then attach the ones you want to use in a chat.
                  </p>
                )}
                {(data.memories.length > 5 || filter) && (
                  <Input
                    type="search"
                    aria-label="Filter saved memories"
                    placeholder="Filter saved memories"
                    className="h-9"
                    value={filter}
                    onChange={(event) => setFilter(event.target.value)}
                  />
                )}
                {term && !memories.length && (
                  <p className="text-muted-foreground">No memories match your filter.</p>
                )}
                {memories.map((entry) => (
                  <article key={entry.id} className="space-y-2 border-t border-border pt-3">
                    <h4 className="text-xs text-muted-foreground">{scopeLabel[entry.scope]}</h4>
                    <p className="whitespace-pre-wrap">{entry.text}</p>
                    <div className="flex flex-wrap items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={locked}
                        onClick={() => setReview({ action: "attach", memory: entry })}
                      >
                        Review
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={locked}
                        onClick={() => setEditing({ memory: entry })}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={locked}
                        onClick={() => setReview({ action: "delete", memory: entry })}
                      >
                        Delete
                      </Button>
                    </div>
                  </article>
                ))}
              </>
            ))}
          {model?.installed && data && page === "train" && (
            <CorrectionEditor
              text={query}
              count={data.correction_count}
              scope={scope}
              busy={locked}
              initialKinds={[...new Set(matches.map((match) => match.kind))]}
              reset={() => setReview({ action: "reset" })}
              save={(text, kinds) =>
                update(
                  () => localSuggestions.correct(conversationId, text, kinds, projectId),
                  "Example saved. Local suggestions updated.",
                  query ? "matches" : "train",
                )
              }
            />
          )}
        </div>
      </DialogContent>
      {review && (
        <ConfirmationDialog
          open
          {...reviewCopy(review, scope, destinations)}
          destructive={review.action !== "attach"}
          onConfirm={() => confirm(review)}
          onCancel={() => setReview(undefined)}
        />
      )}
    </Dialog>
  );
}
