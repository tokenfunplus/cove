import { TextLink } from "@/components/ui/text-link";
import { useEffect, useRef, useState } from "react";
import { generateLocalImage, processLocalFile } from "@/api/local-models";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogOverlay } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

export function LocalImageDialog({ model, onClose, backgroundReady, initialPrompt = "" }: { initialPrompt?: string; model: { id: string; name: string; sprite_size?: number }; onClose: () => void; backgroundReady?: boolean }) {
  const size = model.sprite_size ?? 512;
  const [prompt, setPrompt] = useState(initialPrompt);
  const tooLong = Array.from(prompt.trim()).length > 1000;
  const [result, setResult] = useState<{ src: string; description: string }>();
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [foreground, setForeground] = useState<string>();
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  function stop() {
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
    setRemoving(false);
  }

  async function generate() {
    const description = prompt.trim();
    if (!description || tooLong || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    try {
      const { png_base64 } = await generateLocalImage(model.id, description, controller.signal);
      if (!controller.signal.aborted) {
        setForeground(undefined);
        setResult({ src: `data:image/png;base64,${png_base64}`, description });
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Image generation failed.");
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  async function cutout() {
    if (!result || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setRemoving(true);
    setError("");
    try {
      const output = await processLocalFile("birefnet-lite", { name: "generated.png", data: result.src.split(",", 2)[1] }, controller.signal);
      if (!controller.signal.aborted && output.png_base64) setForeground(`data:image/png;base64,${output.png_base64}`);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Background removal failed.");
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
        setRemoving(false);
      }
    }
  }

  return <Dialog open label="Generate an image" onClose={onClose} className="fixed inset-0 z-80 flex items-center justify-center p-3">
    <DialogOverlay />
    <DialogContent className="grid max-h-full w-full max-w-lg gap-4 overflow-y-auto rounded-2xl p-5">
      <header className="flex items-center justify-between gap-3">
        <div><h3 className="text-lg font-semibold">Generate an image</h3><p className="text-sm text-muted-foreground">{model.name} · On this Mac · {size} × {size}</p></div>
        <Button variant="ghost" onClick={onClose}>Close</Button>
      </header>
      <label className="grid gap-2 text-sm font-medium">Image description
        <Textarea value={prompt} onChange={e => setPrompt(e.target.value)} aria-invalid={tooLong}
          placeholder={model.id === "pixel32-bilingual" ? "Describe a sprite in English or Chinese" : model.sprite_size ? "Describe a sprite in English" : "Describe a scene in English"} rows={3} />
      </label>
      <div className="flex items-center gap-3">
        <Button disabled={busy || !prompt.trim() || tooLong} onClick={() => void generate()}>Generate image</Button>
        {busy && <Button variant="outline" onClick={stop}>Stop</Button>}
      </div>
      {tooLong && <p role="alert" className="text-sm text-destructive">Shorten the image description to 1,000 characters or fewer. Your original draft is unchanged.</p>}
      {busy && <p role="status" className="text-sm text-muted-foreground">{removing ? "Removing background on this Mac…" : "Generating on this Mac…"}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {result && <figure className="grid gap-2">
        <img src={foreground ?? result.src} alt={result.description} width={size} height={size} className={`h-auto w-full rounded-xl ${model.sprite_size ? "[image-rendering:pixelated]" : ""}`} />
        <figcaption className="flex flex-wrap items-center gap-3">
          <TextLink className="text-sm font-medium text-primary underline" href={foreground ?? result.src} download={`${model.id}${foreground ? "-foreground" : ""}.png`}>Save PNG</TextLink>
          {backgroundReady && (foreground
            ? <Button variant="ghost" size="sm" disabled={busy} onClick={() => setForeground(undefined)}>Show original</Button>
            : <Button variant="outline" size="sm" disabled={busy} onClick={() => void cutout()}>Remove background</Button>)}
        </figcaption>
      </figure>}
    </DialogContent>
  </Dialog>;
}
