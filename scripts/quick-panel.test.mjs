import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { spawn, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const appSources = path.join(root, "apps/macos/Sources/CoveLauncherApp");
const controllerSources = ["QuickPanelController.swift", "DesktopImport.swift", "ScreenAnalysis.swift"].map(file => path.join(appSources, file));
const skipNative = process.platform !== "darwin" || process.arch !== "arm64" || process.env.COVE_TEST_QUICK_PANEL !== "1";

async function launcherLinkArguments(directory) {
  const source = path.join(root, "apps/macos/Sources/CoveLauncher");
  const files = (await readdir(source)).filter(file => file.endsWith(".swift")).map(file => path.join(source, file));
  const result = spawnSync("swiftc", ["-target", "arm64-apple-macosx13.0", "-emit-library", "-static", "-emit-module",
    "-module-name", "CoveLauncher", "-package-name", "macos", "-emit-module-path", path.join(directory, "CoveLauncher.swiftmodule"),
    "-o", path.join(directory, "libCoveLauncher.a"), ...files], { encoding: "utf8", timeout: 60_000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return ["-I", directory, "-L", directory, "-lCoveLauncher"];
}

test("Quick Panel presents above other apps and recovers an offscreen window", {
  skip: skipNative,
}, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "cove-panel-test-"));
  function run(command, args) {
    const result = spawnSync(command, args, { encoding: "utf8", timeout: 60_000,
      env: { ...process.env, COVE_DATA_DIR: path.join(directory, "data") } });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
  }
  try {
    const main = path.join(directory, "main.swift");
    await writeFile(main, `import AppKit
import WebKit

final class FocusTestWindow: NSPanel {
    override var canBecomeKey: Bool { true }
}

MainActor.assumeIsolated {
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    app.finishLaunching()
    var restorations = 0
    var mayCaptureFocus = true
    var coveActive = true
    let controller = QuickPanelController(launchURL: { nil }, openChat: { _ in false },
        openProviderSettings: { false }, reauthorize: { _ in nil }, captureFocusReturn: { () -> (@MainActor () -> Void)? in
            if !mayCaptureFocus { return nil }
            return { restorations += 1 }
        }, isApplicationActive: { coveActive })
    let selection = "Selected \\u{4F60} text\\nSecond line"
    let pending = try! DesktopImport(text: selection)
    precondition(pending.bridgeValue["text"] == selection, "The bridge must preserve the selection verbatim")
    let fixtureFolder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    try! FileManager.default.createDirectory(at: fixtureFolder, withIntermediateDirectories: false)
    defer { try? FileManager.default.removeItem(at: fixtureFolder) }
    let file = fixtureFolder.appendingPathComponent("Fixture.txt")
    let alias = fixtureFolder.appendingPathComponent("Link.txt")
    try! Data(selection.utf8).write(to: file)
    try! FileManager.default.createSymbolicLink(at: alias, withDestinationURL: file)
    let imported = try! DesktopImport(text: "", file: DesktopDraftFile(url: file))
    precondition(imported.bridgeValue["fileName"] == "Fixture.txt", "The bridge must carry only the original filename")
    precondition(imported.bridgeValue["fileData"] == Data(selection.utf8).base64EncodedString(), "The bridge must preserve file bytes")
    precondition((try? DesktopDraftFile(url: alias)) == nil, "Desktop intake must reject symbolic links")
    try! controller.stageImport(pending)
    try! controller.stageImport(pending)
    for _ in 1..<4 {
        try! controller.stageImport(DesktopImport(text: "Another selection"))
    }
    do {
        try controller.stageImport(DesktopImport(text: "One more selection"))
        preconditionFailure("The import queue must stay bounded")
    } catch DesktopIntakeError.queueFull {
    } catch {
        preconditionFailure("Expected an import queue error")
    }
    controller.prepare()
    RunLoop.main.run(until: Date().addingTimeInterval(0.1))
    let panel = app.windows.first { $0.title == "Cove Quick Panel" }!
    precondition(!panel.isVisible, "Preparing the panel must stay in the background")
    let content = panel.contentView
    controller.show()
    RunLoop.main.run(until: Date().addingTimeInterval(0.1))
    precondition(panel.isVisible, "An explicit invocation must show the panel")
    precondition(panel.isKeyWindow, "The invoked panel must accept keyboard input")
    precondition(panel.level == .floating, "The invoked panel must appear above other apps")
    precondition(panel.collectionBehavior.contains(.canJoinAllApplications), "The panel must join full screen and Stage Manager apps")
    mayCaptureFocus = false
    panel.setFrameOrigin(NSPoint(x: 1_000_000, y: -1_000_000))
    controller.show()
    let screen = NSScreen.screens.first { $0.frame.contains(NSEvent.mouseLocation) } ?? NSScreen.main!
    precondition(screen.visibleFrame.intersects(panel.frame), "Reopening must recover a lost display position")
    panel.delegate?.windowDidResignKey?(Notification(name: NSWindow.didResignKeyNotification, object: panel))
    precondition(panel.level == .normal, "An unpinned panel must stop floating when focus leaves")
    panel.delegate?.windowDidBecomeKey?(Notification(name: NSWindow.didBecomeKeyNotification, object: panel))
    precondition(panel.level == .floating, "Refocusing must bring the panel forward again")
    precondition(!controller.windowShouldClose(panel) && !panel.isVisible, "Close must hide the panel")
    precondition(restorations == 1, "Hiding must restore the original app after repeated invocations")
    mayCaptureFocus = true
    controller.show()
    precondition(panel.isVisible && panel.contentView === content, "Reopening must retain the mounted draft surface")
    let other = FocusTestWindow(contentRect: NSRect(x: 0, y: 0, width: 120, height: 80), styleMask: [.titled, .nonactivatingPanel], backing: .buffered, defer: false)
    other.orderFrontRegardless()
    RunLoop.main.run(until: Date().addingTimeInterval(0.1))
    _ = controller.windowShouldClose(panel)
    precondition(restorations == 1 && other.isKeyWindow, "Another Cove window must keep focus: restores=\\(restorations) key=\\(other.isKeyWindow) visible=\\(other.isVisible) keyable=\\(other.canBecomeKey) ordered=\\(app.orderedWindows.count)")
    other.orderOut(nil)
    controller.show()
    RunLoop.main.run(until: Date().addingTimeInterval(0.1))
    coveActive = false
    _ = controller.windowShouldClose(panel)
    precondition(restorations == 1, "Hiding must not steal focus back from a newly active app")
    precondition(!controller.hideForScreenCapture(), "Cancelling a capture must leave an already hidden panel hidden")
    controller.show()
    let restoreAfterCapture = controller.hideForScreenCapture()
    precondition(restoreAfterCapture && !panel.isVisible, "A visible panel must hide before region selection")
    if restoreAfterCapture { controller.show() }
    precondition(panel.isVisible && panel.contentView === content, "Cancelling must restore the mounted draft")
}
`);
    const executable = path.join(directory, "check-panel");
    run("swiftc", ["-target", "arm64-apple-macosx13.0", ...await launcherLinkArguments(directory), ...controllerSources, main, "-o", executable]);
    run(executable, []);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("Quick Panel replays the pending screenshot and recognized text until acknowledged", { skip: skipNative }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "cove-panel-reload-"));
  const deliveries = [];
  let page = 0;
  const server = createServer((request, response) => {
    if (request.url === "/launch") {
      response.writeHead(303, { Location: "/?surface=quick-panel" }).end();
    } else if (request.url === "/?surface=quick-panel") {
      response.writeHead(200, { "Content-Type": "text/html", "Cache-Control": "no-store" });
      response.end(`<!doctype html><script>
        const page = ${++page};
        const bridge = webkit.messageHandlers.coveQuickPanel;
        window.addEventListener('cove-quick-panel-import', async (event) => {
          event.preventDefault();
          const { id, text, imagePNG, textIssue } = event.detail;
          if (text === 'Applied selection' || (imagePNG && page === 2)) {
            bridge.postMessage({ action: 'import-consumed', id });
          }
          await fetch('/delivery', { method: 'POST', body: JSON.stringify({ page, id, text, imagePNG, textIssue }) });
          if (imagePNG && page <= 2) location.reload();
        });
        window.addEventListener('load', () => bridge.postMessage({ action: 'ready' }));
      </script>`);
    } else if (request.method === "POST" && request.url === "/delivery") {
      let body = "";
      request.setEncoding("utf8");
      request.on("data", chunk => { body += chunk; });
      request.on("end", () => {
        deliveries.push(JSON.parse(body));
        response.writeHead(204).end();
      });
    } else {
      response.writeHead(404).end();
    }
  });
  try {
    const main = path.join(directory, "main.swift");
    const executable = path.join(directory, "reload-panel");
    await writeFile(main, `import AppKit
import CoreText
import ImageIO
import UniformTypeIdentifiers

func sampleRegion() throws -> CapturedScreenRegion {
    let width = 600, height = 110
    let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
        space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
    context.setFillColor(gray: 1, alpha: 1)
    context.fill(CGRect(x: 0, y: 0, width: width, height: height))
    let sample = NSAttributedString(string: "Cove sample text", attributes: [
        NSAttributedString.Key(kCTFontAttributeName as String): CTFontCreateWithName("Helvetica" as CFString, 42, nil),
        NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(gray: 0, alpha: 1)])
    context.textPosition = CGPoint(x: 12, y: 35)
    CTLineDraw(CTLineCreateWithAttributedString(sample), context)
    let bytes = NSMutableData()
    let destination = CGImageDestinationCreateWithData(bytes, UTType.png.identifier as CFString, 1, nil)!
    CGImageDestinationAddImage(destination, context.makeImage()!, nil)
    precondition(CGImageDestinationFinalize(destination))
    return try CapturedScreenRegion(pngData: bytes as Data)
}

MainActor.assumeIsolated {
    let app = NSApplication.shared
    app.setActivationPolicy(.accessory)
    app.finishLaunching()
    let controller = QuickPanelController(launchURL: { URL(string: CommandLine.arguments[1]) },
        openChat: { _ in false }, openProviderSettings: { false }, reauthorize: { _ in nil })
    try! controller.stageImport(DesktopImport(text: "Applied selection"))
    let region = try! sampleRegion()
    precondition(region.textIssue == nil, "The synthetic text must be readable by Apple Vision")
    try! controller.stageImport(DesktopImport(text: region.text, imagePNG: region.pngData, textIssue: region.textIssue))
    controller.show()
    RunLoop.main.run(until: Date().addingTimeInterval(7))
    withExtendedLifetime(controller) {}
}
`);
    const build = spawnSync("swiftc", ["-target", "arm64-apple-macosx13.0", ...await launcherLinkArguments(directory),
      ...controllerSources, path.join(appSources, "ScreenRegionCapture.swift"), main, "-o", executable], {
      encoding: "utf8", timeout: 60_000,
    });
    assert.ifError(build.error);
    assert.equal(build.status, 0, build.stderr);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const launch = `http://127.0.0.1:${server.address().port}/launch`;
    const child = spawn(executable, [launch], {
      env: { ...process.env, COVE_DATA_DIR: path.join(directory, "data") },
      stdio: ["ignore", "ignore", "pipe"], timeout: 15_000,
    });
    let stderr = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", chunk => { stderr += chunk; });
    const [status] = await once(child, "close");
    assert.equal(status, 0, stderr);
    assert.equal(page, 3);
    const firstPage = deliveries.filter(item => item.page === 1);
    assert.deepEqual(firstPage.map(item => item.text).sort(), ["Applied selection", "Cove sample text"]);
    const selection = firstPage.find(item => item.text === "Applied selection");
    const captured = firstPage.find(item => item.text === "Cove sample text");
    assert.equal(selection.imagePNG, undefined);
    assert.equal(captured.textIssue, undefined);
    assert.deepEqual(deliveries.filter(item => item.page > 1), [{ ...captured, page: 2 }]);
    const png = Buffer.from(captured.imagePNG, "base64");
    assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.equal(png.readUInt32BE(16), 600);
    assert.equal(png.readUInt32BE(20), 110);
  } finally {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});
