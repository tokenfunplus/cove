import { createChromePairing, revokeChromeAccess } from "@/api/chrome-extension";
import { useState } from "react";

export function useChromeExtension() {
  const [busy, setBusy] = useState(false);

  // Pairing codes stay in the requesting view's memory.
  async function run<T>(command: () => Promise<T>): Promise<T> {
    setBusy(true);
    try {
      return await command();
    } finally {
      setBusy(false);
    }
  }

  return {
    busy,
    createPairing: () => run(createChromePairing),
    revokeAccess: () => run(revokeChromeAccess),
  };
}
