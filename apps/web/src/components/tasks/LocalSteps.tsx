import { useEffect, useRef, useState } from "react";
import type { AttachmentInput, LocalMemory, MemoryScope, TaskStep } from "@cove/api-contract";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { FrontSelect } from "@/components/ui/front-select";
import { useLocalModels } from "@/api/hooks/useLocalModels";
import { localSuggestions } from "@/api/local-suggestions";
import { LocalFileToolsDialog } from "@/components/settings/LocalFileToolsDialog";
import { LocalModelControl } from "@/components/settings/LocalModelControl";
import { MemoryEditor } from "../chat/LocalSuggestionsForms";
import LocalImageSkill from "../chat/LocalImageSkill";
import { labels, type Scope } from "./plan";
import { instructions, changedNumbers } from "./instructions";

export function MemoryStep({
  source,
  scope,
  close,
  done,
}: {
  source: string;
  scope: Scope;
  close: () => void;
  done: () => void;
}) {
  const [busy, working] = useState(false);
  const [message, notice] = useState("");
  const [entries, setEntries] = useState<LocalMemory[]>();
  useEffect(() => {
    const op = new AbortController();
    localSuggestions
      .inspect(scope.conversationId, "", false, op.signal, scope.projectId)
      .then((result) => {
        if (!op.signal.aborted) setEntries(result.memories);
      })
      .catch(() => {
        if (!op.signal.aborted)
          notice("Could not check for duplicate memories. Reopen the task to try again.");
      });
    return () => op.abort();
  }, [scope.conversationId, scope.projectId]);
  const scopes: MemoryScope[] = ["global"];
  if (scope.projectId) scopes.unshift("project");
  if (scope.conversationId) scopes.unshift("conversation");
  async function save(text: string, where: MemoryScope) {
    working(true);
    try {
      await localSuggestions.save(scope.conversationId, { text, scope: where }, scope.projectId);
      done();
      close();
    } catch (e) {
      notice(e instanceof Error ? e.message : "Could not save.");
    } finally {
      working(false);
    }
  }
  return (
    <>
      {message && <p role="alert">{message}</p>}
      <MemoryEditor
        proposal={source}
        scopes={scopes}
        busy={busy || !entries}
        existing={entries ?? []}
        save={(text, where) => void save(text, where)}
        cancel={close}
      />
    </>
  );
}

