import { setAppSuggestionsPreference, useAppSuggestionsPreference } from "@/hooks/chat/use-app-suggestions-preference";
import { Checkbox } from "@/components/ui/checkbox";
import { SkinPicker } from "@/components/settings/SkinPicker";
import { ChatAppearanceSettings } from "./ChatAppearanceSettings";
import { type ChromePairing } from "@/api/chrome-extension";
import { useChromeExtension } from "@/api/hooks/useChromeExtension";
import { settingsStyles } from "@/styles/settings";
import { cn } from "@/lib/utils";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { type ProviderFeedback } from "@/components/providers/provider-feedback";
import {
  systemPromptLimit,
  systemPromptSize,
  modelParameterFormValue,
  parseModelParameters,
} from "@/components/settings/settings-model";
import {
  type ApplicationCopy,
  applicationMessages,
  englishConversationCopy,
} from "@/messages";
import { applyDocumentTheme } from "@/theme/theme";
import {
  type ThemePreference,
  type WorkspaceSettings,
} from "@cove/api-contract";
import { useEffect, useMemo, useState } from "react";
import { ArrowDown, Globe, Monitor, Moon, Sun } from "lucide-react";

export function WorkspaceSettingsPanel({
  settings,
  onSave,
  copy = englishConversationCopy,
}: {
  settings: WorkspaceSettings;
  onSave: (settings: WorkspaceSettings) => Promise<void>;
  copy?: ApplicationCopy;
}) {
  const suggestApps = useAppSuggestionsPreference();
  const [theme, setTheme] = useState<ThemePreference>(settings.theme);
  const locale = "en" as const;
  const [systemPrompt, setSystemPrompt] = useState(settings.system_prompt);
  const [temperature, setTemperature] = useState(
    modelParameterFormValue(settings.temperature),
  );
  const [topP, setTopP] = useState(modelParameterFormValue(settings.top_p));
  const [maxTokens, setMaxTokens] = useState(
    modelParameterFormValue(settings.max_tokens),
  );
  const [feedback, setFeedback] = useState<ProviderFeedback>();

  const [saving, setSaving] = useState<"theme" | "defaults">();
  const { length: promptLength, tooLong: promptTooLong } = useMemo(
    () => systemPromptSize(systemPrompt), [systemPrompt],
  );
  const parameters = parseModelParameters({ temperature, topP, maxTokens });
  const changed =
    systemPrompt !== settings.system_prompt ||
    !parameters ||
    parameters.temperature !== settings.temperature ||
    parameters.top_p !== settings.top_p ||
    parameters.max_tokens !== settings.max_tokens;

  useEffect(() => {
    setSystemPrompt(settings.system_prompt);
    setTemperature(modelParameterFormValue(settings.temperature));
    setTopP(modelParameterFormValue(settings.top_p));
    setMaxTokens(modelParameterFormValue(settings.max_tokens));
  }, [
    settings.system_prompt,
    settings.temperature,
    settings.top_p,
    settings.max_tokens,
  ]);

  useEffect(() => setTheme(settings.theme), [settings.theme]);

  async function persistAppearance(next: { theme?: ThemePreference }) {
    if (saving) return;
    setSaving("theme");
    setFeedback(undefined);
    const nextTheme = next.theme ?? theme;
    if (next.theme !== undefined) {
      setTheme(nextTheme);
      applyDocumentTheme(nextTheme);
    }
    try {
      await onSave({ ...settings, theme: nextTheme, locale });
    } catch {
      setTheme(settings.theme);
      applyDocumentTheme(settings.theme);
      setFeedback({ text: copy.settingsFailed, tone: "error" });
    } finally {
      setSaving(undefined);
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving || promptTooLong) return;
    if (!parameters) {
      setFeedback({ text: copy.modelParametersInvalid, tone: "error" });
      return;
    }
    setSaving("defaults");
    setFeedback(undefined);
    try {
      await onSave({
        theme,
        locale,
        system_prompt: systemPrompt,
        ...parameters,
        active_model_set: settings.active_model_set,
      });
      setFeedback({
        text: applicationMessages(locale).settingsSaved,
        tone: "success",
      });
    } catch {
      setFeedback({ text: copy.settingsFailed, tone: "error" });
    } finally {
      setSaving(undefined);
    }
  }

  return (
    <section
      className="workspace-settings"
      id="workspace-settings"
      aria-label={copy.settings}
    >
      <div className={settingsStyles.workspaceSettings_heading}>
        <h2>{copy.general}</h2>
        <Button variant="ghost" size="sm" type="button" className="text-xs text-primary" onClick={() => {
          const extension = document.getElementById("chrome-extension-heading");
          extension?.focus({ preventScroll: true });
          extension?.scrollIntoView?.({ block: "start" });
        }}>
          Chrome extension <ArrowDown aria-hidden="true" />
        </Button>
      </div>
      <form className="workspace-settings__form" onSubmit={save} onChange={() => setFeedback(undefined)}>
        <section className="rounded-2xl border border-border bg-background/50 px-4 sm:px-5" aria-label={copy.appearance}>
          <div data-setting="theme" tabIndex={-1} role="group" aria-label={copy.theme}
            className="flex flex-wrap items-center justify-between gap-3 border-b py-4">
            <span className="text-[13px] font-semibold">{copy.theme}</span>
            <div className={settingsStyles.seg}>
              {([
                ["light", copy.light, Sun],
                ["dark", copy.dark, Moon],
                ["system", copy.followSystem, Monitor],
              ] as const).map(([value, label, Icon]) => (
                <Button variant="outline" aria-pressed={theme === value} disabled={!!saving}
                  className={theme === value ? "is-on" : ""}
                  key={value} onClick={() => void persistAppearance({ theme: value })} type="button">
                  <Icon className="size-3.5 max-[420px]:hidden" aria-hidden="true" />{label}
                </Button>
              ))}
            </div>
          </div>
          <div className="pt-4" data-setting="skin" tabIndex={-1} role="group" aria-label="Workspace skin">
            <SkinPicker />
          </div>
          <ChatAppearanceSettings />
          <div className="flex items-center justify-between gap-3 py-3.5" data-setting="language" tabIndex={-1} role="group" aria-label="Interface language">
            <span className="text-[13px] font-semibold">{copy.language}</span>
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground" aria-label={copy.language} title={copy.settingsLanguageDetail}>
              <Globe aria-hidden="true" size={14} />{copy.english}
            </span>
          </div>
        </section>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold">Chat defaults</h3>
          {changed && <span className="text-xs font-medium text-primary">Unsaved changes</span>}
        </div>
        <div className="flex items-center justify-between gap-4 border-b py-3">
          <div>
            <label className="cursor-pointer text-[13px] font-semibold" htmlFor="chat-app-suggestions">{copy.appSuggestions}</label>
            <p id="app-suggestions-detail" className={settingsStyles.workspaceSettings_rowDetail}>{copy.appSuggestionsDetail}</p>
          </div>
          <Checkbox id="chat-app-suggestions" data-setting="suggestions" aria-describedby="app-suggestions-detail"
            className="size-5" checked={suggestApps} onCheckedChange={checked => setAppSuggestionsPreference(checked === true)} />
        </div>
        <label className={settingsStyles.workspaceSettings_prompt}>
          <span className="flex items-center justify-between gap-2">
            {copy.systemPrompt}
            <span className={cn("text-xs font-normal tabular-nums", promptTooLong ? "text-destructive" : "text-muted-foreground")} aria-hidden="true">
              {promptLength.toLocaleString("en-US")} / {systemPromptLimit.toLocaleString("en-US")}
            </span>
          </span>
          <Textarea
            data-setting="prompt"
            aria-label={copy.systemPrompt}
            value={systemPrompt}
            rows={4}
            readOnly={saving === "defaults"}
            aria-invalid={promptTooLong || undefined}
            aria-describedby={promptTooLong ? "system-prompt-error system-prompt-hint" : "system-prompt-hint"}
            onChange={(event) => setSystemPrompt(event.target.value)}
          />
          {promptTooLong && (
            <span id="system-prompt-error" role="alert" className="text-xs font-medium text-destructive">
              {copy.promptTooLong}
            </span>
          )}
          <small id="system-prompt-hint">{copy.systemPromptHint}</small>
        </label>
        <fieldset disabled={saving === "defaults"} className={settingsStyles.workspaceSettings_parameters} data-setting="parameters" tabIndex={-1}>
          <legend>{copy.modelParameters}</legend>
          <small id="model-parameters-hint">{copy.modelParametersHint}</small>
          <div className={settingsStyles.workspaceSettings_parameterFields}>
            <label>
              {copy.temperature}
              <Input
                aria-describedby="model-parameters-hint"
                placeholder="Default"
                inputMode="decimal"
                max="2"
                min="0"
                onChange={(event) => setTemperature(event.target.value)}
                step="0.1"
                type="number"
                value={temperature}
              />
            </label>
            <label>
              {copy.topP}
              <Input
                aria-describedby="model-parameters-hint"
                placeholder="Default"
                inputMode="decimal"
                max="1"
                min="0"
                onChange={(event) => setTopP(event.target.value)}
                step="0.01"
                type="number"
                value={topP}
              />
            </label>
            <label>
              {copy.maxTokens}
              <Input
                aria-describedby="model-parameters-hint"
                placeholder="Default"
                inputMode="numeric"
                min="1"
                onChange={(event) => setMaxTokens(event.target.value)}
                step="1"
                type="number"
                value={maxTokens}
              />
            </label>
          </div>
        </fieldset>
        <div className={settingsStyles.workspaceSettings_actions}>
          <p className="text-xs leading-relaxed text-muted-foreground">Save your prompt and model parameters for future messages.</p>
          <Button variant="default" type="submit" disabled={!!saving || promptTooLong} aria-busy={saving === "defaults"}>
            {saving === "defaults" ? copy.saving : copy.saveSettings}
          </Button>
        </div>
      </form>
      {feedback ? (
        <p
          className={cn(
            settingsStyles.workspaceSettings_message,
            `workspace-settings__message workspace-settings__message--${feedback.tone}`,
          )}
          role="status"
        >
          {feedback.text}
        </p>
      ) : null}
      <ChromeExtensionSettings />
    </section>
  );
}

