import AppKit
import CoveLauncher
import Darwin

func run() async throws {
    let args = CommandLine.arguments
    if Array(args.dropFirst()) == ["--help"] || Array(args.dropFirst()) == ["draft", "--help"] {
        print("Usage: cove draft < file.txt")
        return
    }
    guard Array(args.dropFirst()) == ["draft"], isatty(STDIN_FILENO) == 0 else {
        throw CommandError.usage
    }
    let executable = URL(fileURLWithPath: args[0]).resolvingSymlinksInPath()
    let app = executable.deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    guard app.pathExtension == "app", Bundle(url: app)?.bundleIdentifier == "io.github.tokenfunplus.cove" else {
        throw CommandError.bundle
    }
    let text = try TerminalDraftHandoff.readInput(.standardInput)
    let file = try TerminalDraftHandoff.stage(text)
    let configuration = NSWorkspace.OpenConfiguration()
    configuration.activates = false
    do {
        _ = try await NSWorkspace.shared.open([file], withApplicationAt: app, configuration: configuration)
    } catch {
        throw CommandError.pending(file)
    }
    let deadline = ContinuousClock.now + .seconds(5)
    while FileManager.default.fileExists(atPath: file.path) {
        guard ContinuousClock.now < deadline else { throw CommandError.pending(file) }
        try await Task.sleep(for: .milliseconds(100))
    }
}

enum CommandError: LocalizedError {
    case usage, bundle
    case pending(URL)

    var errorDescription: String? {
        switch self {
        case .usage: return "Usage: cove draft < file.txt"
        case .bundle: return "Run cove from the installed Cove app bundle."
        case let .pending(file):
            let path = file.path.replacingOccurrences(of: "'", with: "'\\''")
            return "Cove has not accepted the draft. Open Cove and make room in Quick Panel, then retry within five minutes:\nopen '\(path)'"
        }
    }
}

do { try await run() }
catch {
    FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8))
    exit(1)
}
