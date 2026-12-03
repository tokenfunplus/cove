import { useState, type ReactNode } from "react";
import { FileSearch, LayoutGrid, HardDrive, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { LocalDocumentsDialog } from "@/components/settings/LocalDocumentsDialog";
import { LocalFileToolsDialog } from "@/components/settings/LocalFileToolsDialog";
import { localFileTools, type LocalFileTool } from "@/lib/local-file-tools";
import type { AttachmentDraft } from "@/hooks/chat/use-attachment-draft";

export function ComposerLocalTools({attachments,projectId,disabled,onManage,onApps,onUseText,compact=false,actions}:{attachments:AttachmentDraft;projectId?:string;disabled:boolean;onManage?:()=>void;onApps?:()=>void;onUseText?:(text:string)=>void;compact?:boolean;actions?:ReactNode}){
 const [open,setOpen]=useState(false);
 const [search,setSearch]=useState<{project?:string}>();
 const [fileTool, setFileTool] = useState<LocalFileTool>();
 function start(project?:string){setOpen(false);setSearch({project});}
 return <>
  <Popover open={open} onOpenChange={setOpen}>
   <PopoverTrigger asChild><Button type="button" variant="ghost" size={compact?"icon-sm":"sm"} disabled={disabled} aria-label="Tools"><Wrench className="size-4" aria-hidden="true"/>{!compact&&"Tools"}</Button></PopoverTrigger>
   <PopoverContent align="start" className="grid w-72 gap-2" aria-label="Chat tools">
    {actions&&<><p className="px-2 text-xs font-medium text-muted-foreground">Attachments and context</p><div className="flex items-center gap-1 px-2">{actions}</div></>}
    <p className="px-2 text-xs font-medium text-muted-foreground">Runs on this Mac</p>
    <Button variant="ghost" className="justify-start" onClick={()=>start()}><FileSearch aria-hidden="true"/>Search local documents</Button>
    {projectId&&<Button variant="ghost" className="justify-start" onClick={()=>start(projectId)}><FileSearch aria-hidden="true"/>Search project materials</Button>}
    {(Object.keys(localFileTools) as LocalFileTool[]).map(id => <Button key={id} variant="ghost" className="justify-start"
      onClick={() => { setOpen(false); setFileTool(id); }}>{localFileTools[id].title}</Button>)}
    {onApps&&<Button variant="ghost" className="justify-start" onClick={()=>{setOpen(false);onApps();}}><LayoutGrid aria-hidden="true"/>Mini Apps</Button>}
    {onManage&&<Button variant="ghost" className="justify-start" onClick={()=>{setOpen(false);onManage();}}><HardDrive aria-hidden="true"/>Manage local capabilities</Button>}
   </PopoverContent>
  </Popover>
  {search&&<LocalDocumentsDialog key={search.project??"library"} projectId={search.project} onClose={()=>setSearch(undefined)} onUseSources={sources=>attachments.addRetrievedSources(sources)}/>}
  {fileTool && <LocalFileToolsDialog tool={fileTool} onUseText={onUseText} onClose={() => setFileTool(undefined)} />}
 </>;
}
