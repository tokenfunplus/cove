import { useState } from "react";
import { useLocalModels } from "@/api/hooks/useLocalModels";
import { LocalImageDialog } from "@/components/settings/LocalImageDialog";
import { LocalModelControl } from "@/components/settings/LocalModelControl";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogOverlay } from "@/components/ui/dialog";
import { FrontSelect } from "@/components/ui/front-select";

export default function LocalImageSkill({ draft, onClose }: { draft: string; onClose: () => void }) {
  const models = useLocalModels();
  const [selected, setSelected] = useState<string>();
  const [generating, setGenerating] = useState(false);
  const images = models.data?.filter(item => item.role === "text_to_image") ?? [];
  const model = images.find(item => item.id === selected)
    ?? images.find(item => item.state === "installed" && item.runtime_ready) ?? images[0];

  if (generating && model && model.id === selected) {
    return <LocalImageDialog model={model} initialPrompt={draft} onClose={onClose}
      backgroundReady={models.data?.some(item => item.role === "background_removal" && item.state === "installed" && item.runtime_ready)} />;
  }
  return (
    <Dialog open label="Local image model" onClose={onClose} className="fixed inset-0 z-80 flex items-center justify-center p-3">
      <DialogOverlay />
      <DialogContent className="grid max-h-full w-full max-w-md gap-4 overflow-y-auto rounded-2xl p-5">
        <h2 className="font-semibold">Generate an image on this Mac</h2>
        {model ? <>
          <FrontSelect label="Image model" value={model.id} onValueChange={setSelected}
            options={images.map(item => ({ value: item.id, label: item.name }))} />
          {model.state === "installed" && model.runtime_ready ?
            <Button type="button" onClick={() => { setSelected(model.id); setGenerating(true); }}>Review prompt</Button> :
            <LocalModelControl key={model.id} id={model.id} compact />}
        </> : <p role="status">{models.isPending ? "Loading models…" : "Image models are unavailable."}</p>}
        <Button type="button" variant="ghost" onClick={onClose}>Close</Button>
      </DialogContent>
    </Dialog>
  );
}
