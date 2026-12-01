import { createHash, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFile, rename, rm } from "node:fs/promises";
import path from "node:path";

export async function downloadVerifiedRuntime(target, url, digest, curl = spawnSync) {
  const partial = target + ".partial";
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      await rm(partial, { force: true });
      const address = new URL(url);
      // A cached release redirect can contain an expired asset authorization.
      // Retry the original URL with a fresh query, never the signed redirect.
      if (attempt) address.searchParams.set("cove_retry", randomUUID());
      console.log(`Downloading ${path.basename(target)} (attempt ${attempt + 1}/3)`);
      const result = curl("curl", [
        "--fail", "--silent", "--show-error", "--location",
        "--proto", "=https", "--proto-redir", "=https",
        "--connect-timeout", "30", "--max-time", "300",
        "--output", partial, address.href,
      ], { stdio: "inherit" });
      if (result.status !== 0) {
        if (attempt < 2) continue;
        throw new Error(`Speech runtime download failed: ${path.basename(target)} after 3 attempts`);
      }
      const bytes = await readFile(partial);
      if (createHash("sha256").update(bytes).digest("hex") !== digest) {
        throw new Error(`Speech runtime SHA-256 mismatch: ${path.basename(target)}`);
      }
      await rename(partial, target);
      return target;
    }
  } finally {
    await rm(partial, { force: true });
  }
}
