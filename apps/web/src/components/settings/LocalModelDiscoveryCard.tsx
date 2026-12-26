import { TextLink } from "@/components/ui/text-link";
import { Button } from "@/components/ui/button";
import { Disclosure, DisclosureTrigger, DisclosureContent } from "@/components/ui/disclosure";
import { useState } from "react";
import { ArrowUpRight, AudioLines, Code2, FileSearch, Image as ImageIcon, Languages, ListFilter, ScanText, Scissors, Sparkles, Tags, Volume2, Waves } from "lucide-react";
import { coveIntentModel, modelWeightLabel, type LocalModel } from "@/lib/local-model-catalog";
import { localModelsCopy as copy } from "@/messages/local-models";
import { localModelsStyles as styles } from "@/styles/local-models";
import { isLocalFileTool, localFileTools, type LocalFileSelection } from "@/lib/local-file-tools";
import { LocalModelControl } from "./LocalModelControl";
import { IntentModelControls } from "./IntentModelSettings";
import { useSettingsNavigation } from "./settings-navigation";

const purposeIcons = { search: FileSearch, rerank: ListFilter, voice: AudioLines, speak: Volume2, write: Sparkles, code: Code2, translate: Languages, ocr: ScanText, vision: ImageIcon, image_generation: Sparkles, background_removal: Scissors, classify: Tags, audio: Waves };

export function LocalModelDiscoveryCard({ model, manage, onUseChat, onUseSearch, onUseSpeech, onUseFile }: {
  model: LocalModel;
  manage: boolean;
  onUseChat?: (modelId: string) => Promise<boolean | undefined>;
  onUseSearch?: (id: string) => void;
  onUseSpeech?: (modelId:string)=>void;
  onUseFile?: (selection: LocalFileSelection) => void;
}) {
  const [useError, setUseError] = useState("");
  const [using, setUsing] = useState(false);
  const Icon = purposeIcons[model.purpose];
  const ready = model.availability === "ready";
  const navigate = useSettingsNavigation();
  const externalChat = !ready && model.role === "Chat model" && model.runtime === "llama.cpp"
    && model.files.some(file => file.endsWith(".gguf"));
  const purpose = model.purpose === "voice" ? "transcription" : model.purpose;
  const fileTool = isLocalFileTool(purpose) ? purpose : undefined;
  const size = modelWeightLabel(model);

  async function useChat() {
    setUsing(true);
    setUseError("");
    try {
      if (!await onUseChat?.(model.id)) setUseError("The local chat catalog is not ready yet. Try again after it loads.");
    } catch {
      setUseError("The local chat model could not be selected. Try again.");
    } finally {
      setUsing(false);
    }
  }

  return <article className={ready ? styles.card : styles.exploreCard} aria-labelledby={`local-model-${model.id}`}>
    {ready ? <header>
    <div className={styles.cardTop}>
      <span className={ready ? styles.icon : styles.exploreIcon}><Icon className="size-4" aria-hidden="true" /></span>
      <span className={styles.badge}>{model.role}</span>
      <span className={styles.weight}>{size}</span>
    </div>
    <h5 id={`local-model-${model.id}`} className={styles.benefit}>{model.benefit}</h5>
    <p className={styles.model}>{model.name}</p>
    </header> : <header className={styles.exploreHeader}>
      <span className={styles.exploreIcon}><Icon className="size-4" aria-hidden="true" /></span>
      <div className="min-w-0 flex-1"><h5 id={`local-model-${model.id}`} className="text-sm font-semibold leading-relaxed">{model.benefit}</h5><p className={styles.model}>{model.name}</p></div>
      <span className={styles.weight}>{size}</span>
    </header>}
    <div className={ready ? "flex flex-1 flex-col" : "min-w-0 pl-11"}>
    <p className={styles.example}>{model.example}</p>
    <div className={styles.metadata}><span>{model.languageLabel}</span><span>{ready ? model.format : copy.availabilities.explore}</span></div>
    {ready && <p className={styles.limitation}>{model.limitation}</p>}
    {externalChat && navigate && (
      <Button type="button" size="sm" variant="outline" className="mt-3" aria-label={`Connect a local server for ${model.name}`} onClick={() => navigate("provider", model.name)}>
        Connect a local server
      </Button>
    )}
    {useError && <p role="alert" className="mt-3 text-sm text-destructive">{useError}</p>}
    {manage && ready && <div className="mt-auto">
      {model.id === coveIntentModel.id ? (
        <div className="pt-4"><IntentModelControls compact /></div>
      ) : (
        <LocalModelControl id={model.id} compact onUse={fileTool ? () => onUseFile?.({ tool: fileTool, initialModel: model.id }) : model.purpose==="speak"?()=>onUseSpeech?.(model.id):model.purpose === "search" ? () => onUseSearch?.(model.id) : model.role === "Chat model" && onUseChat ? () => void useChat() : undefined} useLabel={fileTool ? localFileTools[fileTool].title : model.purpose==="speak"?"Speech settings":model.purpose === "search" ? "Open document search" : "Use in this chat"} useDisabled={using} />
      )}
    </div>}
    <Disclosure className={styles.details}>
      <DisclosureTrigger>{copy.details}</DisclosureTrigger><DisclosureContent>
      {!ready && <p className="mt-3"><strong className="font-medium text-foreground">{copy.limitation}: </strong>{model.limitation}</p>}
      <dl>
        <dt>Publisher</dt><dd>{model.publisher}</dd>
        <dt>Format</dt><dd>{model.format}</dd>
        <dt>{copy.source}</dt><dd>{model.source}</dd>
        <dt>{copy.license}</dt><dd><TextLink href={model.licenseUrl} target="_blank" rel="noopener noreferrer">{model.license}<span className="sr-only"> license for {model.name} (external website)</span></TextLink></dd>
        <dt>{copy.runtime}</dt><dd>{model.runtime}</dd>
        {model.revision && <><dt>{copy.revision}</dt><dd className="break-all font-mono text-xs">{model.revision}</dd></>}
      </dl>
      <ul className="my-3 grid gap-1">{model.files.map(file => <li key={file}><code>{file}</code></li>)}</ul>
      <p>{model.setup}</p>
      <div className={styles.actions}>
        <TextLink href={model.filesUrl} target="_blank" rel="noopener noreferrer">{copy.files}<ArrowUpRight className="size-3.5" aria-hidden="true" /><span className="sr-only"> for {model.name} (external website)</span></TextLink>
        <TextLink href={model.modelUrl} target="_blank" rel="noopener noreferrer">{copy.model}<ArrowUpRight className="size-3.5" aria-hidden="true" /><span className="sr-only">: {model.name} (external website)</span></TextLink>
      </div>
    </DisclosureContent></Disclosure>
    </div>
  </article>;
}
