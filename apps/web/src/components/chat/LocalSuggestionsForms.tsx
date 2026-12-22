import { useId, useState } from "react";
import type { IntentKind, LocalMemory, MemoryScope } from "@cove/api-contract";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FrontSelect } from "@/components/ui/front-select";
import { Textarea } from "@/components/ui/textarea";
import { useSuggestionPreferences } from "@/lib/suggestion-preferences";

export const scopeLabel: Record<MemoryScope, string> = {
  conversation: "This chat",
  project: "This project",
  global: "All chats",
};

export const kindLabel: Record<IntentKind, string> = {
  skill: "Skill",
  app: "Mini App",
  memory: "Memory",
};

export function SuggestionSettings() {
  const { automatic, extraction, setAutomatic, setExtraction } = useSuggestionPreferences();
  const automaticHint = useId();
  const extractionHint = useId();
  return (
    <section aria-label="Suggestion settings" className="grid gap-4">
      <div className="space-y-1">
        <label className="flex items-center gap-2 font-medium">
          <Checkbox
            checked={automatic}
            onCheckedChange={(value) => setAutomatic(value === true)}
            aria-describedby={automaticHint}
          />
          Suggest tools and apps as I type
        </label>
        <p id={automaticHint} className="pl-6 text-xs leading-relaxed text-muted-foreground">
          Show relevant tools and apps near the draft. For matching memories, show only the count.
        </p>
      </div>
      <div className="space-y-1">
        <label className="flex items-center gap-2 font-medium">
          <Checkbox
            checked={extraction}
            onCheckedChange={(value) => setExtraction(value === true)}
            aria-describedby={extractionHint}
          />
          Suggest memories to save
        </label>
        <p id={extractionHint} className="pl-6 text-xs leading-relaxed text-muted-foreground">
          Offer facts and preferences from your draft for review. You choose what to save and where. This
          works even when tool suggestions are off.
        </p>
      </div>
      <p className="rounded-xl bg-muted px-3 py-2 text-xs leading-relaxed">
        These settings apply to this browser. After a 400 ms pause, full Chat checks up to 512 characters
        locally. Tasks can match longer drafts and saved skills in Chat and Quick Panel. Suggestions never
        save or attach anything automatically.
      </p>
    </section>
  );
}

export function memoryKey(text: string) {
  return text.normalize().trim().replace(/\s+/g, " ").toLowerCase();
}

export function MemoryEditor({
  memory,
  proposal,
  existing,
  scopes,
  busy,
  save,
  cancel,
}: {
  memory?: LocalMemory;
  proposal?: string;
  existing: LocalMemory[];
  scopes: MemoryScope[];
  busy: boolean;
  save: (text: string, scope: MemoryScope) => void;
  cancel: () => void;
}) {
  const [text, setText] = useState(memory?.text ?? proposal ?? "");
  const [scope, setScope] = useState(memory?.scope ?? scopes[0]);
  const length = text.trim().length;
  const key = memoryKey(text);
  const duplicate = proposal && existing.find((entry) => memoryKey(entry.text) === key);
  return (
    <section className="grid gap-3">
      <h3 className="font-semibold">
        {memory ? "Edit memory" : proposal ? "Review suggested memory" : "New memory"}
      </h3>
      {memory ? (
        <p className="text-xs text-muted-foreground">{scopeLabel[memory.scope]}</p>
      ) : (
        <FrontSelect
          label="Available in"
          value={scope}
          options={scopes.map((value) => ({ value, label: scopeLabel[value] }))}
          disabled={busy}
          onValueChange={(value) => setScope(value as MemoryScope)}
        />
      )}
      <label className="grid gap-2">
        Memory text
        <Textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={4}
          aria-invalid={length > 2000 || Boolean(duplicate)}
          disabled={busy}
          placeholder="For example, file taxi fares under Transportation."
        />
      </label>
      {duplicate && (
        <p role="alert" className="text-xs text-destructive">
          Already saved in {scopeLabel[duplicate.scope]}. Edit the text or cancel to keep the existing
          memory.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Cove saves this text on this Mac. Only memories you attach go to your selected models when you send.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={
            length > 2000 ? "mr-auto text-xs text-destructive" : "mr-auto text-xs text-muted-foreground"
          }
        >
          {length} / 2,000
        </span>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={cancel}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={busy || !!duplicate || !text.trim() || length > 2000 || text.trim() === memory?.text}
          onClick={() => save(text.trim(), scope)}
        >
          Save memory
        </Button>
      </div>
    </section>
  );
}

export function CorrectionEditor({
  text,
  initialKinds,
  count,
  scope,
  busy,
  save,
  reset,
}: {
  text: string;
  initialKinds: IntentKind[];
  count: number;
  scope: string;
  busy: boolean;
  save: (text: string, kinds: IntentKind[]) => void;
  reset: () => void;
}) {
  const [example, setExample] = useState(text);
  const [kinds, setKinds] = useState(initialKinds);
  const length = Array.from(example).length;
  return (
    <div className="grid gap-4">
      <label className="grid gap-2 font-medium">
        Training example
        <Textarea
          value={example}
          rows={3}
          className="font-normal"
          disabled={busy}
          placeholder="Enter an example request"
          aria-invalid={length > 512}
          onChange={(event) => setExample(event.target.value)}
        />
      </label>
      <fieldset className="space-y-2">
        <legend className="font-medium">What should Cove suggest?</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {(Object.keys(kindLabel) as IntentKind[]).map((kind) => (
            <label key={kind} className="flex items-center gap-2">
              <Checkbox
                checked={kinds.includes(kind)}
                disabled={busy}
                onCheckedChange={(checked) =>
                  setKinds((current) =>
                    checked ? [...current, kind] : current.filter((value) => value !== kind),
                  )
                }
              />
              {kindLabel[kind]}
            </label>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          Leave all unchecked for ordinary chat without suggestions.
        </p>
      </fieldset>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Saving keeps this example and its labels on this Mac to improve suggestions for {scope}. Cove keeps
        the latest 64 examples. Remove private details before saving.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={length > 512 ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
          {length} / 512
        </span>
        <Button
          type="button"
          size="sm"
          disabled={busy || !example.trim() || length > 512}
          onClick={() => save(example.trim(), kinds)}
        >
          Save and retrain
        </Button>
      </div>
      {count > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <span className="text-xs text-muted-foreground">
            {count} saved {count === 1 ? "example" : "examples"}
          </span>
          <Button type="button" size="sm" variant="destructive" disabled={busy} onClick={reset}>
            Clear examples
          </Button>
        </div>
      )}
    </div>
  );
}
