import { useState } from "react";
import { taskSteps, type PersonalSkill, type TaskStep } from "@cove/api-contract";
import { ChevronUp, ChevronDown, Download, Pencil, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FilePicker } from "@/components/ui/file-input";
import { Textarea } from "@/components/ui/textarea";
import { FrontSelect } from "@/components/ui/front-select";
import { ConfirmationDialog } from "@/components/ui/ConfirmationDialog";
import { localSuggestions } from "@/api/local-suggestions";
import {
  compile,
  labels,
  templates,
  destinations,
  recipeFromFile,
  exportRecipe,
  validSteps,
  type Scope,
  type Recipe,
} from "./plan";
import { download } from "./fields";

type Props = {
  scope: Scope;
  skills: PersonalSkill[];
  initial: PersonalSkill;
  changed: () => Promise<void>;
  run: (item: PersonalSkill) => void;
  cancel: () => void;
};
export function newSkill(
  recipe: Recipe = { name: "", trigger: "", instruction: "", steps: ["summarize", "draft"] },
): PersonalSkill {
  return { ...recipe, id: "", revision: 0 };
}

export function SkillEditor({ scope, skills, initial, changed, run, cancel }: Props) {
  const [item, set] = useState(initial);
  const [adding, add] = useState<TaskStep>("summarize");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [remove, ask] = useState(false);
  const [notice, notify] = useState("");
  const { name, trigger, instruction, steps } = item;
  const valid = validSteps(steps) && (!steps.includes("custom") || instruction.trim());
  function update(patch: Partial<PersonalSkill>) {
    set({ ...item, ...patch });
    notify("");
    setError("");
  }
  async function persist(deleting = false) {
    setBusy(true);
    setError("");
    notify("");
    try {
      if (deleting) {
        await localSuggestions.deleteSkill(scope.conversationId, scope.projectId, item);
        set(newSkill());
        notify("Skill deleted.");
      } else {
        const saved = await localSuggestions.saveSkill(scope.conversationId, scope.projectId, item);
        set(saved);
        notify("Skill saved on this Mac.");
      }
      await changed();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change the skill.");
    } finally {
      setBusy(false);
      ask(false);
    }
  }
  async function load(file: File) {
    try {
      if (file.size > 16000) throw Error();
      set(newSkill(recipeFromFile(await file.text())));
      notify("Imported for review. Save to keep this skill.");
      setError("");
    } catch {
      setError("Choose a valid Cove skill JSON file under 16 KB.");
    }
  }
  function move(index: number, delta: number) {
    const next = steps.slice();
    next.splice(index + delta, 0, ...next.splice(index, 1));
    update({ steps: next });
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto font-semibold">My skills · {skills.length}</h3>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => {
            set(newSkill());
            notify("");
            setError("");
          }}
        >
          <Plus />
          New skill
        </Button>
        <FilePicker
          buttonLabel="Import"
          label="Import a skill"
          accept=".json"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void load(f);
          }}
        />
      </div>
      {skills.map((skill) => (
        <div className="flex items-center gap-1 rounded-xl border px-3 py-2" key={skill.id}>
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{skill.name}</p>
            <p className="truncate text-xs text-muted-foreground">
              When text contains “{skill.trigger}” · {skill.steps.length} steps
            </p>
          </div>
          <Button size="xs" type="button" variant="secondary" disabled={busy} onClick={() => run(skill)}>
            Use
          </Button>
          <Button
            size="icon-xs"
            type="button"
            variant="ghost"
            aria-label={"Edit " + skill.name}
            disabled={busy}
            onClick={() => {
              set(skill);
              notify("");
              setError("");
            }}
          >
            <Pencil />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            aria-label={"Export " + skill.name}
            variant="ghost"
            onClick={() => download("personal-skill.json", exportRecipe(skill), "application/json")}
          >
            <Download />
          </Button>
        </div>
      ))}
      <fieldset className="grid min-w-0 gap-3 rounded-xl border p-3" disabled={busy}>
        <legend className="px-1 text-xs font-semibold">{item.id ? "Edit skill" : "Build a skill"}</legend>
        <div className="flex flex-wrap gap-1">
          {templates.map((sample) => (
            <Button
              key={sample.name}
              type="button"
              size="xs"
              variant="secondary"
              onClick={() => {
                set(newSkill(sample));
                notify("");
                setError("");
              }}
            >
              {sample.name}
            </Button>
          ))}
        </div>
        <label className="grid gap-1 text-xs">
          Name
          <Input
            value={name}
            maxLength={80}
            placeholder="My reading routine"
            onChange={(e) => update({ name: e.target.value })}
          />
        </label>
        <label className="grid gap-1 text-xs">
          Suggest when my draft contains
          <Input
            value={trigger}
            maxLength={120}
            placeholder="English article"
            onChange={(e) => update({ trigger: e.target.value })}
          />
        </label>
        <label className="grid gap-1 text-xs">
          Describe what to do
          <Textarea
            value={instruction}
            maxLength={1000}
            onChange={(e) => update({ instruction: e.target.value })}
            placeholder="Translate to Chinese, summarize and save to Reading Inbox"
          />
        </label>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="w-fit"
          disabled={!instruction.trim()}
          onClick={() => {
            const proposal = compile(instruction);
            update({
              steps: proposal.length === 1 && proposal[0] === "draft" ? ["custom", "draft"] : proposal,
            });
            notify("Review the proposed steps. Only Custom uses your description as model instructions.");
          }}
        >
          Suggest steps
        </Button>
        <ol className="space-y-1">
          {steps.map((step, i) => (
            <li className="flex items-center gap-1 rounded-lg bg-muted p-1.5" key={i}>
              <span className="mr-auto px-1 text-xs">
                {i + 1}. {labels[step]}
              </span>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                disabled={!i}
                aria-label={"Move step " + (i + 1) + " up"}
                onClick={() => move(i, -1)}
              >
                <ChevronUp />
              </Button>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                disabled={i === steps.length - 1}
                aria-label={"Move step " + (i + 1) + " down"}
                onClick={() => move(i, 1)}
              >
                <ChevronDown />
              </Button>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={"Remove step " + (i + 1)}
                onClick={() => update({ steps: steps.filter((_, n) => n !== i) })}
              >
                <X />
              </Button>
            </li>
          ))}
        </ol>
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <FrontSelect
              label="Next step"
              value={adding}
              onValueChange={(id) => add(id as TaskStep)}
              options={taskSteps.map((id) => ({ value: id, label: labels[id] }))}
            />
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={steps.length >= 8}
            onClick={() => {
              const next = steps.slice();
              if (adding === "transcribe" || adding === "ocr") next.unshift(adding);
              else if (destinations.includes(next.at(-1)!)) {
                if (destinations.includes(adding)) next.pop();
                next.splice(destinations.includes(adding) ? next.length : next.length - 1, 0, adding);
              } else next.push(adding);
              update({ steps: next });
            }}
          >
            <Plus />
            Add step
          </Button>
        </div>
        {!valid && (
          <p role="alert" className="text-xs text-destructive">
            Use one file step first if needed and only one destination, at the end. Custom steps need
            instructions.
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          Saved for {scope.projectId ? "this project" : "ungrouped chats"}. Only the recipe is saved.
          Inputs, records and app permissions are excluded.
        </p>
        {notice && (
          <p role="status" className="text-xs">
            {notice}
          </p>
        )}
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            disabled={!valid || !name.trim() || !trigger.trim()}
            onClick={() => void persist()}
          >
            Save skill
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={!valid} onClick={() => run(item)}>
            Preview task
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={cancel}>
            Back
          </Button>
          {item.id && (
            <Button
              className="ml-auto"
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label="Delete skill"
              onClick={() => ask(true)}
            >
              <Trash2 />
            </Button>
          )}
        </div>
      </fieldset>
      {remove && (
        <ConfirmationDialog
          open
          title="Delete this skill?"
          description={name}
          confirmLabel="Delete skill"
          busy={busy}
          destructive
          onConfirm={() => void persist(true)}
          onCancel={() => ask(false)}
        />
      )}
    </div>
  );
}
