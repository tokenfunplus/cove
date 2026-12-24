import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = fileURLToPath(new URL("../", import.meta.url));
const paths = {
  "cove-sdk.js": "services/local-service/internal/appruntime/assets/cove-sdk.js",
  "cove-sdk.d.ts": "docs/cove-sdk.d.ts",
};
const lock = join(root, "cove-sdk.lock.json");
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const { values: { check, from, version, sha256: digest } } = parseArgs({
  options: {
    check: { type: "boolean" },
    from: { type: "string" },
    version: { type: "string" },
    sha256: { type: "string" },
  },
});
if (check ? from !== undefined || version !== undefined || digest !== undefined
          : !from || !version || !digest) {
  throw new Error("Use --check or --from DIRECTORY --version VERSION --sha256 MANIFEST_DIGEST");
}

const manifest = await readFile(check ? lock : join(from, "manifest.json"));
if (!check && sha256(manifest) !== digest) throw new Error("Manifest checksum mismatch");
const pin = JSON.parse(manifest);
if (pin.format !== "cove.host-sdk/1" || pin.source !== "tokenfunplus/cove-sdk" ||
    pin.name !== "@tokenfunplus/cove-sdk" || !/^\d+\.\d+\.\d+(-[\w.-]+)?$/.test(pin.version) ||
    !/^\d+\.\d+\.\d+$/.test(pin.sdkVersion) || (!check && version !== pin.version)) {
  throw new Error("Unexpected SDK package or version");
}

// Read only known paths and validate the entire pair before replacing either file.
const files = {};
for (const [file, target] of Object.entries(paths)) {
  const data = await readFile(check ? join(root, target) : join(from, file));
  if (sha256(data) !== pin.sha256?.[file]) throw new Error(file + " checksum mismatch");
  if (!data.toString().startsWith("/*! Generated from " + pin.source + " " + pin.name + "@" + pin.version + ".")) {
    throw new Error(file + " package metadata mismatch");
  }
  files[file] = data;
}
const runtime = files["cove-sdk.js"].toString();
if (!runtime.includes("__COVE_HOST_VERSION__") ||
    runtime.match(/sdkVersion: "([^"]+)"/)?.[1] !== pin.sdkVersion ||
    !files["cove-sdk.d.ts"].includes("declare const cove: CoveSDK;")) {
  throw new Error("Incompatible Cove host artifacts");
}
if (!check) {
  for (const [file, target] of Object.entries(paths)) await writeFile(join(root, target), files[file]);
  await writeFile(lock, manifest);
}
console.log("Verified " + pin.name + "@" + pin.version + " (host SDK " + pin.sdkVersion + ")");
