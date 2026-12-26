import { lazy, Suspense, useContext, useEffect, useRef, useState } from "react";
import { QueryClientContext, useQuery } from "@tanstack/react-query";
import { LayoutGrid, Maximize2, Minimize2, X } from "lucide-react";
import { browserApps, type BrowserApp } from "@/api/browser-apps";
import {
  useAppDraftScope,
  useAppWorkspace,
  type AppReferenceTarget,
} from "@/components/browserapps/AppWorkspaceContext";

import { replyPurpose, type AttachmentDraft } from "@/hooks/chat/use-attachment-draft";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useWorkspaceActive } from "@/lib/workspace-active";
import "./prompt-to-app.css";

const BrowserAppFrame = lazy(async () => ({
  default: (await import("@/components/browserapps/BrowserAppFrame")).BrowserAppFrame,
}));

// Consent is scoped to this mounted message and one installed release.
// No grant, app data or live view is serialized into conversation history.
type ReplySlot = { localOnly?: boolean; messageId: string; stage: AttachmentDraft["stageReply"] };
export function PromptToApp({ text, slot }: { text: string; slot?: ReplySlot }) {
  const cache = useContext(QueryClientContext);
  const workspace = useAppWorkspace();
  const bind = useAppDraftScope();
  const active = useWorkspaceActive();
  if (
    !cache ||
    !active ||
    !bind ||
    !workspace ||
    workspace.panel ||
    !text.trim() ||
    text.length > 24000 ||
    Array.from(text).length > 12000
  )
    return null;
  return (
    <PromptTargets
      key={text}
      slot={slot}
      text={text}
      bind={bind}
      side={(app) =>
        workspace.open(bind(), app.id, false, {
          instanceId: app.id,
          releaseId: app.releaseId,
          source: { origin: "passage", text },
        })
      }
    />
  );
}

function accepts(app: BrowserApp) {
  return app.enabled && app.grants?.includes("chat.attach") && supportsChatEdit(app) &&
    app.manifest.views?.panel && app.manifest.views.accepts?.includes("text/plain");
}

