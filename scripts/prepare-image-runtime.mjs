import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { downloadVerifiedRuntime } from "./download-verified-runtime.mjs";

if (process.platform !== "darwin" || process.arch !== "arm64") {
  console.log("Skipping the optional Apple Silicon image runtime on this build host.");
  process.exit(0);
}
const root = fileURLToPath(new URL("../", import.meta.url));
const dir = path.join(root, ".artifacts/diffusion");
const tag = "master-694-276025e";
const repo = "leejet/stable-diffusion.cpp";
await mkdir(dir, { recursive: true });
async function verified(name, url, digest) {
  const target = path.join(dir, name);
  const bytes = await readFile(target).catch(error => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!bytes || createHash("sha256").update(bytes).digest("hex") !== digest) {
    await downloadVerifiedRuntime(target, url, digest);
  }
  return target;
}
function run(command, args) {
  const result = spawnSync(command, args, { cwd: dir, stdio: "inherit" });
  if (result.status !== 0) throw new Error(`${command} failed to prepare the image runtime.`);
}
const archive = await verified("runtime.zip", `https://github.com/${repo}/releases/download/${tag}/sd-master-276025e-bin-Darwin-macOS-15.7.7-arm64.zip`, "a0a592cbebfe49a8c6fc2bf6e3e421a97b38792abf85b11440de8cdb0c1acfbe");
await verified("stable-diffusion.h", `https://raw.githubusercontent.com/${repo}/${tag}/include/stable-diffusion.h`, "18bcc17dbc125c9cf60b1536bb896cbbec01cd5593ba9dc627f522a0111714e4");
run("unzip", ["-qo", archive, "libstable-diffusion.dylib", "stable-diffusion.cpp.txt", "ggml.txt"]);
run("xcrun", ["clang", "-O2", "-arch", "arm64", "-mmacosx-version-min=15.0", "-I.", path.join(root, "scripts/native/image-worker.c"), "-L.", "-lstable-diffusion", "-Wl,-rpath,@executable_path", "-framework", "CoreGraphics", "-framework", "CoreFoundation", "-framework", "ImageIO", "-o", "cove-image-worker"]);
