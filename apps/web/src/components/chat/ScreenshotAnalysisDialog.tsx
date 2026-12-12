import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogOverlay } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { postQuickPanelMessage } from "@/lib/quick-panel";
import { screenshotTableCSV } from "@/lib/screenshot-table";

const eventName = "cove-screenshot-analysis";
type Rect = { x: number; y: number; width: number; height: number };
type NativeResult =
  | { id: string; kind: "location"; label: string; rect: Rect }
  | { id: string; kind: "table"; rows: string[][] }
  | { id: string; kind: "error"; message: string }
  | { id: string; kind: "saved" | "cancelled" };

function validLocation(rect: Rect | undefined): rect is Rect {
  if (!rect) return false;
  const { x, y, width, height } = rect;
  return [x, y, width, height].every(Number.isFinite)
    && x >= 0 && y >= 0 && width > 0 && height > 0
    && x + width <= 1.000001 && y + height <= 1.000001;
}

export function ScreenshotAnalysisDialog({
  imagePNG,
  onClose,
}: {
  imagePNG: string;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [location, setLocation] = useState<{ label: string; rect: Rect }>();
  const [rows, setRows] = useState<string[][]>();
  const [feedback, setFeedback] = useState("");
  const [imageSize, setImageSize] = useState<{ width: number; height: number }>();
  const [busy, setBusy] = useState<"locate" | "table" | "save">();
  const pending = useRef<{ id: string; timer?: number; kind: NonNullable<typeof busy> } | undefined>(undefined);

  useEffect(() => {
    function receive(event: Event) {
      const result = (event as CustomEvent<NativeResult>).detail;
      if (!result || result.id !== pending.current?.id) return;
      clearTimeout(pending.current.timer);
      pending.current = undefined;
      setBusy(undefined);
      switch (result.kind) {
        case "error":
          setFeedback(result.message);
          break;
        case "location":
          if (validLocation(result.rect)) {
            setLocation(result);
            setFeedback(`Look for “${result.label}” inside the outline.`);
          } else {
            setFeedback("Cove could not locate the label reliably.");
          }
          break;
        case "table":
          if (Array.isArray(result.rows) && result.rows.length > 0 && result.rows.length <= 100 &&
              Array.isArray(result.rows[0]) && result.rows[0].length > 0 && result.rows[0].length <= 30 &&
              result.rows.every(row => Array.isArray(row) && row.length === result.rows[0].length && row.every(cell => typeof cell === "string"))) {
            setRows(result.rows);
            setFeedback("Review and edit the cells before saving.");
          } else {
            setFeedback("Cove could not prepare this table. Capture a smaller area.");
          }
          break;
        case "saved":
          setFeedback("CSV saved.");
          break;
      }
    }
    window.addEventListener(eventName, receive);
    return () => {
      window.removeEventListener(eventName, receive);
      const request = pending.current;
      if (request) {
        clearTimeout(request.timer);
        if (request.kind !== "save") postQuickPanelMessage({ action: "cancel-screenshot-analysis", id: request.id });
        pending.current = undefined;
      }
    };
  }, []);

  function request(kind: "locate" | "table" | "save") {
    if (pending.current || (kind === "locate" && !query.trim()) || (kind === "save" && !rows)) return;
    setFeedback("");
    if (kind === "locate") setLocation(undefined);
    setBusy(kind);
    const id = crypto.randomUUID();
    if (kind === "save") {
      pending.current = { id, kind };
      postQuickPanelMessage({ action: "save-screenshot-csv", id, csv: screenshotTableCSV(rows!) });
    } else {
      const timer = window.setTimeout(() => {
        if (pending.current?.id !== id) return;
        pending.current = undefined;
        postQuickPanelMessage({ action: "cancel-screenshot-analysis", id });
        setBusy(undefined);
        setFeedback("The Quick Panel did not respond. Try again.");
      }, 30_000);
      pending.current = { id, timer, kind };
      postQuickPanelMessage({ action: "analyze-screenshot", id, operation: kind, imagePNG, label: kind === "locate" ? query.trim() : undefined });
    }
  }

  return (
    <Dialog open onClose={busy === "save" ? () => {} : onClose} label="Analyze screenshot" className="fixed inset-0 z-50 flex items-center justify-center p-3">
      <DialogOverlay />
      <DialogContent className="flex max-h-[calc(100dvh-24px)] w-full max-w-2xl flex-col gap-3 overflow-y-auto rounded-2xl p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">Analyze screenshot</h2>
          <Button type="button" size="xs" variant="ghost" disabled={busy === "save"} onClick={onClose}>Close</Button>
        </div>
        <div className="relative mx-auto w-fit max-w-full"
          style={imageSize ? { width: `min(100%, ${imageSize.width}px, ${32 * imageSize.width / imageSize.height}dvh)` } : undefined}>
          <img alt="Screenshot to analyze" src={`data:image/png;base64,${imagePNG}`} className="block h-auto w-full rounded-md"
            onLoad={event => {
              const { naturalWidth: width, naturalHeight: height } = event.currentTarget;
              if (width && height) setImageSize({ width, height });
            }} />
          {location && imageSize && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute rounded-sm border-2 border-amber-400 outline outline-1 outline-black/70"
              style={{
                left: `${location.rect.x * 100}%`,
                top: `${location.rect.y * 100}%`,
                width: `${location.rect.width * 100}%`,
                height: `${location.rect.height * 100}%`,
              }}
            />
          )}
        </div>
        <form className="flex items-center gap-2" onSubmit={event => { event.preventDefault(); request("locate"); }}>
          <Input aria-label="Text to locate" value={query} onChange={event => setQuery(event.target.value)} placeholder="Text visible on screen" maxLength={80} />
          <Button type="submit" size="sm" variant="outline" disabled={!!busy || !query.trim()}>Locate text</Button>
        </form>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" disabled={!!busy} onClick={() => request("table")}>Extract table</Button>
          {rows && <Button type="button" size="sm" disabled={!!busy} onClick={() => request("save")}>Save CSV</Button>}
          <span className="text-xs text-muted-foreground">Table recognition requires macOS 26 or later.</span>
        </div>
        {(feedback || busy) && <p role="status" className="text-xs text-muted-foreground">{busy === "save" ? "Choose where to save the CSV." : busy ? "Analyzing on this Mac…" : feedback}</p>}
        {rows && (
          <div className="max-h-48 overflow-auto rounded-md border border-border">
            <table aria-label="Recognized table" className="min-w-full border-collapse">
              <tbody>
                {rows.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    {row.map((cell, columnIndex) => (
                      <td className="border border-border p-1" key={columnIndex}>
                        <Textarea aria-label={`Row ${rowIndex + 1}, column ${columnIndex + 1}`}
                          value={cell} rows={1} maxLength={4_000} disabled={busy === "save"}
                          className="block min-h-6 w-32 min-w-24 rounded-none border-0 bg-transparent p-1 text-xs focus-visible:outline-ring"
                          onChange={event => {
                            const value = event.target.value;
                            setRows(current => current?.map((currentRow, i) => i === rowIndex
                              ? currentRow.map((currentCell, j) => j === columnIndex ? value : currentCell)
                              : currentRow));
                          }}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
