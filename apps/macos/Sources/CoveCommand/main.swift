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
        _ = try? TerminalDraftHandoff.consume(file)
        throw CommandError.launch
    }
}

enum CommandError: LocalizedError {
    case usage, bundle, launch

    var errorDescription: String? {
        switch self {
        case .usage: return "Usage: cove draft < file.txt"
        case .bundle: return "Run cove from the installed Cove app bundle."
        case .launch: return "Cove could not open the draft. Open Cove and try again."
        }
    }
}

do { try await run() }
catch {
    FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8))
    exit(1)
}
