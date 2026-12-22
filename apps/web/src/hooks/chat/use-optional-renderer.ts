import { useEffect, useState } from "react";

// Keep the plain answer mounted during chunk loading or a transient failure.
// Dynamic imports share their in-flight work and the browser's module cache.
export function useOptionalRenderer<T extends object>(enabled: boolean, load: () => Promise<T>) {
  const [renderer, setRenderer] = useState<T>();
  useEffect(() => {
    if (!enabled || renderer) return;
    let disposed = false;
    void load().then(module => {
      if (!disposed) setRenderer(module);
    }, () => { /* Retry on the next eligible mount. */ });
    return () => { disposed = true; };
  }, [enabled, load, renderer]);
  return enabled ? renderer : undefined;
}
