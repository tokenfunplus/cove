import { LocalDocumentsDialog, LocalFileToolsDialog, LocalToolDialog } from "@/components/settings/LocalTools";
import { writingActions } from "./DraftActions";
import { useId, useRef, useState, type ReactNode } from "react";
import { englishConversationCopy as copy } from "@/messages";
import { Link, Workflow, ListFilter, Paperclip, AudioLines, Languages, PenLine, MessageSquareText, Volume2, ImagePlus, FileSearch, FolderSearch, HardDrive, LayoutGrid, ScanText, Scissors, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { localFileTools, type LocalFileTool } from "@/lib/local-file-tools";
import type { AttachmentDraft } from "@/hooks/chat/use-attachment-draft";

type ToolAction = { open: () => void; disabled: boolean };

type Props = {
  attachments: AttachmentDraft;
  projectId?: string;
  disabled: boolean;
  onManage?: () => void;
  onApps?: () => void;
  onTasks?: () => void;
  onWrite?: (instruction: string) => void;
  onDiscover?: (purpose:"image_generation"|"speak") => void;
  onUseText?: (text: string) => boolean;
  compact?: boolean;
  context?: ToolAction;
  attach?: ToolAction;
  webpage?: ToolAction;
};

const fileToolIcons = {
  transcription: AudioLines,
  ocr: ScanText,
  background_removal: Scissors,
} satisfies Record<LocalFileTool, LucideIcon>;

const groupLabel = "px-2.5 pb-1 pt-1.5 text-xs font-medium text-muted-foreground";

function ToolRow({ icon: Icon, children, onClick, disabled }: { icon: LucideIcon; children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="none"
      className="min-h-8 w-full justify-start gap-2.5 whitespace-normal rounded-md px-2.5 py-1.5 text-left text-[0.8125rem] font-medium leading-4 focus-visible:border-transparent focus-visible:bg-muted focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
      disabled={disabled}
      onClick={onClick}
    >
      <Icon aria-hidden="true" className="size-4 text-muted-foreground" />
      {children}
    </Button>
  );
}

export function ComposerLocalTools({
  attachments, projectId, disabled, onManage, onApps, onTasks, onUseText, onWrite, onDiscover, compact = false, context, attach, webpage,
}: Props) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState<{ project?: string }>();
  const [toolOpen, setToolOpen] = useState(false);
  const [fileTool, setFileTool] = useState<LocalFileTool>();
  const localToolsLabel = useId();
  const afterClose = useRef<(() => void) | undefined>(undefined);
  function showDialog(action: ToolAction) {
    afterClose.current = action.open;
    setOpen(false);
  }

  function launch(action: () => void) {
    setOpen(false);
    action();
  }

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" variant="ghost" size={compact ? "icon-sm" : "sm"} disabled={disabled} aria-label="Tools"
            title="Tools" className={compact ? undefined : "gap-1.5 rounded-lg px-2 text-[13px] font-medium text-muted-foreground @max-[510px]:size-8 @max-[510px]:p-0"}>
            <SlidersHorizontal className="size-4" aria-hidden="true" />
            {!compact && <span className="@max-[510px]:sr-only">Tools</span>}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          onCloseAutoFocus={() => {
            const next = afterClose.current;
            afterClose.current = undefined;
            if (next) queueMicrotask(next);
          }}
          side="top"
          align="start"
          sideOffset={6}
          className="w-64 max-w-(--radix-popover-content-available-width) max-h-(--radix-popover-content-available-height) overflow-y-auto overscroll-contain p-1.5"
          aria-label="Chat tools"
        >
          {(context || attach || webpage || onTasks) && (
            <div className="mb-1 border-b border-border pb-1">
              <p className={groupLabel}>Sources and tasks</p>
              {attach && <ToolRow icon={Paperclip} disabled={attach.disabled} onClick={() => launch(attach.open)}>{copy.attachFiles}</ToolRow>}
              {webpage && <ToolRow icon={Link} disabled={webpage.disabled} onClick={() => showDialog(webpage)}>{copy.readWebpage}</ToolRow>}
              {context && <ToolRow icon={ListFilter} disabled={context.disabled} onClick={() => showDialog(context)}>{copy.reviewContext}</ToolRow>}
              {onTasks && <ToolRow icon={Workflow} onClick={() => showDialog({ open: onTasks, disabled: false })}>Tasks</ToolRow>}
            </div>
          )}
          {onWrite && <div role="group" aria-label="Write and edit" className="mb-1 border-b border-border pb-1">
            <p className={groupLabel}>Write and edit · Adds to draft</p>
            <div className="flex gap-0.5">
              {writingActions.map(([name, instruction], index) => {
                const Icon = [Languages, MessageSquareText, PenLine][index]!;
                return <Button key={name} type="button" size="xs" variant="ghost" className="flex-1 flex-col gap-1 py-2 h-auto" onClick={() => launch(() => onWrite(instruction))}>
                  <Icon aria-hidden="true" />{name}
                </Button>;
              })}
            </div>
          </div>}
          <div role="group" aria-labelledby={localToolsLabel}>
            <ToolRow icon={SlidersHorizontal} onClick={() => launch(() => setToolOpen(true))}>Local tools</ToolRow>
            <p id={localToolsLabel} className={groupLabel}>Documents · On this Mac</p>
            <ToolRow icon={FileSearch} onClick={() => launch(() => setSearch({}))}>Search local documents</ToolRow>
            {projectId && (
              <ToolRow icon={FolderSearch} onClick={() => launch(() => setSearch({ project: projectId }))}>
                Search project materials
              </ToolRow>
            )}
            <p className={groupLabel}>Images and PDFs · On this Mac</p>
            {(["ocr", "background_removal"] as const).map(id => (
              <ToolRow key={id} icon={fileToolIcons[id]} onClick={() => launch(() => setFileTool(id))}>{localFileTools[id].title}</ToolRow>
            ))}
            {onDiscover && <ToolRow icon={ImagePlus} onClick={() => launch(() => onDiscover("image_generation"))}>Generate an image</ToolRow>}
            <p className={groupLabel}>Audio · On this Mac</p>
            <ToolRow icon={AudioLines} onClick={() => launch(() => setFileTool("transcription"))}>{localFileTools.transcription.title}</ToolRow>
            {onDiscover && <ToolRow icon={Volume2} onClick={() => launch(() => onDiscover("speak"))}>Read aloud settings</ToolRow>}
          </div>
          {(onApps || onManage) && (
            <div className="mt-1 border-t border-border pt-1">
              {onApps && <ToolRow icon={LayoutGrid} onClick={() => launch(onApps)}>Mini Apps</ToolRow>}
              {onManage && <ToolRow icon={HardDrive} onClick={() => launch(onManage)}>Manage local capabilities</ToolRow>}
            </div>
          )}
        </PopoverContent>
      </Popover>
      {search && (
        <LocalDocumentsDialog
          key={search.project ?? "library"}
          projectId={search.project}
          onClose={() => setSearch(undefined)}
          onUseSources={attachments.addRetrievedSources}
        />
      )}
      {toolOpen && <LocalToolDialog onUseText={onUseText} onClose={() => setToolOpen(false)} />}
      {fileTool && <LocalFileToolsDialog tool={fileTool} onUseText={onUseText} onClose={() => setFileTool(undefined)} />}
    </>
  );
}
