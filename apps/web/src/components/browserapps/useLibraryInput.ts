import { useEffect, useRef, useState } from "react";
import { useWorkspaceActive } from "@/lib/workspace-active";

export function useLibraryInput(drop: (file: File) => void, invalid: () => void, blocked: boolean) {
  const active = useWorkspaceActive();
  const search = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [draggingFile, setDraggingFile] = useState(false);
  useEffect(() => {
    if (!active) return;
    const busy = () => blocked || !!document.querySelector('[role="dialog"], [data-slot="popover-content"]');
    function keyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || busy()) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.matches("textarea, input, select")) && target !== search.current) return;
      if (event.key === "/" && search.current && target !== search.current) {
        event.preventDefault();
        search.current.focus();
        search.current.select();
        return;
      }
      if (!grid.current || event.shiftKey) return;
      const links = Array.from(grid.current.querySelectorAll<HTMLAnchorElement>(".browser-app-open"));
      if (!links.length) return;
      const index = links.findIndex(link => link === target);
      if (event.key === "Enter" && target === search.current) {
        event.preventDefault();
        links[0].click();
        return;
      }
      if (!event.key.startsWith("Arrow")) return;
      if (index < 0 && target !== search.current && target !== document.body && target !== document) return;
      if (target === search.current && ["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      const columns = getComputedStyle(grid.current).gridTemplateColumns.split(" ").length;
      const delta = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[event.key];
      if (!delta) return;
      event.preventDefault();
      if (index >= 0 && index < columns && event.key === "ArrowUp") search.current?.focus();
      else links[index < 0 ? 0 : Math.max(0, Math.min(links.length - 1, index + delta))].focus();
    }
    function drag(event: DragEvent) {
      if (!event.dataTransfer?.types.includes("Files")) return;
      event.preventDefault();
      if (event.type === "drop") {
        setDraggingFile(false);
        if (busy()) return;
        const files = event.dataTransfer.files;
        if (files.length === 1 && /\.coveapp$/i.test(files[0].name)) drop(files[0]);
        else invalid();
      } else {
        event.dataTransfer.dropEffect = busy() ? "none" : "copy";
        setDraggingFile(!busy());
      }
    }
    function leave(event: DragEvent) {
      if (!event.relatedTarget) setDraggingFile(false);
    }
    window.addEventListener("keydown", keyDown);
    window.addEventListener("dragover", drag);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drag);
    return () => {
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("dragover", drag);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drag);
    };
  }, [active, blocked, drop, invalid]);
  return { search, grid, draggingFile };
}
