import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bookmark, Check, FolderOpen } from "lucide-react";
import { libraryKey, saveItem } from "@/api/chat-library";
import { projectKeys } from "@/api/projects";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import type { AnswerTools } from "@/hooks/chat/use-answer-tools";
import { useStudio } from "./StudioContext";
import { Scope } from "./LibraryPanel";

export function CanvasActions({ tools }: { tools: AnswerTools }) {
  const studio = useStudio();
  if (!studio) return null;
  return (
    <CanvasControls
      tools={tools}
      project={tools.documentSource?.saveProjectId ?? studio.project}
      open={() => studio.open("canvas", { canvasProject: tools.documentSource?.saveProjectId })}
    />
  );
}
function CanvasControls({
  tools,
  project,
  open,
}: {
  tools: AnswerTools;
  project: string;
  open: () => void;
}) {
  const doc = tools.documentSource;
  const [naming, setNaming] = useState(false);
  const [title, rename] = useState("");
  const [projectId, assign] = useState("");
  const cache = useQueryClient();
  const save = useMutation({
    mutationFn: saveItem,
    onSuccess: (item) => {
      void cache.invalidateQueries({ queryKey: libraryKey });
      if (item.project_id)
        void cache.invalidateQueries({ queryKey: [...projectKeys, item.project_id] });
      if (doc) tools.markSaved(doc, item);
      setNaming(false);
    },
  });
  const saved = doc?.canvas;
  const saveNow = (asCopy: boolean) => {
    if (!doc || save.isPending || tools.busy || !tools.history.content.trim()) return;
    if (asCopy && (!title.trim() || (projectId && projectId !== project))) return;
    const item = asCopy ? undefined : saved;
    save.mutate({
      id: item?.id ?? "",
      revision: item?.revision ?? 0,
      kind: "canvas",
      paused: false,
      title: item?.title ?? title.trim(),
      project_id: item?.project_id ?? projectId,
      body: tools.history.content,
    });
  };
  const changed = saved?.body !== tools.history.content;
  function startNaming() {
    rename(
      saved?.title ??
        tools.history.content
          .split("\n")[0]
          .replace(/^#+\s*/, "")
          .slice(0, 80)
          .replace(/[\uD800-\uDBFF]$/, ""),
    );
    save.reset();
    assign(saved?.project_id ?? project);
    setNaming(true);
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-1">
        <Button
          size={doc ? "icon-sm" : "sm"}
          variant={doc ? "ghost" : "outline"}
          className="text-muted-foreground"
          title="Canvas"
          onClick={open}
        >
          <FolderOpen />
          <span className={doc ? "sr-only" : undefined}>Canvas</span>
        </Button>
        {doc && (
          <Button
            size="sm"
            className="h-8 rounded-lg px-2.5 text-xs"
            disabled={
              naming || tools.busy || save.isPending || !changed || !tools.history.content.trim()
            }
            onClick={() => (saved ? saveNow(false) : startNaming())}
          >
            {!changed ? (
              <>
                <Check />
                Saved
              </>
            ) : (
              <>
                <Bookmark />
                {saved ? "Save version" : "Save canvas"}
              </>
            )}
          </Button>
        )}
        {saved && (
          <Button
            size="sm"
            className="h-8 rounded-lg px-2 text-xs"
            variant="outline"
            disabled={naming || save.isPending}
            onClick={startNaming}
          >
            Save copy
          </Button>
        )}
      </div>
      {naming && (
        <form
          className="flex w-full flex-wrap items-center gap-2 py-1"
          onSubmit={(e) => {
            e.preventDefault();
            saveNow(true);
          }}
        >
          <Input
            disabled={save.isPending}
            aria-label="Canvas title"
            placeholder="Canvas title"
            className="h-8 rounded-lg"
            maxLength={100}
            value={title}
            onChange={(e) => rename(e.target.value)}
          />
          <Scope locked={save.isPending} project={project} value={projectId} choose={assign} />
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={save.isPending}
            onClick={() => setNaming(false)}
          >
            Cancel
          </Button>
          <Button
            size="xs"
            disabled={
              tools.busy ||
              save.isPending ||
              !title.trim() ||
              !tools.history.content.trim() ||
              (!!projectId && projectId !== project)
            }
          >
            Save
          </Button>
        </form>
      )}
      {save.error && (
        <p role="alert" className="w-full text-xs text-destructive">
          {save.error.message}
        </p>
      )}
    </>
  );
}
