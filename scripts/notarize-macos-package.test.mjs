import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, copyFile, writeFile, readFile, access, rm } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const native = process.platform === "darwin" && process.arch === "arm64";

async function rejectedPackage(prepare, environment = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), "cove-notary-preflight-"));
  try {
    const app = path.join(directory, "Cove.app");
    const info = path.join(app, "Contents/Info.plist");
    const output = path.join(directory, "output");
    await mkdir(path.join(app, "Contents/MacOS"), { recursive: true });
    await mkdir(path.join(app, "Contents/Resources"), { recursive: true });
    await copyFile(path.join(root, "apps/macos/Resources/Info.plist"), info);
    await prepare({ app, info });
    const result = spawnSync("sh", [path.join(root, "scripts/notarize-macos-package.sh"), app, output], {
      encoding: "utf8",
      env: {
        ...process.env,
        COVE_SIGNING_IDENTITY: "Nonexistent fixture identity",
        COVE_NOTARY_PROFILE: "nonexistent-fixture-profile",
        ...environment,
      },
    });
    assert.ifError(result.error);
    assert.notEqual(result.status, 0);
    await assert.rejects(access(output), { code: "ENOENT" });
    return result.stderr;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test("a distributable package cannot select ad-hoc signing", { skip: !native }, async () => {
  const error = await rejectedPackage(async () => {}, { COVE_SIGNING_IDENTITY: "-" });
  assert.match(error, /must select a Developer ID Application certificate/);
});

test("a package from another release is rejected before signing", { skip: !native }, async () => {
  const error = await rejectedPackage(async ({ info }) => {
    const result = spawnSync("plutil", ["-replace", "CoveReleaseVersion", "-string", "0.0.0-fixture", info]);
    assert.equal(result.status, 0);
  });
  assert.match(error, /CoveReleaseVersion does not match/);
});

test("a plaintext Secret Store fixture cannot enter the release flow", { skip: !native }, async () => {
  const error = await rejectedPackage(async ({ info }) => {
    const result = spawnSync("plutil", ["-insert", "CoveInsecureFileSecretStore", "-bool", "true", info]);
    assert.equal(result.status, 0);
  });
  assert.match(error, /test app with file-based Provider secrets cannot be published/);
});

test("an app containing local data is rejected before signing or submission", { skip: !native }, async () => {
  const error = await rejectedPackage(async ({ app }) => {
    await copyFile("/usr/bin/true", path.join(app, "Contents/MacOS/Cove"));
    await copyFile("/usr/bin/true", path.join(app, "Contents/Resources/cove-local-service"));
    await writeFile(path.join(app, "Contents/Resources/THIRD_PARTY_LICENSES.txt"), "Fixture notices\n");
    await writeFile(path.join(app, "Contents/Resources/fixture.sqlite"), "fixture");
  });
  assert.match(error, /contains local state or credential files/);
});

test("the packaged Mini App CLI cannot exceed the advertised minimum OS", { skip: !native }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "cove-deployment-guard-"));
  try {
    await writeFile(path.join(directory, "otool"), '#!/bin/sh\ncase "$2" in */MacOS/coveapp) version=99.0;; *) version=13.0;; esac\nprintf "cmd LC_BUILD_VERSION\\nminos %s\\n" "$version"\n', { mode: 0o700 });
    const error = await rejectedPackage(async ({ app }) => {
      await copyFile("/usr/bin/true", path.join(app, "Contents/MacOS/Cove"));
      await copyFile("/usr/bin/true", path.join(app, "Contents/Resources/cove-local-service"));
      await copyFile("/usr/bin/true", path.join(app, "Contents/MacOS/coveapp"));
    }, { PATH: directory + path.delimiter + process.env.PATH });
    assert.match(error, /coveapp requires macOS 99\.0 instead of the advertised/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("local notarization signs workers, CLI tools and the Quick Look extension before the app", { skip: !native }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "cove-notary-workers-"));
  try {
    const app = path.join(directory, "Cove.app");
    const resources = path.join(app, "Contents/Resources");
    const preview = "Contents/PlugIns/CoveQuickLook.appex";
    const bin = path.join(directory, "bin");
    const log = path.join(directory, "signing.log");
    await mkdir(path.join(app, "Contents/MacOS"), { recursive: true });
    await mkdir(path.join(app, "Contents/Helpers"), { recursive: true });
    await mkdir(path.join(resources, "speech/kitten"), { recursive: true });
    await mkdir(path.join(resources, "diffusion"), { recursive: true });
    await mkdir(path.join(resources, "inference"), { recursive: true });
    await mkdir(path.join(app, preview, "Contents/MacOS"), { recursive: true });
    await mkdir(bin);
    await copyFile(path.join(root, "apps/macos/Resources/Info.plist"), path.join(app, "Contents/Info.plist"));
    await copyFile("/usr/bin/true", path.join(app, "Contents/MacOS/Cove"));
    await copyFile("/usr/bin/true", path.join(app, "Contents/MacOS/coveapp"));
    await copyFile("/usr/bin/true", path.join(app, "Contents/Helpers/cove"));
    await copyFile("/usr/bin/true", path.join(app, preview, "Contents/MacOS/CoveQuickLook"));
    await copyFile(path.join(root, "apps/macos/QuickLook/Info.plist"), path.join(app, preview, "Contents/Info.plist"));
    await copyFile("/usr/bin/true", path.join(resources, "cove-local-service"));
    await writeFile(path.join(resources, "THIRD_PARTY_LICENSES.txt"), "Fixture notices\n");
    await copyFile("/usr/bin/true", path.join(resources, "cove-reader"));
    await copyFile("/usr/bin/true", path.join(resources, "cove-word-timing"));
    const workers = ["diffusion/cove-image-worker", "diffusion/libstable-diffusion.dylib", "inference/llama-server", "inference/libggml.dylib", "speech/cove-speech-worker", "speech/cove-processing-worker", "speech/cove-pixel-worker", "speech/pocket-tts", "speech/libonnxruntime.dylib", "speech/kitten/cove-speech-worker", "speech/kitten/libespeak-ng.dylib"];
    for (const file of [...workers, "diffusion/ggml.txt", "inference/LICENSE", "speech/SPEECH_NOTICES.md"]) {
      await writeFile(path.join(resources, file), "Fixture native file\n");
    }
    await writeFile(path.join(bin, "otool"), '#!/bin/sh\nprintf "cmd LC_BUILD_VERSION\\nminos 13.0\\n"\n', { mode: 0o700 });
    // Stop at the app signature, before any notarization or disk-image work.
    await writeFile(path.join(bin, "codesign"), '#!/bin/sh\nprintf "%s\\n" "$@" "" >> "$COVE_FIXTURE_SIGN_LOG"\nfor argument do\n case "$argument" in\n  */Cove.app) exit 1;;\n  */Contents/Resources/diffusion/*|*/Contents/Resources/inference/*|*/Contents/Resources/speech/*) printf "Signed fixture\\n" >> "$argument";;\n esac\ndone\nexit 0\n', { mode: 0o700 });
    const result = spawnSync("sh", [path.join(root, "scripts/notarize-macos-package.sh"), app, path.join(directory, "output")], {
      encoding: "utf8",
      env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH, COVE_SIGNING_IDENTITY: "Fixture Developer ID", COVE_NOTARY_PROFILE: "unused-fixture-profile", COVE_FIXTURE_SIGN_LOG: log },
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1, result.stderr);
    const logEntries = (await readFile(log, "utf8")).trimEnd().split("\n\n");
    const calls = logEntries.map(entry => entry.split("\n").map(arg => path.isAbsolute(arg) ? path.normalize(arg) : arg));
    const stagedApp = calls.at(-1).at(-1);
    assert.equal(path.basename(stagedApp), "Cove.app");
    assert.notEqual(stagedApp, app);
    const options = ["--force", "--options", "runtime", "--timestamp"];
    const identity = ["--sign", "Fixture Developer ID"];
    assert.deepEqual(calls.slice(-5), [
      [...options, "--identifier", "io.github.tokenfunplus.cove.local-service", ...identity, path.join(stagedApp, "Contents/Resources/cove-local-service")],
      [...options, ...identity, path.join(stagedApp, "Contents/MacOS/coveapp")],
      [...options, ...identity, path.join(stagedApp, "Contents/Helpers/cove")],
      [...options, "--entitlements", path.join(root, "apps/macos/QuickLook/Preview.entitlements"), ...identity, path.join(stagedApp, preview)],
      [...options, "--entitlements", path.join(root, "apps/macos/Resources/Cove.entitlements"), ...identity, stagedApp],
    ]);
    const workerOptions = [...options, ...identity];
    const signedWorkers = calls.slice(0, -5).flatMap(call => {
      assert.deepEqual(call.slice(0, workerOptions.length), workerOptions);
      return call.slice(workerOptions.length);
    });
    const expectedWorkers = [...workers, "cove-reader", "cove-word-timing"].map(worker => path.join(stagedApp, "Contents/Resources", worker));
    assert.deepEqual(signedWorkers.toSorted(), expectedWorkers.toSorted());
    assert.equal(await readFile(path.join(resources, workers[0]), "utf8"), "Fixture native file\n");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("distribution checks both Apple responses before accepting either ticket", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "cove-notary-flow-"));
  try {
    // Shell functions intercept every external Apple operation. No submission leaves the fixture.
    const script = `
      set -eu
      . "$1/scripts/macos-distribution.sh"
      fail() { echo "$1" >&2; exit 1; }
      ditto() { :; }
      codesign() { echo "signature $1"; }
      spctl() { echo "gatekeeper $3"; }
      plutil() { cat "$6"; }
      xcrun() {
        if [ "$1" = notarytool ]; then
          case "$3" in
            *.zip) echo "$APP_STATUS" ;;
            *.dmg) echo "$DMG_STATUS" ;;
            *) exit 2 ;;
          esac
        else
          echo "$1 $2"
        fi
      }
      notarize_distribution_app "$2/Cove.app" "$2" fixture
      notarize_distribution_image "$2/Cove.dmg" "$2" fixture fixture
    `;
    function run(app, image) {
      return spawnSync("sh", ["-c", script, "distribution-test", root, dir], {
        encoding: "utf8", env: { ...process.env, APP_STATUS: app, DMG_STATUS: image },
      });
    }
    const app = run("Invalid", "Accepted");
    assert.equal(app.status, 1);
    assert.match(app.stderr, /app-notarization\.json/);
    assert.equal(app.stdout, "");
    const image = run("Accepted", "Rejected");
    assert.equal(image.status, 1);
    assert.match(image.stderr, /dmg-notarization\.json/);
    assert.equal(image.stdout.trim().split("\n").at(-1), "signature --force");
    const ok = run("Accepted", "Accepted");
    assert.equal(ok.status, 0, ok.stderr);
    assert.deepEqual(ok.stdout.trim().split("\n"), [
      "stapler staple", "stapler validate", "gatekeeper execute", "signature --force",
      "stapler staple", "stapler validate", "signature --verify", "gatekeeper open",
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
