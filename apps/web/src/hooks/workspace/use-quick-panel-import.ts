import { useLayoutEffect, useRef, useState } from "react";
import { postQuickPanelMessage, quickPanelImportEvent } from "@/lib/quick-panel";

const maximumTextBytes = 60_000;
const maximumFileBytes = 4 * 1024 * 1024;
const maximumPendingImports = 4;
const maximumRecentImports = 32;
const importIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

type PanelImport = {
  id: string;
  text: string;
  imagePNG?: string;
  textIssue?: string;
  attachment?: { name: string; data: string; source: "finder" | "photo" };
};

type ImportPayload = Partial<Record<"id" | "text" | "imagePNG" | "textIssue" | "fileName" | "fileData" | "fileSource", unknown>>;

function validBase64(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length % 4 !== 0 ||
      value.length > 4 * Math.ceil(maximumFileBytes / 3) || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  return value.length * 3 / 4 - padding <= maximumFileBytes;
}

function validPNG(value: unknown): value is string {
  if (!validBase64(value) || !value.startsWith("iVBORw0KGgo")) return false;
  try {
    const bytes = atob(value);
    if (bytes.length < 33 || bytes.slice(12, 16) !== "IHDR") return false;
    const dimensions = new DataView(Uint8Array.from(bytes.slice(16, 24), c => c.charCodeAt(0)).buffer);
    const width = dimensions.getUint32(0);
    const height = dimensions.getUint32(4);
    return width > 0 && height > 0 && width <= 8192 && height <= 8192 && width * height <= 16_777_216;
  } catch {
    return false;
  }
}

function importAttachment(name: unknown, data: unknown, source: unknown): PanelImport["attachment"] {
  if (typeof name !== "string" || name.length > 400 || Array.from(name).length > 200 ||
      /[/\\\p{Cc}]/u.test(name) || !/\.(pdf|png|txt|md|markdown)$/i.test(name) ||
      (source !== "finder" && source !== "photo") || !validBase64(data)) return undefined;
  if (source === "photo" && (name !== "Photo.png" || !validPNG(data))) return undefined;
  return { name, data, source };
}

export function useQuickPanelImport(onError: (message: string) => void) {
  const queueRef = useRef<PanelImport[]>([]);
  const [queue, setQueue] = useState<PanelImport[]>([]);
  const recent = useRef(new Set<string>());

  function updateQueue(next: PanelImport[]) {
    queueRef.current = next;
    setQueue(next);
  }

  // The listener must be installed before useQuickPanelBridge announces readiness.
  useLayoutEffect(() => {
    const received = recent.current;
    function receive(event: Event) {
      const detail = (event as CustomEvent<ImportPayload>).detail;
      const id = detail?.id;
      if (typeof id !== "string" || !importIdPattern.test(id)) return;
      event.preventDefault();
      if (received.has(id) || queueRef.current.some(item => item.id === id)) return;
      const { text, imagePNG, textIssue, fileName, fileData, fileSource } = detail;
      if (imagePNG !== undefined && !validPNG(imagePNG)) {
        postQuickPanelMessage({ action: "import-rejected", id });
        onError("Cove could not import the screenshot. Capture a smaller area and try again.");
        return;
      }
      const hasFile = fileName !== undefined || fileData !== undefined || fileSource !== undefined;
      const attachment = hasFile ? importAttachment(fileName, fileData, fileSource) : undefined;
      if (hasFile && (!attachment || imagePNG !== undefined)) {
        postQuickPanelMessage({ action: "import-rejected", id });
        onError("Cove could not import the file. Choose one supported file up to 4 MiB.");
        return;
      }
      if (typeof text !== "string" || text.length > maximumTextBytes || (!imagePNG && !attachment && !text.trim()) ||
          new TextEncoder().encode(text).length > maximumTextBytes) {
        postQuickPanelMessage({ action: "import-rejected", id });
        onError("Cove could not import this text. Try a shorter selection.");
        return;
      }
      if (queueRef.current.length >= maximumPendingImports) {
        postQuickPanelMessage({ action: "import-rejected", id });
        onError("Review or dismiss pending imports before importing more content.");
        return;
      }
      received.add(id);
      if (received.size > maximumRecentImports) received.delete(received.values().next().value!);
      const item: PanelImport = {
        id, text, imagePNG, attachment,
        textIssue: imagePNG && typeof textIssue === "string" ? textIssue.slice(0, 240) : undefined,
      };
      updateQueue([...queueRef.current, item]);
    }
    window.addEventListener(quickPanelImportEvent, receive);
    return () => window.removeEventListener(quickPanelImportEvent, receive);
  }, [onError]);

  function take(id: string, apply?: (item: PanelImport) => boolean) {
    const [item, ...rest] = queueRef.current;
    if (item?.id !== id || (apply && !apply(item))) return;
    updateQueue(rest);
    postQuickPanelMessage({ action: "import-consumed", id });
    return item;
  }

  return { pending: queue[0], take };
}