export function FileStep({
  step,
  input,
  text,
  next,
}: {
  step: TaskStep;
  input?: AttachmentInput;
  text: string;
  next: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File>();
  const image = step === "cutout" || step === "ocr";
  const tool = step === "cutout" ? "background_removal" : step === "ocr" ? "ocr" : "transcription";
  function start() {
    if (image && input) {
      const bytes = Uint8Array.from(atob(input.data), (c) => c.charCodeAt(0));
      setFile(new File([bytes], input.name, { type: "image/png" }));
    }
    setOpen(true);
  }
  return (
    <div className="space-y-2">
      {image && input && (
        <p className="text-xs text-muted-foreground">Selected attachment · {input.name}</p>
      )}
      <Button type="button" size="sm" onClick={start}>
        {labels[step]}
      </Button>
      {open &&
        (step === "illustrate" ? (
          <LocalImageSkill draft={text} onClose={() => setOpen(false)} />
        ) : (
          <LocalFileToolsDialog
            tool={tool}
            initialFile={file}
            onClose={() => setOpen(false)}
            onUseText={(value) => {
              next(value);
              return true;
            }}
            useLabel="Use in task"
          />
        ))}
    </div>
  );
}

export function TextStep({
  step,
  source,
  custom,
  next,
}: {
  step: TaskStep;
  source: string;
  custom: string;
  next: (value: string) => void;
}) {
  const models = useLocalModels();
  const choices = (models.data ?? []).filter((m) => m.role === "chat");
  const [selected, setSelected] = useState("");
  const model =
    choices.find((m) => m.id === selected) ??
    choices.find((m) => m.state === "installed" && m.runtime_ready) ??
    choices[0];
  const [instruction, edit] = useState(instructions[step] ?? custom);
  const [result, setResult] = useState("");
  const [error, notice] = useState("");
  const [busy, working] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const smallModel = model?.id === "qwen-small-chat" && model.state === "installed" && model.runtime_ready;
  const preparation = useRef<AbortController | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [slow, setSlow] = useState(false);
  const waiting = preparing || busy;
  useEffect(() => {
    if (!waiting) {
      setSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setSlow(true), 2500);
    return () => window.clearTimeout(timer);
  }, [waiting]);
  useEffect(() => {
    if (!smallModel || !model || document.hidden) return;
    const op = new AbortController();
    // A source edit remounts the step. Let typing settle before starting the worker.
    const timer = window.setTimeout(() => {
      if (document.hidden || active.current) return;
      preparation.current = op;
      setPreparing(true);
      // The editor keeps the source and instructions until the user chooses Run.
      void localSuggestions
        .prepareModel(model.id, op.signal)
        .catch(() => {
          // Preparation is optional. Run still uses the normal cancelable inference path.
        })
        .finally(() => {
          if (preparation.current === op) {
            preparation.current = null;
            setPreparing(false);
          }
        });
    }, 180);
    return () => {
      window.clearTimeout(timer);
      op.abort();
      preparation.current = null;
      setPreparing(false);
    };
  }, [smallModel, model?.id]);
  async function run() {
    if (!model || active.current) return;
    const op = new AbortController();
    active.current = op;
    working(true);
    notice("");
    setResult("");
    try {
      const reply = await localSuggestions.transform(model.id, instruction, source, op.signal);
      if (!op.signal.aborted) setResult(reply.output);
    } catch (e) {
      if (!op.signal.aborted) notice(e instanceof Error ? e.message : "Could not complete this step.");
    } finally {
      if (active.current === op) {
        active.current = null;
        working(false);
      }
    }
  }
  const long = Array.from(source).length > 6000;
  return (
    <section className="space-y-3">
      <label className="grid gap-1 text-xs">
        Instructions for this step
        <Textarea
          disabled={busy}
          value={instruction}
          maxLength={1000}
          onChange={(e) => {
            edit(e.target.value);
            setResult("");
          }}
        />
      </label>
      {model && (
        <FrontSelect
          label="On this Mac"
          value={model.id}
          options={choices.map((m) => ({ value: m.id, label: m.name }))}
          disabled={busy}
          onValueChange={(value) => {
            setSelected(value);
            setResult("");
          }}
        />
      )}
      {model?.state === "installed" && model.runtime_ready ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            disabled={busy || !source.trim() || !instruction.trim() || long}
            onClick={() => void run()}
          >
            {busy ? "Working on this Mac…" : error || result ? "Retry step" : "Run on this Mac"}
          </Button>
          {(preparing || (busy && slow)) && (
            <p className="order-last basis-full text-xs text-muted-foreground" role="status">
              {slow
                ? "Still working locally. A first run can take longer. You can cancel at any time."
                : "Loading the local model. You can keep reviewing this step."}
            </p>
          )}
          {waiting && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                preparation.current?.abort();
                preparation.current = null;
                setPreparing(false);
                active.current?.abort();
                active.current = null;
                working(false);
              }}
            >
              {busy ? "Cancel step" : "Cancel loading"}
            </Button>
          )}
        </div>
      ) : models.isPending ? (
        <p>Checking models…</p>
      ) : (
        <>
          <p className="text-xs">
            Choose an installed local model or enter a result manually. There is no remote fallback.
          </p>
          {model && <LocalModelControl key={model.id} id={model.id} compact />}
        </>
      )}
      {long && (
        <p role="alert" className="text-xs">
          Shorten the input to 6,000 characters to run a model step.
        </p>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <label className="grid gap-1 text-xs">
        Step result
        <Textarea
          disabled={busy}
          value={result}
          onChange={(e) => setResult(e.target.value)}
          placeholder="Review model output here, or provide your own result."
          rows={4}
        />
      </label>
      {step === "translate" && result.trim() && changedNumbers(source, result) && (
        <p role="status" className="text-xs text-destructive">
          Numbers differ from the original. Check amounts, dates and times before using this translation.
        </p>
      )}
      <Button type="button" size="sm" disabled={!result.trim() || busy} onClick={() => next(result)}>
        Use result
      </Button>
    </section>
  );
}
