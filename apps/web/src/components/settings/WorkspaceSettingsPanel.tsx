import { DesktopAppSettings } from "./DesktopAppSettings";
import { LanguageSelect } from "./LanguageSelect";
import { ChromeExtensionSettings } from "./ChromeExtensionSettings";
import { setAppSuggestionsPreference, useAppSuggestionsPreference } from "@/hooks/chat/use-app-suggestions-preference";
import { Checkbox } from "@/components/ui/checkbox";
import { SkinPicker } from "@/components/settings/SkinPicker";
import { IntentModelSettings } from "./IntentModelSettings";
import { ChatAppearanceSettings } from "./ChatAppearanceSettings";
import { workspaceStyles } from "@/styles/workspace";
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
} from "@/messages";
import { applyDocumentTheme } from "@/theme/theme";
import {
  type LocalePreference,
  type ThemePreference,
  type WorkspaceSettings,
} from "@cove/api-contract";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, Monitor, Moon, Sun } from "lucide-react";

type DefaultValue = string | number | null;

function matchesSaved(text: string, saved: DefaultValue) {
  if (typeof saved === "string") return text === saved;
  return (text === "" ? null : Number(text)) === saved;
}

// A field owns its original value only while it has a local edit. Other
// fields can follow the workspace revision independently on focus refresh.
function useDefaultField(label: string, saved: DefaultValue) {
  const [draft, setDraft] = useState<{ text: string; base: DefaultValue }>();
  const refreshed = draft && draft.base !== saved;
  const conflict = refreshed && !matchesSaved(draft.text, draft.base) && !matchesSaved(draft.text, saved);
  const value = typeof saved === "string" ? saved : modelParameterFormValue(saved);
  useEffect(() => {
    if (refreshed && !conflict) setDraft(undefined);
  }, [refreshed, conflict]);
  return {
    label,
    conflict,
    value: draft && (!refreshed || conflict) ? draft.text : value,
    edit: (text: string) => setDraft({ text, base: conflict ? draft.base : saved }),
    keep: () => draft && setDraft({ text: draft.text, base: saved }),
    discard: () => setDraft(undefined),
  };
}

