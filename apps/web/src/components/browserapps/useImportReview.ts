import { useEffect, useRef, useState } from "react";
import { browserApps, type ImportPreview } from "@/api/browser-apps";

export function discardReview(id: string) {
  // The runtime also expires reviews if the session or connection is gone.
  void browserApps.discardReview(id).catch(() => {});
}

export function useImportReview(path: string) {
  const [preview, setPreview] = useState<ImportPreview>();
  const active = useRef<{ id: string; installing: boolean } | null>(null);

  function dismiss() {
    const review = active.current;
    active.current = null;
    if (review && !review.installing) discardReview(review.id);
    setPreview(undefined);
  }

  useEffect(() => {
    const leave = (event: PageTransitionEvent) => {
      if (!event.persisted) dismiss();
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      dismiss();
    };
  }, [path]);

  function show(incoming: ImportPreview) {
    if (active.current && active.current.id !== incoming.id) dismiss();
    active.current = { id: incoming.id, installing: false };
    setPreview(incoming);
  }

  async function install(target: string, name: string, grants: string[], cloud: boolean) {
    const review = active.current;
    if (!review || review.installing) return;
    // The service consumes a successful install. A failure can be retried
    // while the dialog is open, or released if the user already left.
    review.installing = true;
    try {
      const app = await browserApps.install(review.id, target, name, grants, cloud);
      if (active.current === review) dismiss();
      return app;
    } catch (error) {
      review.installing = false;
      if (active.current !== review) discardReview(review.id);
      throw error;
    }
  }

  return { preview, show, dismiss, install };
}
