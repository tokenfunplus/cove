import { useState } from "react";
import { AppResultTools } from "./AppResultTools";
import { X } from "lucide-react";
import type { Action, ActionResult, BrowserApp } from "@/api/browser-apps";
import { FrontSelect } from "@/components/ui/front-select";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";

export function actionInputDefaults(
  action: Action | undefined,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(action?.inputSchema.properties ?? {})
      .filter(([, property]) => property.type === "boolean" && !property.enum)
      .map(([name]) => [name, false]),
  );
}

// Keep form input and results while the panel is collapsed.
export function BrowserAppActionPanel({
  app, visible, surface, registered, invokeAction, attachReference, onActionsClose, setError,
}: {
  app: BrowserApp;
  visible: boolean;
  surface: "page" | "panel" | "inline";
  registered: string[];
  invokeAction: (name: string, input: Record<string, unknown>) => Promise<ActionResult>;
  attachReference: (text: string) => Promise<void>;
  onActionsClose?: () => void;
  setError: (message: string) => void;
}) {
  const [actionName, setAction] = useState(app.manifest.actions?.[0]?.name ?? ""),
    [input, setInput] = useState<Record<string, unknown>>(() =>
      actionInputDefaults(app.manifest.actions?.[0]),
    ),
    [response, setResult] = useState<{ revision: number; value: ActionResult }>(),
    [selected, setSelected] = useState<number[]>([]),
    [busy, setBusy] = useState(false);
  if (!visible) return null;
  const result = response?.revision === app.revision ? response.value : undefined;
  const action = app.manifest.actions?.find((item) => item.name === actionName);
  async function runAction() {
    if (!action) return;
    setBusy(true);
    setError("");
    setResult(undefined);
    setSelected([]);
    try {
      setResult({ revision: app.revision, value: await invokeAction(action.name, input) });
    } catch (error) {
      setError(error instanceof Error ? error.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <aside
      id={"app-actions-" + app.id}
      className="browser-app-actions"
      aria-label="App actions"
    >
      <div className="flex items-center justify-between gap-2">
        <h3>{surface === "panel" ? "App actions" : "Run an app action"}</h3>
        {onActionsClose && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close app actions"
            onClick={onActionsClose}
          >
            <X />
          </Button>
        )}
      </div>
      <p>Run an action, then choose what to share.</p>
      <FrontSelect
        disabled={busy}
        label="Action"
        value={actionName}
        onValueChange={(next) => {
          setAction(next);
          setInput(
            actionInputDefaults(
              app.manifest.actions?.find(
                (action) => action.name === next,
              ),
            ),
          );
          setResult(undefined);
        }}
        options={(app.manifest.actions ?? []).map(action => ({ value: action.name, label: action.name }))}
      />
      <p>{action?.description}</p>
      {Object.entries(action?.inputSchema.properties ?? {}).map(
        ([name, property]) => {
          if (property.enum) {
            return <FrontSelect
              key={name}
              label={name}
              value={String(input[name] ?? "")}
              onValueChange={next => setInput({
                ...input, [name]: property.enum?.find(value => String(value) === next),
              })}
              options={[
                { value: "", label: "Choose…" },
                ...property.enum.map(value => ({ value: String(value), label: String(value) })),
              ]}
            />;
          }
          const required = action?.inputSchema.required?.includes(name);
          return (
            <label key={name}>
              {name}
              {property.type === "boolean" ? (
                <Checkbox
                  required={required}
                  checked={Boolean(input[name])}
                  onCheckedChange={checked => setInput({ ...input, [name]: checked === true })}
                />
              ) : (
                <Input
                  aria-label={name}
                  type={property.type === "string" ? "text" : "number"}
                  required={required}
                  value={String(input[name] ?? "")}
                  min={property.minimum}
                  max={property.maximum}
                  onChange={({ target }) => {
                    const value = property.type === "string" ? target.value : target.value === "" ? undefined : Number(target.value);
                    setInput({ ...input, [name]: value });
                  }}
                />
              )}
            </label>
          );
        },
      )}
      <Button
        disabled={busy || !registered.includes(actionName)}
        onClick={() => void runAction()}
      >
        {busy ? "Running…" : "Run action"}
      </Button>
      {result?.text && (
        <div>
          <pre>{result.text}</pre>
          <Button
            onClick={() =>
              void Promise.resolve(attachReference(result.text!)).catch(
                (e) => setError(String(e)),
              )
            }
          >
            Add result to draft
          </Button>
          <AppResultTools app={app} text={result.text} panel={surface === "panel"} resume={actionName === "library.resume"} />
        </div>
      )}
      {result?.items && (
        <div>
          {result.items.map((item, index) => (
            <label key={index} className="browser-result">
              <Checkbox
                checked={selected.includes(index)}
                onCheckedChange={(state) =>
                  setSelected(
                    state === true
                      ? [...selected, index]
                      : selected.filter((i) => i !== index),
                  )
                }
              />
              <span>
                {item.label}
                <small>{item.detail}</small>
              </span>
            </label>
          ))}
          <Button
            disabled={!selected.length}
            onClick={() => {
              Promise.resolve(
                attachReference(
                  selected
                    .map((i) => result.items![i].content)
                    .join("\n\n"),
                ),
              ).catch((e) => setError(String(e)));
            }}
          >
            Add selected to draft
          </Button>
          {!!selected.length && <AppResultTools key={selected.join(",")} app={app}
            text={selected.map(i => result.items![i].content).join("\n\n")} panel={surface === "panel"} resume={false} />}
        </div>
      )}
    </aside>
  );
}
