import { useId, useState, type ReactNode } from "react";
import { AudioLines, FileSearch, FolderSearch, HardDrive, LayoutGrid, ScanText, Scissors, Wrench, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { LocalDocumentsDialog } from "@/components/settings/LocalDocumentsDialog";
import { LocalFileToolsDialog } from "@/components/settings/LocalFileToolsDialog";
import { localFileTools, type LocalFileTool } from "@/lib/local-file-tools";
import type { AttachmentDraft } from "@/hooks/chat/use-attachment-draft";

type Props = {
  attachments: AttachmentDraft;
  projectId?: string;
  disabled: boolean;
  onManage?: () => void;
  onApps?: () => void;
  onUseText?: (text: string) => boolean;
  compact?: boolean;
  actions?: ReactNode;
};

const fileToolIcons = {
  transcription: AudioLines,
  ocr: ScanText,
  background_removal: Scissors,
} satisfies Record<LocalFileTool, LucideIcon>;

const groupLabel = "px-2.5 pb-1 pt-1.5 text-xs font-medium text-muted-foreground";

function ToolRow({ icon: Icon, children, onClick }: { icon: LucideIcon; children: ReactNode; onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="none"
      className="min-h-8 w-full justify-start gap-2.5 whitespace-normal rounded-md px-2.5 py-1.5 text-left text-[0.8125rem] font-medium leading-4 focus-visible:border-transparent focus-visible:bg-muted focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
      onClick={onClick}
    >
      <Icon aria-hidden="true" className="size-4 text-muted-foreground" />
      {children}
    </Button>
  );
}

export function ComposerLocalTools({
  attachments, projectId, disabled, onManage, onApps, onUseText, compact = false, actions,
}: Props) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState<{ project?: string }>();
  const [fileTool, setFileTool] = useState<LocalFileTool>();
  const localToolsLabel = useId();

  function launch(action: () => void) {
    setOpen(false);
    action();
  }

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" variant="ghost" size={compact ? "icon-sm" : "sm"} disabled={disabled} aria-label="Tools">
            <Wrench className="size-4" aria-hidden="true" />
            {!compact && "Tools"}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          align="start"
          sideOffset={6}
          className="w-64 max-w-(--radix-popover-content-available-width) p-1.5"
          aria-label="Chat tools"
        >
          {actions && (
            <div className="mb-1 border-b border-border pb-1">
              <p className={groupLabel}>Attachments and context</p>
              <div className="flex flex-wrap items-center gap-0.5 px-1">{actions}</div>
            </div>
          )}
          <div role="group" aria-labelledby={localToolsLabel}>
            <p id={localToolsLabel} className={groupLabel}>Runs on this Mac</p>
            <ToolRow icon={FileSearch} onClick={() => launch(() => setSearch({}))}>Search local documents</ToolRow>
            {projectId && (
              <ToolRow icon={FolderSearch} onClick={() => launch(() => setSearch({ project: projectId }))}>
                Search project materials
              </ToolRow>
            )}
            {(Object.keys(localFileTools) as LocalFileTool[]).map((id) => (
              <ToolRow key={id} icon={fileToolIcons[id]} onClick={() => launch(() => setFileTool(id))}>
                {localFileTools[id].title}
              </ToolRow>
            ))}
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
      {fileTool && <LocalFileToolsDialog tool={fileTool} onUseText={onUseText} onClose={() => setFileTool(undefined)} />}
    </>
  );
}
