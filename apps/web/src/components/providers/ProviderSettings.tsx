import { ModelPicker } from "./ModelPicker";
import { settingsStyles } from "@/styles/settings";
import { primitivesStyles } from "@/styles/primitives";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { defaultModelAfterTest } from "@/components/providers/model-selection";
import {
  providerConnectionLabel,
  providerConnectionStatus,
  providerErrorFeedback,
  isLocalProviderSetupError,
  type ProviderFeedback,
} from "@/components/providers/provider-feedback";
import { FrontSelect } from "@/components/ui/front-select";
import { englishConversationCopy, type ApplicationCopy } from "@/messages";
import {
  type ProviderProfile,
  type ProviderProfileInput,
  type ProviderModelMetadata,
  type ProviderValidationResponse,
} from "@cove/api-contract";
import { KeyRound } from "lucide-react";
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ProviderAuthMethod } from "@cove/api-contract";
import { allowsNoAuthentication, providerPresetId, providerPresets } from "@/lib/provider-presets";
import { ServerModelHint } from "@/components/settings/settings-navigation";

function sameProfileRevision(left?: ProviderProfile, right?: ProviderProfile) {
  return left?.id === right?.id &&
    left?.updated_at === right?.updated_at &&
    left?.configured === right?.configured;
}

export function ProviderSettings({
  id,
  profiles: allProfiles,
  initialProviderId,
  initialPreset: requestedPreset,
  onSave,
  onFinishSetup,
  onTest,
  onDelete,
  onDeleteKey,
  onOpenLocalModels,
  copy = englishConversationCopy,
}: {
  id?: string;
  profiles: ProviderProfile[];
  initialProviderId?: string;
  initialPreset?: string;
  onSave: (input: ProviderProfileInput) => Promise<ProviderProfile>;
  onFinishSetup?: (saved: ProviderProfile) => Promise<boolean>;
  onTest: (
    input: ProviderProfileInput,
  ) => Promise<string[] | ProviderValidationResponse>;
  onDelete: (id: string) => Promise<void>;
  onDeleteKey: (id: string) => Promise<void>;
  onOpenLocalModels?:()=>void;
  copy?: ApplicationCopy;
}) {
  const profiles=allProfiles.filter((profile):profile is ProviderProfile & {kind:"nearai"|"openai_compatible"}=>profile.kind!=="local");
  const serverModel = useContext(ServerModelHint);
  // Only prefill a previously unopened form. Navigation must preserve edits.
  const initialPreset = requestedPreset ?? (serverModel && !profiles.length ? "llamacpp" : undefined);
  const template = providerPresets.find(item => item.id === initialPreset);
  const near = initialPreset === "nearai";
  const existing = initialPreset
    ? profiles.find(profile => near && profile.kind === "nearai")
    : profiles.find(profile => profile.id === initialProviderId) ?? profiles[0];
  const [selectedProviderId, setSelectedProviderId] = useState(
    existing?.id ?? (initialPreset ? "__new__" : ""),
  );
  const selectedProfile = profiles.find(
    (profile) => profile.id === selectedProviderId,
  );
  const [kind, setKind] = useState<"nearai" | "openai_compatible">(
    selectedProfile?.kind ?? (near ? "nearai" : "openai_compatible"),
  );
  const [name, setName] = useState(selectedProfile?.name ?? template?.name ?? (near ? "NearAI" : ""));
  const [endpoint, setEndpoint] = useState(selectedProfile?.endpoint ?? template?.endpoint ?? (near ? "https://cloud-api.near.ai" : ""));
  const [presetId, setPresetId] = useState(() => initialPreset ?? providerPresetId(selectedProfile));
  const [authMethod, setAuthMethod] = useState<ProviderAuthMethod>(
    selectedProfile?.auth_method ?? template?.auth_method ?? "bearer",
  );
  const [model, setModel] = useState(selectedProfile?.model_id ?? "");
  const [secret, setSecret] = useState("");
  const [models, setModels] = useState<string[]>(
    selectedProfile?.model_id ? [selectedProfile.model_id] : [],
  );
  const [metadata, setMetadata] = useState<
    Record<string, ProviderModelMetadata>
  >({});
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const testRevision = useRef(0);
  const verifiedModelRevision = useRef<number | undefined>(undefined);
  const [isDeleting, setIsDeleting] = useState(false);
  const [connectionTest, setConnectionTest] = useState<
    "idle" | "verified" | "failed"
  >("idle");
  const [feedback, setFeedback] = useState<
    ProviderFeedback & { retrySelection?: ProviderProfile }
  >();
  const [rotateOpen, setRotateOpen] = useState(false);
  const preferredSelection = useRef({
    id: initialProviderId,
    applied: Boolean(initialPreset) || profiles.some((profile) => profile.id === initialProviderId),
  });
  const busy = isTesting || isDeleting || isSaving;
  const keyless = authMethod === "none";
  const preset = providerPresets.find(item => item.id === providerPresetId({ kind, endpoint }));
  const localServer = kind === "openai_compatible" && allowsNoAuthentication(endpoint);
  const canRefreshCatalog = selectedProfile && (preset?.id === "trustedrouter" || preset?.id === "aiapi-network" || localServer);
  const connectionDraft = useMemo(
    () => Symbol(),
    [selectedProfile?.id, kind, endpoint, authMethod, model, secret],
  );
  const currentForm = useRef({ connectionDraft, profile: selectedProfile });
  const publishedProfile = useRef<ProviderProfile | undefined>(undefined);

  // Invalidate pending results and model proofs whenever their connection or
  // credentials change. The proof holds only a revision, never a Provider Key.
  useLayoutEffect(() => {
    if (!sameProfileRevision(currentForm.current.profile, selectedProfile)) {
      if (!publishedProfile.current || !sameProfileRevision(publishedProfile.current, selectedProfile)) {
        setConnectionTest("idle");
        setFeedback(undefined);
      }
      publishedProfile.current = undefined;
    }
    currentForm.current = { connectionDraft, profile: selectedProfile };
    setIsTesting(false);
    return () => { testRevision.current++; };
  }, [connectionDraft, selectedProfile?.id, selectedProfile?.updated_at, selectedProfile?.configured]);

  useEffect(() => {
    if (preferredSelection.current.id !== initialProviderId) {
      preferredSelection.current = { id: initialProviderId, applied: false };
    }
    if (busy) return;
    const preferred = profiles.find((profile) => profile.id === initialProviderId);
    if (preferred && !preferredSelection.current.applied) {
      preferredSelection.current.applied = true;
      if (selectedProviderId !== preferred.id) selectProvider(preferred.id);
      return;
    }
    if (
      selectedProviderId === "__new__" ||
      (selectedProviderId && selectedProfile)
    ) {
      return;
    }
    if (profiles.length === 0) {
      return;
    }
    selectProvider(
      profiles.find((profile) => profile.id === initialProviderId)?.id ??
        profiles[0].id,
    );
  }, [busy, initialProviderId, profiles, selectedProfile, selectedProviderId]);

  const input = (modelId = model): ProviderProfileInput => ({
    id: selectedProfile?.id,
    kind,
    name,
    endpoint,
    model_id: modelId,
    auth_method: authMethod,
    ...(secret ? { secret } : {}),
  });

  function selectProvider(id: string) {
    const profile = profiles.find((candidate) => candidate.id === id);
    setSelectedProviderId(id);
    setKind(profile?.kind ?? "openai_compatible");
    setPresetId(providerPresetId(profile));
    setName(profile?.name ?? "");
    setEndpoint(profile?.endpoint ?? "");
    setAuthMethod(profile?.auth_method ?? "bearer");
    setModel(profile?.model_id ?? "");
    setModels(profile?.model_id ? [profile.model_id] : []);
    setMetadata({});
    setSecret("");
    setConnectionTest("idle");
    setFeedback(undefined);
  }

  function startNewProvider() {
    setSelectedProviderId("__new__");
    setKind("openai_compatible");
    setPresetId("openai_compatible");
    setName("");
    setEndpoint("");
    setAuthMethod("bearer");
    setModel("");
    setModels([]);
    setMetadata({});
    setSecret("");
    setConnectionTest("idle");
    setFeedback(undefined);
  }

  function destinationNeedsKey() {
    const normalize = (value: string) => {
      try {
        return new URL(value).href.replace(/\/+$/, "");
      } catch {
        return value.trim();
      }
    };
    return Boolean(
      !keyless && selectedProfile?.configured &&
        !secret.trim() &&
        (normalize(endpoint) !== normalize(selectedProfile.endpoint) || authMethod !== selectedProfile.auth_method),
    );
  }

  function connectionFeedback(error: unknown) {
    const result = providerErrorFeedback(error, copy);
    if (keyless && result.text === copy.authenticationFailed) {
      return { ...result, text: "The local server requires authentication. Choose Bearer and enter its API token." };
    }
    return result;
  }

  async function testConnection(scope: "selectedModel" | "catalog" = "selectedModel") {
    if (destinationNeedsKey()) {
      setFeedback({ text: copy.providerDestinationKeyRequired, tone: "error" });
      return;
    }
    const revision = ++testRevision.current;
    setIsTesting(true);
    setConnectionTest("idle");
    setFeedback(undefined);
    try {
      const result = await onTest(input(scope === "catalog" ? "" : model));
      if (revision !== testRevision.current) return;
      const availableModels = Array.isArray(result) ? result : result.models;
      setMetadata(
        Object.fromEntries(
          (Array.isArray(result) ? [] : (result.model_metadata ?? [])).map(
            (item) => [item.id, item],
          ),
        ),
      );
      setModels(availableModels);
      const nextModel = defaultModelAfterTest(
        availableModels,
        model,
        preset?.id ?? kind,
      );
      if (nextModel !== model) {
        setModel(nextModel);
      }
      if (scope === "catalog" || ((canRefreshCatalog || localServer) && !model)) {
        setConnectionTest("idle");
        setFeedback(availableModels.length
          ? { text: copy.modelListRefreshed, tone: "success" }
          : { text: copy.noModels, tone: "error" });
      } else {
        if (model && nextModel === model) verifiedModelRevision.current = revision;
        setConnectionTest("verified");
        setFeedback({ text: copy.providerTested, tone: "success" });
      }
    } catch (error) {
      if (revision !== testRevision.current) return;
      setConnectionTest(isLocalProviderSetupError(error) ? "idle" : "failed");
      setFeedback(connectionFeedback(error));
    } finally {
      if (revision === testRevision.current) setIsTesting(false);
    }
  }

  async function finishSetup(saved: ProviderProfile) {
    if (onFinishSetup && !(await onFinishSetup(saved))) {
      setFeedback({
        text: "Provider saved. Could not save your model selection.",
        tone: "error",
        retrySelection: saved,
      });
      return;
    }
    setFeedback({ text: copy.providerSaved, tone: "success" });
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (destinationNeedsKey()) {
      setFeedback({ text: copy.providerDestinationKeyRequired, tone: "error" });
      return;
    }
    if (!name.trim()) {
      setFeedback({ text: copy.providerNameRequired, tone: "error" });
      return;
    }
    if (!model.trim()) {
      setFeedback({ text: copy.modelRequired, tone: "error" });
      return;
    }
    setIsSaving(true);
    const revision = testRevision.current;
    try {
      if (feedback?.retrySelection) {
        await finishSetup(feedback.retrySelection);
        return;
      }
      const draft = input();
      let savedTestStatus = connectionTest;
      // Saving a keyed profile only validates a newly supplied key. Check a
      // replacement model with the saved key if it has only been discovered.
      if (canRefreshCatalog && !keyless && model !== selectedProfile.model_id && !secret && verifiedModelRevision.current !== revision) {
        await onTest(draft);
        if (revision !== testRevision.current) return;
        verifiedModelRevision.current = revision;
        savedTestStatus = "verified";
        setConnectionTest("verified");
      }
      const saved = await onSave(draft);
      const current = currentForm.current;
      if (
        current.connectionDraft !== connectionDraft ||
        (!sameProfileRevision(current.profile, selectedProfile) && !sameProfileRevision(current.profile, saved))
      ) return;
      // The profile query can publish this revision before or after onSave resolves.
      publishedProfile.current = saved;
      setSelectedProviderId(saved.id);
      setKind(saved.kind==="local"?"openai_compatible":saved.kind);
      setName(saved.name);
      setEndpoint(saved.endpoint);
      setAuthMethod(saved.auth_method);
      setModel(saved.model_id);
      setModels(saved.model_id ? [saved.model_id] : models);
      setSecret("");
      setConnectionTest(secret || keyless ? "verified" : savedTestStatus);
      await finishSetup(saved);
    } catch (error) {
      if (revision === testRevision.current) setFeedback(connectionFeedback(error));
    } finally {
      setIsSaving(false);
    }
  }

  async function removeKey() {
    if (!selectedProfile) {
      return;
    }
    setIsDeleting(true);
    setFeedback(undefined);
    try {
      await onDeleteKey(selectedProfile.id);
      setSecret("");
      setConnectionTest("idle");
      setFeedback({ text: copy.keyDeleted, tone: "success" });
    } catch (error) {
      setFeedback(providerErrorFeedback(error, copy, copy.keyDeleteFailed));
    } finally {
      setIsDeleting(false);
    }
  }

  async function removeProvider() {
    if (!selectedProfile) {
      return;
    }
    setIsDeleting(true);
    setFeedback(undefined);
    try {
      await onDelete(selectedProfile.id);
      startNewProvider();
      setFeedback({ text: copy.providerDeleted, tone: "success" });
    } catch (error) {
      setFeedback(
        providerErrorFeedback(error, copy, copy.providerDeleteFailed),
      );
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <section
      className="provider-settings"
      id={id}
      aria-label={copy.providerSettings}
    >
      <div className={settingsStyles.providerSettings_heading}>
        <div>
          <h2>{copy.providerSettings}</h2>
        </div>
        <Badge
          className={cn(
            settingsStyles.providerStatus,
            `provider-status provider-status--${providerConnectionStatus(connectionTest, selectedProfile?.configured)}`,
          )}
          data-connection-test={connectionTest}
        >
          {keyless && connectionTest === "idle" ? (selectedProfile?.configured ? "Local service configured" : "Not tested") : providerConnectionLabel(
            connectionTest,
            selectedProfile?.configured,
            copy,
          )}
        </Badge>
      </div>
      <p className={settingsStyles.settingsSection_lede}>
        {copy.settingsProviderLede}
      </p>
      {serverModel ? (
        <aside className="mb-4 grid gap-2 rounded-xl bg-muted p-3 text-sm">
          <strong>Connect {serverModel}</strong>
          <p>
            Load the GGUF in a compatible server such as llama.cpp. Cove does not install or verify this file.
            External servers cannot be used with “Only on this Mac”.
          </p>
          <p>
            {localServer
              ? `Choose ${selectedProfile ? copy.refreshModelList : copy.testConnection}, then select the matching model ID reported by your server.`
              : `${selectedProfile ? `Choose ${copy.newProvider}, then select` : "Select"} llama.cpp, Ollama or LM Studio under Connection type.`}
          </p>
        </aside>
      ) : initialProviderId==="cove-local" && <div className="mb-4 grid gap-2 rounded-xl bg-muted p-3 text-sm"><p>Your current model runs on this Mac. Manage its download in Local models; it does not use a Provider Key.</p><Button variant="outline" onClick={onOpenLocalModels}>Open Local models</Button></div>}
      <form className="provider-settings__form" onSubmit={save}>
        <fieldset disabled={busy} className="min-w-0 border-0 p-0">
          <div
            className={cn(
              settingsStyles.prov,
              `prov${selectedProfile?.configured ? " prov--configured" : ""}`,
            )}
          >
            <div className={settingsStyles.prov_head}>
              <span
                className={cn(
                  settingsStyles.prov_sq,
                  `prov__sq${kind === "nearai" ? " prov__sq--sig" : ""}`,
                )}
              />
              <span className={settingsStyles.prov_name}>
                {name || copy.newProvider}
              </span>
              <span
                className={cn(
                  settingsStyles.prov_kind,
                  `prov__kind${kind === "nearai" ? " prov__kind--sig" : ""}`,
                )}
              >
                {kind === "nearai"
                  ? copy.presetConfidential
                  : preset ? `Preset · ${allowsNoAuthentication(endpoint) ? "Local service" : "Cloud"}` : copy.customEndpoint}
              </span>
              <span className={settingsStyles.prov_status}>
                <span
                  className={cn(
                    primitivesStyles.dot,
                    `dot${selectedProfile?.configured ? "" : " dot--grey"}`,
                  )}
                />
                {keyless ? "No API key required" : selectedProfile?.configured
                  ? copy.keyInKeychainConfigured
                  : copy.unconfigured}
              </span>
            </div>
            <div className={settingsStyles.prov_body}>
              {profiles.length > 0 ? (
                <FrontSelect
                  ariaLabel={copy.provider}
                  label={copy.provider}
                  options={[
                    ...profiles.map((profile) => ({
                      value: profile.id,
                      label: profile.name,
                    })),
                    { value: "__new__", label: copy.newProvider },
                  ]}
                  value={selectedProviderId}
                  onValueChange={(providerId) => {
                    preferredSelection.current.applied = true;
                    providerId === "__new__"
                      ? startNewProvider()
                      : selectProvider(providerId);
                  }}
                />
              ) : null}
              {selectedProfile ? (
                <dl className={settingsStyles.specLine}>
                  <dt>{copy.connectionType}</dt>
                  <dd>
                    {kind === "nearai" ? copy.nearai : providerPresets.find(preset => preset.id === providerPresetId(selectedProfile))?.name ?? copy.openaiCompatible}
                  </dd>
                </dl>
              ) : (
                <FrontSelect
                  ariaLabel={copy.connectionType}
                  label={copy.connectionType}
                  options={[
                    { value: "nearai", label: copy.nearai },
                    ...providerPresets.map(preset => ({ value: preset.id, label: preset.name })),
                    {
                      value: "openai_compatible",
                      label: copy.openaiCompatible,
                    },
                  ]}
                  value={presetId}
                  onValueChange={(value) => {
                    if (value === presetId) return;
                    const preset = providerPresets.find(item => item.id === value);
                    const nextKind = value === "nearai" ? "nearai" : "openai_compatible";
                    setPresetId(value);
                    setKind(nextKind);
                    setName(nextKind === "nearai" ? "NearAI" : preset?.name ?? "");
                    setEndpoint(nextKind === "nearai" ? "https://cloud-api.near.ai" : preset?.endpoint ?? "");
                    setAuthMethod(preset?.auth_method ?? "bearer");
                    setSecret("");
                    setModel("");
                    setModels([]);
                    setMetadata({});
                    setConnectionTest("idle");
                    setFeedback(undefined);
                  }}
                />
              )}
              <label>
                {copy.displayName}
                <Input
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    setFeedback(undefined);
                  }}
                />
              </label>
              <label>
                {copy.endpoint}
                <Input
                  readOnly={kind === "nearai"}
                  value={endpoint}
                  onChange={(event) => {
                    const value = event.target.value;
                    setEndpoint(value);
                    setPresetId(providerPresetId({ kind, endpoint: value }));
                    setConnectionTest("idle");
                    setFeedback(undefined);
                    setModels([]);
                    setMetadata({});
                    setModel("");
                  }}
                  onBlur={() => { if (authMethod === "none" && !allowsNoAuthentication(endpoint)) setAuthMethod("bearer"); }}
                />
              </label>
              <FrontSelect
                ariaLabel={copy.authentication}
                disabled={kind === "nearai"}
                label={copy.authentication}
                options={[
                  { value: "bearer", label: copy.bearer },
                  { value: "x_api_key", label: copy.apiKeyHeader },
                  { value: "none", label: "None (local service)", disabled: !allowsNoAuthentication(endpoint) || kind === "nearai" },
                ]}
                value={authMethod}
                onValueChange={(value) => {
                  setAuthMethod(value as ProviderAuthMethod);
                  if (value === "none") setSecret("");
                  setConnectionTest("idle");
                  setFeedback(undefined);
                  setModels([]);
                  setMetadata({});
                  setModel("");
                }}
              />
              {keyless && <p className="text-sm text-muted-foreground">Start the local server and load a model, then test the connection. Choose Bearer if the server requires an API token.</p>}
              {presetId === "minimax" && <p className="text-sm text-muted-foreground">Models are listed from MiniMax documentation. Testing checks access with a short chat request. Use a platform API key for this endpoint.</p>}
              {presetId === "trustedrouter" && <p className="text-sm text-muted-foreground">Uses ordinary HTTPS/TLS inference in Cove; Cove does not verify TrustedRouter Confidential Space attestation or inference receipts.</p>}
              <ModelPicker
                ariaLabel={copy.model}
                label={copy.model}
                copy={copy}
                providerId={selectedProfile?.id ?? "setup"}
                models={models}
                metadata={metadata}
                showPrivacyMode={kind === "nearai"}
                value={model}
                onValueChange={(value) => {
                  if (value === model) return;
                  setModel(value);
                  setConnectionTest("idle");
                  setFeedback(undefined);
                }}
                placeholder={copy.selectModel}
              />
              {model && (
                <p className="text-xs text-muted-foreground">
                  Testing or saving can send “Connection test” to this model. Your draft and history stay out of the test.
                </p>
              )}
              {canRefreshCatalog && (
                <Button className="justify-self-start" variant="outline" size="sm" type="button" onClick={() => void testConnection("catalog")}>
                  {copy.refreshModelList}
                </Button>
              )}
            </div>
            {!keyless && <div
              className={cn(
                settingsStyles.rotate,
                `rotate${rotateOpen || !selectedProfile?.configured ? " is-open" : ""}`,
              )}
            >
              <div className={settingsStyles.rotate_label}>
                {copy.keyRotation}
              </div>
              <label>
                {copy.secret}
                <Input
                  autoComplete="new-password"
                  type="password"
                  value={secret}
                  onChange={(event) => {
                    setSecret(event.target.value);
                    setConnectionTest("idle");
                    setFeedback(undefined);
                  }}
                />
              </label>
              <p className={settingsStyles.rotate_hint}>
                {copy.keyRotationHint}
              </p>
            </div>}
            <div
              className={cn(
                settingsStyles.prov_foot,
                "provider-settings__actions",
              )}
            >
              <Button
                variant="outline"
                type="button"
                onClick={() => void testConnection()}
                disabled={busy}
              >
                {isTesting ? copy.testing : copy.testConnection}
              </Button>
              {!keyless && <Button
                variant="outline"
                type="button"
                onClick={() => setRotateOpen((open) => !open)}
                disabled={busy}
              >
                <KeyRound aria-hidden="true" size={13} strokeWidth={1.8} />
                {copy.rotateKey}
              </Button>}
              <Button variant="default" type="submit" disabled={busy}>
                {isSaving
                  ? copy.saving
                  : feedback?.retrySelection
                    ? "Retry model selection"
                    : copy.saveProvider}
              </Button>
            </div>
            {selectedProfile && (
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-2">
                {!keyless && <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  className="text-destructive"
                  onClick={() => void removeKey()}
                  disabled={busy || !selectedProfile.configured}
                >
                  {copy.removeKey}
                </Button>}
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  className="text-destructive"
                  onClick={() => void removeProvider()}
                  disabled={busy}
                >
                  {copy.removeProvider}
                </Button>
              </div>
            )}
          </div>
        </fieldset>
      </form>
      {feedback ? (
        <p
          className={cn(
            settingsStyles.providerSettings_message,
            `provider-settings__message provider-settings__message--${feedback.tone}`,
          )}
          role="status"
        >
          {feedback.text}
        </p>
      ) : null}
    </section>
  );
}