type Target = { app: BrowserApp; attach?: AppReferenceTarget; sync?: boolean };
type EditAction = NonNullable<React.ComponentProps<typeof BrowserAppFrame>["reviewedAction"]>;
function supportsChatEdit(app: BrowserApp) {
  return app.manifest.actions?.some(
    (a) => a.name === "chat.edit" && a.inputSchema.properties?.text?.type === "string" &&
      !a.inputSchema.properties.text.enum && Object.keys(a.inputSchema.properties).length === 1,
  );
}
function PromptTargets({
  text,
  slot,
  bind,
  side,
}: {
  text: string;
  slot?: ReplySlot;
  bind: () => AppReferenceTarget;
  side: (app: BrowserApp) => void;
}) {
  const inventory = useQuery({
    queryKey: ["browser-apps"],
    queryFn: browserApps.list,
    staleTime: 30000,
    retry: false,
  });
  const [target, setTarget] = useState<Target>();
  const [include, setInclude] = useState(true);
  const [removed, setRemoved] = useState(false);
  const stopped = useRef(false);
  const [expanded, setExpanded] = useState(false);
  const [notice, setNotice] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const attempt = useRef(0);
  const apps = inventory.data?.enabled ? inventory.data.apps.filter(accepts) : [];
  const active = apps.find(
    (a) =>
      a.id === target?.app.id &&
      a.releaseId === target.app.releaseId &&
      a.generation === target.app.generation,
  );
  const setEditor = useAppWorkspace()?.setLiveAppEditor;
  const [editAction, setEditAction] = useState<EditAction>();
  const editing = useRef(false);
  const editSequence = useRef(0);
  const publicationId = useRef(0);
  const latest = useRef<Awaited<ReturnType<ReplySlot["stage"]>> | undefined>(undefined);
  const [sync, setSync] = useState<"waiting" | "ready" | "failed">();
  const [receipt, setReceipt] = useState<{ request: string; result?: string }>();
  const messageId = slot?.messageId;
  const editable = !!target?.sync && !!active?.grants.includes("chat.attach") &&
    active.revision === target.app.revision && supportsChatEdit(active) && !removed && !inventory.isError;
  useEffect(() => {
    if (!editable || !messageId || !target || !setEditor) return;
    const session = attempt.current;
    const chatRevision = target.app.revision;
    let open = true;
    const current = () => open && !stopped.current && attempt.current === session;
    latest.current = undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    function busy(value: boolean) {
      setEditor?.(entry => entry?.submit === submit ? { ...entry, busy: value } : entry);
    }
    function submit(text: string) {
      const approved = latest.current;
      if (!approved || !current() || editing.current || document.hidden || !box.current?.isConnected) return false;
      const sequence = ++editSequence.current;
      const valid = () => current() && editing.current && sequence === editSequence.current;
      editing.current = true;
      setSync(undefined);
      busy(true);
      setReceipt({ request: text });
      let started = false;
      let dispatched = false;
      function finish(result: string) {
        if (!valid()) return;
        clearTimeout(timeout);
        editing.current = false;
        busy(false);
        setEditAction(undefined);
        setReceipt({ request: text, result });
      }
      const cancel = () => finish(dispatched
        ? "Check the card before retrying. The edit could not be confirmed."
        : "Edit not sent. Review the current selection and permissions.");
      // Expire stale approvals even while the host is checking the action.
      timeout = setTimeout(cancel, 10000);
      setEditAction({
        name: "chat.edit",
        chatRevision,
        cancel,
        start(invoke) {
          if (started || !valid()) return;
          started = true;
          void invoke({ text }, () => {
            if (!valid() || dispatched || latest.current !== approved || !approved.consume()) return false;
            clearTimeout(timeout);
            dispatched = true;
            latest.current = undefined;
            setSync("waiting");
            return true;
          }).then(
            (result) => finish(result.text?.slice(0, 512) || "Check the card."),
            cancel,
          );
        },
      });
      return true;
    }
    const editor = { messageId, name: target.app.name, app: target.app, busy: false, submit };
    setEditor(editor);
    return () => {
      open = false;
      latest.current = undefined;
      clearTimeout(timeout);
      editing.current = false;
      setEditor((value) => (value?.submit === submit ? undefined : value));
      setEditAction(undefined);
      setReceipt(undefined);
      setSync(undefined);
    };
  }, [editable, messageId, target, setEditor]);
  const unavailable = "App unavailable or changed. Check the app and try again.";
  useEffect(
    () => () => {
      attempt.current++;
    },
    [],
  );
  useEffect(() => {
    if (target && (!active || active.revision !== target.app.revision || inventory.isError)) {
      attempt.current++;
      setTarget(undefined);
      setNotice(unavailable);
    }
  }, [target, active, inventory.isError]);
  useEffect(() => {
    if (!target) return;
    const animation = requestAnimationFrame(() => {
      const boxToShow = receipt ? box.current?.querySelector(".chat-edit-receipt") : box.current;
      boxToShow?.scrollIntoView?.({ block: "nearest" });
    });
    return () => cancelAnimationFrame(animation);
  }, [target, expanded, receipt]);

  function cancel() {
    if (receipt && sync !== "ready") {
      setNotice(sync
        ? "The selection may have changed. Reopen the app to check it before repeating the edit."
        : "Edit not sent. Review the selection before trying again.");
    }
    attempt.current++;
    setTarget(undefined);
    setExpanded(false);
  }
  function label(app: BrowserApp) {
    return apps.some((other) => other.id !== app.id && other.name === app.name)
      ? app.name + " · " + app.id.slice(-6)
      : app.name;
  }
  async function allow(app: BrowserApp, inChat: boolean) {
    const id = ++attempt.current;
    const result = await inventory.refetch();
    if (id !== attempt.current || document.hidden || !box.current?.isConnected) return;
    const fresh = result.isSuccess && result.data.enabled && result.data.apps.find((a) => a.id === app.id);
    if (
      !fresh ||
      fresh.releaseId !== app.releaseId ||
      fresh.generation !== app.generation ||
      fresh.revision !== app.revision ||
      !accepts(fresh)
    ) {
      cancel();
      setNotice(unavailable);
      return;
    }
    if (inChat) {
      stopped.current = false;
      setRemoved(false);
      setTarget({
        app: fresh,
        attach: bind(),
        sync:
          !!slot && include && !!app.grants?.includes("chat.attach") && fresh.grants.includes("chat.attach"),
      });
    } else side(fresh);
  }
  if (target && active && !inventory.isError) {
    const name = label(active);
    const share = !!slot && active.grants?.includes("chat.attach");
    function stopSharing() {
      stopped.current = true;
      setRemoved(true);
    }
    const updateReply =
      target.sync && slot && !removed && share
        ? async (text: string, current: () => boolean, label?: string) => {
            if (stopped.current) throw new Error("Sharing stopped");
            latest.current = undefined;
            const session = attempt.current;
            const valid = () => session === attempt.current && !stopped.current && current();
            const selection = { messageId: slot.messageId, name, text };
            const publication = ++publicationId.current;
            const staged = slot.stage(
              selection,
              async () => {
                const reference = await browserApps.context(
                  active,
                  label ? { items: [{ label, content: text }] } : { text },
                );
                if (
                  reference.instance !== active.id ||
                  reference.release !== active.releaseId ||
                  (reference.result.text ?? reference.result.items?.[0]?.content) !== text
                )
                  throw new Error("The app selection changed.");
                // Only the displayed summary, never the author's guide or unrelated data.
                return {
                  ...reference,
                  fields: undefined,
                  guide: undefined,
                  description: replyPurpose,
                };
              },
              valid,
              () => {
                if (attempt.current !== session) return;
                stopSharing();
              },
            );
            try {
              const ready = await staged;
              if (!valid() || publicationId.current !== publication) throw new Error("Selection changed.");
              latest.current = ready;
              setEditor?.(entry => entry?.messageId === slot.messageId && entry.app.id === active.id
                ? { ...entry, selection: ready.selection } : entry);
              setSync("ready");
            } catch (error) {
              if (valid() && publicationId.current === publication) setSync("failed");
              throw error;
            }
          }
        : undefined;
    return (
      <div
        ref={box}
        className="chat-live-app"
        data-expanded={expanded}
        role="region"
        aria-label={name + " in chat"}
      >
        {target.attach ? (
          <>
            <div className="chat-live-tools">
              <LayoutGrid size={14} />
              <strong className="truncate">{name}</strong> · {removed ? "Sharing off" : "Live"}
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="ml-auto"
                aria-label={expanded ? "Shrink app" : "Enlarge app"}
                onClick={() => setExpanded(!expanded)}
              >
                {expanded ? <Minimize2 /> : <Maximize2 />}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Close live app"
                onClick={cancel}
              >
                <X />
              </Button>
            </div>
            <Suspense fallback={<div className="p-4">Opening app…</div>}>
              <BrowserAppFrame
                app={active}
                surface="panel"
                allowContextReview
                attach={target.attach}
                reviewedAction={editAction}
                localOnly={slot?.localOnly}
                updateReply={updateReply}
                onPanelReplaced={target.sync ? stopSharing : undefined}
                suggestedText={{ origin: "passage", text, placement: "chat" }}
              />
            </Suspense>
            {receipt && (
              <div className="chat-edit-receipt" role="status">
                <span>{receipt.request}</span>
                <p>{receipt.result || "Updating the selection…"}</p>
                {sync === "ready" && <p>Chat has the latest shared selection.</p>}
                {(sync === "failed" || (sync === "waiting" && receipt.result)) &&
                  <p>Chat has no confirmed update. Check the selection and share it again before sending.</p>}
              </div>
            )}
          </>
        ) : (
          <div className="chat-live-consent">
            <strong>Share this message with {name}?</strong>
            <blockquote className="my-2 max-h-28 overflow-auto rounded-lg bg-muted px-3 py-2 whitespace-pre-wrap">
              {text}
            </blockquote>
            <p>
              {name} can use this message, its saved data and existing permissions. Close the card to end this
              session.
            </p>
            {share && (
              <label className="mb-3 flex items-start gap-2">
                <Checkbox
                  checked={include}
                  className="mt-1"
                  onCheckedChange={value => setInclude(value === true)}
                />
                <span>
                  Keep the card’s latest summary in this chat. Review or remove it before sending your next
                  message to the model.
                  {" "}Use Edit in {name} to send an instruction to this app. Send and Enter use Chat.
                </span>
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => void allow(active, true)}
                disabled={inventory.isFetching}
              >
                Allow once in chat
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void allow(active, false)}
                disabled={inventory.isFetching}
              >
                Use side panel
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={cancel}>
                Cancel
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  }
  function choose(app: BrowserApp) {
    return (
      <Button
        key={app.id}
        type="button"
        variant="outline"
        size="sm"
        className="my-2 max-w-full"
        onClick={() => {
          setNotice("");
          setTarget({ app });
        }}
      >
        <LayoutGrid />
        <span className="truncate">Open {label(app)} in chat</span>
      </Button>
    );
  }
  return (
    <>
      {apps.length === 1 ? (
        choose(apps[0]!)
      ) : apps.length > 1 ? (
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" variant="ghost" size="xs">
              <LayoutGrid />
              Open an app in chat
            </Button>
          </PopoverTrigger>
          <PopoverContent aria-label="Choose an app" className="max-h-72 w-60 overflow-auto">
            {apps.map((app) => (
              <div key={app.id}>{choose(app)}</div>
            ))}
          </PopoverContent>
        </Popover>
      ) : null}
      {notice && (
        <span role="status" className="text-xs">
          {notice}
        </span>
      )}
    </>
  );
}
