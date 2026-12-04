import { useQuery } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import type { SpeechModel } from "@cove/api-contract";
import type { BrowserApp, BrowserModelRole } from "@/api/browser-apps";
import { providerCatalogQueryOptions } from "@/api/hooks/useProviders";
import { speechKey } from "@/api/queryKeys";
import { getSpeechConfiguration } from "@/api/speech";
import { Button } from "@/components/ui/button";
import { FrontSelect } from "@/components/ui/front-select";
import { Input } from "@/components/ui/input";

type ProviderOption = { id: string; name: string };

function RoleFields({ role, providers, speechModels, allowAI, allowSpeech, update, remove }: {
  role: BrowserModelRole;
  providers: ProviderOption[];
  speechModels: SpeechModel[];
  allowAI: boolean;
  allowSpeech: boolean;
  update: (role: BrowserModelRole) => void;
  remove: () => void;
}) {
  const catalog = useQuery(providerCatalogQueryOptions(allowAI ? role.providerId ?? "" : ""));
  const speech = speechModels.find(item => item.id === role.speechModelId);
  return (
    <fieldset aria-label={`Model role ${role.id}`} className="grid gap-3 rounded-xl border border-border p-4">
      <div className="flex items-end gap-2">
        <label className="min-w-0 flex-1">Role ID
          <Input value={role.id} maxLength={64} placeholder="moderator"
            onChange={event => update({...role, id: event.target.value})} />
        </label>
        <Button variant="ghost" size="icon-sm" aria-label={`Remove role ${role.id}`} onClick={remove}><Trash2 /></Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {allowAI && <>
          <FrontSelect label="Role provider" value={role.providerId ?? ""}
            options={[{value:"", label:"Use app default"}, ...providers.map(p => ({value:p.id, label:p.name}))]}
            onValueChange={providerId => update({...role, providerId, modelId:""})} />
          {role.providerId && <FrontSelect label="Role language model" value={role.modelId ?? ""}
            options={[{value:"", label:"Choose a model"}, ...(catalog.data?.models ?? []).map(id => ({value:id, label:id}))]}
            onValueChange={modelId => update({...role, modelId})} />}
        </>}
        {allowSpeech && <>
          <FrontSelect label="Speech model" value={role.speechModelId ?? ""}
            options={[{value:"", label:"Use Cove speech settings"}, ...speechModels.map(model => ({
              value:model.id, label:model.installed && model.runtime_ready ? model.name : model.name + " (unavailable)",
              disabled:!model.installed || !model.runtime_ready,
            }))]}
            onValueChange={speechModelId => update({...role, speechModelId, voiceId:""})} />
          {speech && <FrontSelect label="Role voice" value={role.voiceId ?? ""} searchable={speech.voices.length > 12}
            options={[{value:"", label:"Use model voice setting"}, ...speech.voices.map(voice => ({value:voice.id, label:voice.name}))]}
            onValueChange={voiceId => update({...role, voiceId})} />}
        </>}
      </div>
      {catalog.isError && <p role="alert">Could not load this provider's models. <Button size="sm" variant="link" onClick={() => void catalog.refetch()}>Retry</Button></p>}
    </fieldset>
  );
}

export function AppModelRoles({ app, providers, change }: {
  app: BrowserApp;
  providers: ProviderOption[];
  change: (roles: BrowserModelRole[]) => void;
}) {
  const roles = app.modelRoles ?? [];
  const allowAI = app.grants.includes("ai.generate");
  const allowSpeech = app.grants.includes("speech.speak");
  const speech = useQuery({queryKey:speechKey, queryFn:({signal}) => getSpeechConfiguration(signal),
    retry:false, enabled:allowSpeech && roles.length > 0});
  function add() {
    let number = roles.length + 1;
    while (roles.some(role => role.id === "role-" + number)) number++;
    change([...roles, {id:"role-" + number}]);
  }
  return (
    <section aria-label="Model roles" className="my-5 grid gap-3">
      <h3>Model roles</h3>
      <p>Assign models to speakers or tasks. Use the role IDs expected by your app.</p>
      {roles.map((role, index) => <RoleFields key={index} role={role} providers={providers}
        allowAI={allowAI} allowSpeech={allowSpeech} speechModels={speech.data?.models ?? []}
        update={next => change(roles.map((item, i) => i === index ? next : item))}
        remove={() => change(roles.filter((_, i) => i !== index))} />)}
      {allowSpeech && speech.isError && <p role="alert">Could not load speech models. <Button size="sm" variant="link" onClick={() => void speech.refetch()}>Retry</Button></p>}
      <Button className="justify-self-start" variant="outline" size="sm" onClick={add}><Plus />Add role</Button>
    </section>
  );
}
