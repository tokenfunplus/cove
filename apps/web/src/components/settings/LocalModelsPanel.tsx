import { useEffect, useState } from "react";
import type { LocalModelStatus, PreparedWebSource } from "@cove/api-contract";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TextLink } from "@/components/ui/text-link";
import { importPetInst } from "@/api/local-models";
import { useLocalModels } from "@/api/hooks/useLocalModels";
import { LocalModelControl } from "./LocalModelControl";
import { LocalDocumentsDialog } from "./LocalDocumentsDialog";
import { LocalFileToolsDialog } from "./LocalFileToolsDialog";
import { isLocalFileTool, localFileTools, type LocalFileSelection } from "@/lib/local-file-tools";
import { LocalModelDiscovery } from "./LocalModelDiscovery";
import { SpeechSettingsPanel } from "./SpeechSettingsPanel";
import { localModelCatalog } from "@/lib/local-model-catalog";

type LocalEntry = {tab:"installed"|"discover"|"speech";purpose?:"speak"|"vision"|"image_generation";modelId?:string};
type PanelProps = {entry?:LocalEntry;manage?:boolean;onUseSources?:(sources:PreparedWebSource[])=>boolean;onUseChat?:(modelId:string)=>Promise<boolean|undefined>};
export function LocalModelsPanel(props:PanelProps){
 const [tab,setTab]=useState<LocalEntry["tab"]>(props.entry?.tab??"installed");
 const [discovered,setDiscovered]=useState(props.entry?.tab==="discover");
 const [speechVisited,setSpeechVisited]=useState(props.entry?.tab==="speech");
 const [speechModel,setSpeechModel]=useState(props.entry?.modelId);
 // Explicit requests may select the same model again after editing another model in the retained panel.
 const [speechSelectionRevision,setSpeechSelectionRevision]=useState(0);
 const [request,setRequest]=useState<{purpose?:"speak"|"vision"|"image_generation"}|undefined>(props.entry);
 useEffect(()=>{if(props.entry){setTab(props.entry.tab);if(props.entry.tab==="speech")setSpeechVisited(true);setSpeechModel(props.entry.modelId);if(props.entry.tab==="speech"&&props.entry.modelId)setSpeechSelectionRevision(value=>value+1);setRequest(props.entry);if(props.entry.tab==="discover")setDiscovered(true);}},[props.entry]);
 function useSpeech(modelId:string){setSpeechSelectionRevision(value=>value+1);setSpeechVisited(true);setSpeechModel(modelId);setTab("speech");}
 function discoverSpeech(){setRequest({purpose:"speak"});setDiscovered(true);setTab("discover");}
 function selectTab(value: LocalEntry["tab"]) { setTab(value); if(value==="speech")setSpeechVisited(true); if(value==="discover")setDiscovered(true); }
 if(!props.manage)return <LocalModelDiscovery {...props}/>;
 return <section aria-label="On this Mac" className="grid gap-5">
  <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"><h3 className="text-xl font-semibold">On this Mac</h3>
  <div className="flex gap-1 rounded-xl bg-muted/50 p-1" role="group" aria-label="Local capability views">{(["installed","discover","speech"] as const).map(value=><Button key={value} size="sm" variant={tab===value?"secondary":"ghost"} aria-pressed={tab===value} onClick={()=>selectTab(value)}>{value==="installed"?"Installed":value==="discover"?"Discover":"Speech"}</Button>)}</div>
  <p className="w-full text-xs leading-relaxed text-muted-foreground">Local image, speech, search, and chat models. Model files are downloaded once.</p></header>
  {tab==="installed"&&<InstalledCapabilities {...props} onUseSpeech={useSpeech} onDiscover={()=>selectTab("discover")}/>}
  {discovered&&<div hidden={tab!=="discover"}><LocalModelDiscovery {...props} onUseSpeech={useSpeech} request={request}/></div>}
  {speechVisited&&<div hidden={tab!=="speech"}><SpeechSettingsPanel active={tab==="speech"} initialModelId={speechModel} selectionRevision={speechSelectionRevision} onDiscover={discoverSpeech}/></div>}
 </section>;
}
function InstalledCapabilities({onUseChat,onUseSources,onDiscover,onUseSpeech}:PanelProps&{onDiscover:()=>void;onUseSpeech:(id:string)=>void}){
 const models=useLocalModels();const [documents,setDocuments]=useState<string>();const [using,setUsing]=useState(false);const [error,setError]=useState("");
 const [fileTool, setFileTool] = useState<LocalFileSelection>();
 async function useChat(modelId:string){setUsing(true);setError("");try{if(!await onUseChat?.(modelId))setError("The local chat target is not ready yet. Try again after its catalog loads.");}catch{setError("The local chat model could not be selected. Try again.");}finally{setUsing(false);}}
 const petModel = models.data?.find(model => model.role === "pet_action");
 const installed=models.data?.filter(model => model.role !== "pet_action" && model.state !== "not_installed")??[];
 return <>
  {models.isLoading&&<p role="status">Loading installed capabilities…</p>}
  {models.isError&&<p role="alert">Installed capabilities could not be loaded.</p>}
  {!models.isLoading&&!models.isError&&!installed.length&&<div className="grid justify-items-start gap-3 rounded-xl border border-dashed border-border p-5"><h4 className="font-medium">Start with something useful</h4><p className="text-sm text-muted-foreground">Download a model to create images, ask about a picture, read aloud, or chat offline.</p><Button onClick={onDiscover}>Discover local capabilities</Button></div>}
  {installed.map(model => {
    const search = model.role === "embedding" || model.id === "bge-small-zh";
    const tool = isLocalFileTool(model.role) ? model.role : undefined;
    return <article key={model.id} className="rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold">{model.id === "bge-small-zh" ? "Search your documents" : model.name}</h4>
        <span className="text-xs text-muted-foreground">{model.role === "chat" ? "Chat model" : model.role === "tts" ? "Speech tool" : model.role === "text_to_image" ? "Image generator" : "Tool"} · On this Mac</span>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">{model.id === "bge-small-zh" ? "Find and preview original passages in selected documents. Search uses BGE Small Chinese." : localModelCatalog.find(item => item.id === model.id)?.limitation ?? "Experimental local model. Verify all outputs."}</p>
      <LocalModelControl id={model.id} onUse={tool ? () => setFileTool({ tool, initialModel: model.id }) : model.role === "tts" ? () => onUseSpeech(model.id) : search ? () => setDocuments(model.id) : model.role === "chat" && onUseChat ? () => void useChat(model.id) : undefined}
        useLabel={tool ? localFileTools[tool].title : model.role === "tts" ? "Speech settings" : search ? "Open document search" : "Use in this chat"} useDisabled={using} />
    </article>;
  })}
  {petModel && <PetInstControl model={petModel} onImported={() => models.refetch()} />}
  {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  {documents&&<LocalDocumentsDialog initialModel={documents} onClose={()=>setDocuments(undefined)} onUseSources={onUseSources}/>}
  {fileTool && <LocalFileToolsDialog {...fileTool} onClose={() => setFileTool(undefined)} />}
 </>;
}

function PetInstControl({model, onImported}: {model: LocalModelStatus; onImported: () => Promise<unknown>}) {
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");

  async function selectFile(file: File | undefined) {
    if (!file || importing) return;
    setError("");
    if (file.size !== model.bytes) {
      setError("Choose the published PetInst 270M v2.2 Q8_0 GGUF file.");
      return;
    }
    setImporting(true);
    try {
      await importPetInst(file);
      await onImported();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "PetInst could not be imported.");
    } finally {
      setImporting(false);
    }
  }

  return <article className="grid gap-3 rounded-xl border border-border p-4">
    <h4 className="font-semibold">{model.name}</h4>
    <p className="text-sm text-muted-foreground">Selects actions for virtual pets using the on-device inference runtime.</p>
    {model.state === "installed" ? <LocalModelControl id={model.id} /> : <>
      <p className="text-sm text-muted-foreground">
        Accept the model terms and download the Q8_0 GGUF on Hugging Face, then import it here.
      </p>
      <TextLink className="w-fit text-sm" href={model.source_url} target="_blank" rel="noopener noreferrer">Open PetInst on Hugging Face</TextLink>
      {!model.runtime_ready && <p className="text-sm text-muted-foreground">The bundled inference runtime requires Apple Silicon with macOS 13.3 or later.</p>}
      <label className="grid gap-2 text-sm">
        PetInst GGUF file
        <Input type="file" accept=".gguf" disabled={!model.runtime_ready || importing}
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            void selectFile(file);
          }} />
      </label>
      {importing && <p role="status" className="text-sm">Verifying and importing the model…</p>}
    </>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </article>;
}