export function WorkspaceSettingsPanel({
  settings,
  onSave,
  copy = applicationMessages(settings.locale),
}: {
  settings: WorkspaceSettings;
  onSave: (settings: WorkspaceSettings) => Promise<void>;
  copy?: ApplicationCopy;
}) {
  const suggestApps = useAppSuggestionsPreference();
  const [theme, setTheme] = useState<ThemePreference>(settings.theme);
  const { locale } = settings;
  const prompt = useDefaultField(copy.systemPrompt, settings.system_prompt);
  const temperature = useDefaultField(copy.temperature, settings.temperature);
  const topP = useDefaultField(copy.topP, settings.top_p);
  const maxTokens = useDefaultField(copy.maxTokens, settings.max_tokens);
  const conflicts = [prompt, temperature, topP, maxTokens].filter(field => field.conflict);
  const [feedback, setFeedback] = useState<ProviderFeedback>();
  const [languageError, setLanguageError] = useState(false);

  const [saving, setSaving] = useState<"appearance" | "defaults">();
  const { length: promptLength, tooLong: promptTooLong } = useMemo(
    () => systemPromptSize(prompt.value), [prompt.value],
  );
  const parameters = parseModelParameters({
    temperature: temperature.value, topP: topP.value, maxTokens: maxTokens.value,
  });
  const changed =
    prompt.value !== settings.system_prompt ||
    !parameters ||
    parameters.temperature !== settings.temperature ||
    parameters.top_p !== settings.top_p ||
    parameters.max_tokens !== settings.max_tokens;

  const savedTheme = useRef(settings.theme);
  useEffect(() => {
    savedTheme.current = settings.theme;
    setTheme(settings.theme);
  }, [settings.theme]);

  async function persistAppearance(next: { theme?: ThemePreference; locale?: LocalePreference }) {
    if (saving) return;
    setSaving("appearance");
    setFeedback(undefined);
    setLanguageError(false);
    if (next.theme !== undefined) {
      setTheme(next.theme);
      applyDocumentTheme(next.theme);
    }
    try {
      await onSave({ ...settings, ...next });
    } catch {
      if (next.theme !== undefined) {
        setTheme(savedTheme.current);
        applyDocumentTheme(savedTheme.current);
      }
      if (next.locale) setLanguageError(true);
      else setFeedback({ text: copy.settingsFailed, tone: "error" });
    } finally {
      setSaving(undefined);
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setLanguageError(false);
    if (saving || promptTooLong || conflicts.length) return;
    if (!parameters) {
      setFeedback({ text: copy.modelParametersInvalid, tone: "error" });
      return;
    }
    setSaving("defaults");
    setFeedback(undefined);
    try {
      await onSave({
        ...settings,
        system_prompt: prompt.value,
        ...parameters,
      });
      setFeedback({
        text: copy.settingsSaved,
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
          {copy.chromeExtension} <ArrowDown aria-hidden="true" />
        </Button>
      </div>
      <form className="workspace-settings__form" onSubmit={save} onChange={() => setFeedback(undefined)}>
        <section className="border-y border-border" aria-label={copy.appearance}>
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
          <div className="pt-4" data-setting="skin" tabIndex={-1} role="group" aria-label={copy.workspaceSkin}>
            <SkinPicker copy={copy} />
          </div>
          <ChatAppearanceSettings copy={copy} />
          <div className="flex items-center justify-between gap-3 py-3.5 flex-wrap" role="group" aria-label={copy.interfaceLanguage}>
            <span className="text-[13px] font-semibold">{copy.language}</span>
            <div className="grid justify-items-end gap-1">
              <LanguageSelect value={locale} copy={copy} disabled={!!saving}
                onChange={locale => void persistAppearance({ locale })} />
              {languageError && <span className="text-xs text-destructive" role="alert">{copy.settingsFailed}</span>}
            </div>
          </div>
        </section>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
          <h3 className={workspaceStyles.sectionTitle}>{copy.chatDefaults}</h3>
          {changed && <span className="text-xs font-medium text-primary">{copy.unsavedChanges}</span>}
        </div>
        <div className="flex items-center justify-between gap-4 border-b py-3">
          <div>
            <label className="cursor-pointer text-[13px] font-semibold" htmlFor="chat-app-suggestions">{copy.appSuggestions}</label>
            <p id="app-suggestions-detail" className={settingsStyles.workspaceSettings_rowDetail}>{copy.appSuggestionsDetail}</p>
          </div>
          <Checkbox id="chat-app-suggestions" data-setting="suggestions" aria-describedby="app-suggestions-detail"
            className="size-5" checked={suggestApps} onCheckedChange={checked => setAppSuggestionsPreference(checked === true)} />
        </div>
        <IntentModelSettings />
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
            value={prompt.value}
            rows={4}
            readOnly={saving === "defaults"}
            aria-invalid={promptTooLong || undefined}
            aria-describedby={promptTooLong ? "system-prompt-error system-prompt-hint" : "system-prompt-hint"}
            onChange={(event) => prompt.edit(event.target.value)}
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
                placeholder={copy.defaultValue}
                inputMode="decimal"
                max="2"
                min="0"
                onChange={(event) => temperature.edit(event.target.value)}
                step="0.1"
                type="number"
                value={temperature.value}
              />
            </label>
            <label>
              {copy.topP}
              <Input
                aria-describedby="model-parameters-hint"
                placeholder={copy.defaultValue}
                inputMode="decimal"
                max="1"
                min="0"
                onChange={(event) => topP.edit(event.target.value)}
                step="0.01"
                type="number"
                value={topP.value}
              />
            </label>
            <label>
              {copy.maxTokens}
              <Input
                aria-describedby="model-parameters-hint"
                placeholder={copy.defaultValue}
                inputMode="numeric"
                min="1"
                onChange={(event) => maxTokens.edit(event.target.value)}
                step="1"
                type="number"
                value={maxTokens.value}
              />
            </label>
          </div>
        </fieldset>
        {conflicts.length > 0 && (
          <div className="grid gap-2 py-3 text-sm" role="alert">
            <p>{copy.settingsConflict} {conflicts.map(field => field.label).join(", ")}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" type="button" disabled={!!saving}
                onClick={() => { conflicts.forEach(field => field.keep()); setFeedback(undefined); }}>
                {copy.keepSettingsDraft}
              </Button>
              <Button variant="outline" size="sm" type="button" disabled={!!saving}
                onClick={() => { conflicts.forEach(field => field.discard()); setFeedback(undefined); }}>
                {copy.useSavedSettings}
              </Button>
            </div>
          </div>
        )}
        <div className={settingsStyles.workspaceSettings_actions}>
          <p className="text-xs leading-relaxed text-muted-foreground">{copy.saveDefaultsHint}</p>
          <Button variant="default" type="submit" disabled={!!saving || promptTooLong || !!conflicts.length} aria-busy={saving === "defaults"}>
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
      <DesktopAppSettings />
    </section>
  );
}