function ChromeExtensionSettings() {
  const [pairing, setPairing] = useState<ChromePairing>();
  const [feedback, setFeedback] = useState("");
  const { busy, createPairing, revokeAccess } = useChromeExtension();
  const code = pairing?.code;

  useEffect(() => {
    if (!pairing) return;
    const timeout = window.setTimeout(() => setPairing(undefined), pairing.expires_in * 1000);
    return () => window.clearTimeout(timeout);
  }, [pairing]);

  async function createCode() {
    setPairing(undefined);
    setFeedback("");
    try {
      setPairing(await createPairing());
    } catch {
      setFeedback("Could not create a pairing code. Open Cove from the Launcher and try again.");
    }
  }

  async function revoke() {
    setFeedback("");
    try {
      await revokeAccess();
      setPairing(undefined);
      setFeedback("Chrome access revoked.");
    } catch {
      setFeedback("Could not revoke Chrome access. Try again.");
    }
  }

  async function copyCode() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setFeedback("Pairing code copied.");
    } catch {
      setFeedback("Select and copy the pairing code.");
    }
  }

  return (
    <section aria-labelledby="chrome-extension-heading" className="mt-6 grid gap-3 border-t pt-5">
      <h3 className="scroll-mt-5 text-base font-semibold" id="chrome-extension-heading" data-setting="chrome" tabIndex={-1}>Chrome extension</h3>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Ask Cove uses a local model selected in Chrome. Changing it leaves your chat models here unchanged. Pairing a new browser replaces the previous connection.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={busy} onClick={createCode}>
          Create pairing code
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={revoke}>
          Revoke Chrome access
        </Button>
      </div>
      {code ? (
        <div className="grid gap-2">
          <label className="grid gap-1">
            Pairing code
            <Input readOnly value={code} onFocus={(event) => event.target.select()} />
          </label>
          <p>Paste this code into the Ask Cove side panel within five minutes.</p>
          <Button className="justify-self-start" type="button" variant="outline" onClick={copyCode}>
            Copy code
          </Button>
        </div>
      ) : null}
      {feedback ? <p role="status">{feedback}</p> : null}
    </section>
  );
}
