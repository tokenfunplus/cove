import type { SpeechConfiguration } from "@cove/api-contract";
import { useEffect, useState } from "react";
import type { BrowserApp } from "@/api/browser-apps";
import { getSpeechConfiguration } from "@/api/speech";
import type { CameraCaptureRequest } from "@/lib/browser-app-host-tools";

export const cameraLanguages = {
  "zh-CN": {name: "Mandarin (China)", code: "zh"},
  "ja-JP": {name: "Japanese", code: "ja"},
  "en-US": {name: "English (US)", code: "en"},
} as const;

export type CameraLanguage = keyof typeof cameraLanguages;
export type CameraModel = {id: string; label: string; modelId: string; role?: string};

// Mirror speech.Manager's language and voice selection. A bilingual model can
// share a single voice, or have separate voices for each supported language.
export function cameraModels(app: BrowserApp, language: CameraLanguage, config: SpeechConfiguration) {
  const {settings, models} = config;
  const lang = cameraLanguages[language].code;
  const preferred = lang === "en" ? settings.english_model_id : lang === "zh" ? settings.chinese_model_id : "";
  const choices: CameraModel[] = [];
  for (const model of models) {
    if (!model.installed || !model.runtime_ready || !model.languages.includes(lang)) continue;
    const voice = model.voices.find(v => v.id === (settings.profiles[model.id]?.voice_id ?? model.default_voice));
    const matching = model.voices.find(v => v.language === lang);
    const selected = voice?.language === lang ? voice : matching ?? voice;
    if (!selected) continue;
    choices.push({id: "model:" + model.id, label: model.name + " · " + selected.name, modelId: model.id});
    for (const role of app.modelRoles ?? []) {
      if (role.speechModelId !== model.id) continue;
      const assigned = role.voiceId ? model.voices.find(v => v.id === role.voiceId) : selected;
      if (!assigned || (matching && assigned.language !== lang)) continue;
      choices.push({
        id: "role:" + role.id, label: role.id + " · " + model.name + " · " + assigned.name,
        role: role.id, modelId: model.id,
      });
    }
  }
  const rank = (v: CameraModel) => v.role ? 0 : settings.mode === "manual" && v.modelId === settings.model_id
    ? 1 : v.modelId === preferred ? 2 : 3;
  return choices.sort((a, b) => rank(a) - rank(b));
}

// Only the trusted review dialog sees the installed inventory. A slow lookup
// cannot hold up Start or change the user's choice after the camera opens.
export function useCameraVoices(request: CameraCaptureRequest, app: BrowserApp | undefined,
  review: boolean, signal: AbortSignal) {
  const [choices, setChoices] = useState<CameraModel[]>();
  const [preference, select] = useState<string>();
  const language = request.voiceLanguage;
  useEffect(() => {
    if (!app || !language || !review || signal.aborted) return;
    const query = new AbortController();
    const stop = () => query.abort();
    signal.addEventListener("abort", stop, {once: true});
    void getSpeechConfiguration(query.signal)
      .then(config => { if (!query.signal.aborted) setChoices(cameraModels(app, language, config)); })
      .catch(() => { if (!query.signal.aborted) setChoices([]); });
    return () => { stop(); signal.removeEventListener("abort", stop); };
  }, [app, language, review, signal]);
  const local = request.voiceEngine === "local" && preference === undefined;
  const model = local ? choices?.[0] : choices?.find(item => item.id === preference);
  return {model, choices, select, fallback: local && !model};
}
