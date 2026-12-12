import Darwin
import Foundation

public enum TerminalDraftHandoff {
    private static let byteLimit = 60_000
    private static let lifetime = 5 * 60
    private static let fileExtension = "covedraft"

    public static func readInput(_ input: FileHandle) throws -> String {
        var data = Data()
        while let chunk = try input.read(upToCount: byteLimit + 1 - data.count), !chunk.isEmpty {
            data.append(chunk)
            guard data.count <= byteLimit else { throw HandoffError.invalidText }
        }
        return try decode(data)
    }

    public static func stage(_ text: String) throws -> URL {
        let data = Data(text.utf8)
        _ = try decode(data)
        let root = try directoryURL()
        let directory = try openDirectory(root, create: true)
        defer { close(directory) }
        try prune(directory, root: root)
        let name = UUID().uuidString.lowercased() + "." + fileExtension
        let file = openat(directory, name, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC, S_IRUSR | S_IWUSR)
        guard file >= 0 else { throw HandoffError.unavailable }
        let handle = FileHandle(fileDescriptor: file, closeOnDealloc: true)
        do {
            try handle.write(contentsOf: data)
            try handle.close()
        } catch {
            _ = unlinkat(directory, name, 0)
            throw HandoffError.unavailable
        }
        return root.appendingPathComponent(name)
    }

    public static func consume(_ url: URL, accepting accept: (String) throws -> Void) throws {
        let name = url.lastPathComponent
        let root = try directoryURL()
        guard url.isFileURL, isDraftName(name),
              url.deletingLastPathComponent().resolvingSymlinksInPath().path == root.path else {
            throw HandoffError.unavailable
        }
        let directory = try openDirectory(root, create: false)
        defer { close(directory) }
        let file = openat(directory, name, O_RDONLY | O_NOFOLLOW | O_CLOEXEC | O_NONBLOCK)
        guard file >= 0 else { throw HandoffError.unavailable }
        let handle = FileHandle(fileDescriptor: file, closeOnDealloc: true)
        defer { try? handle.close() }
        var status = stat()
        guard flock(file, LOCK_EX | LOCK_NB) == 0, fstat(file, &status) == 0,
              privateDraft(status), status.st_size <= byteLimit, !expired(status) else {
            throw HandoffError.unavailable
        }
        try accept(readInput(handle))
        if unlinkat(directory, name, 0) != 0 && errno != ENOENT {
            throw HandoffError.unavailable
        }
    }

    private static func directoryURL() throws -> URL {
        // Finder and a shell with a custom TMPDIR still share the same system
        // per-user temporary directory.
        let count = confstr(_CS_DARWIN_USER_TEMP_DIR, nil, 0)
        guard count > 0 else { throw HandoffError.unavailable }
        var path = [CChar](repeating: 0, count: count)
        guard confstr(_CS_DARWIN_USER_TEMP_DIR, &path, path.count) == count else {
            throw HandoffError.unavailable
        }
        return URL(fileURLWithPath: String(cString: path), isDirectory: true).resolvingSymlinksInPath()
            .appendingPathComponent("cove-terminal-drafts", isDirectory: true)
    }

    private static func openDirectory(_ root: URL, create: Bool) throws -> Int32 {
        let path = root.path
        if create, mkdir(path, S_IRWXU) != 0, errno != EEXIST { throw HandoffError.unavailable }
        let directory = open(path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)
        guard directory >= 0 else { throw HandoffError.unavailable }
        var status = stat()
        guard fstat(directory, &status) == 0, ownerOnly(status) else {
            close(directory)
            throw HandoffError.unavailable
        }
        return directory
    }

    private static func prune(_ directory: Int32, root: URL) throws {
        var pending = 0
        for name in try FileManager.default.contentsOfDirectory(atPath: root.path) where isDraftName(name) {
            var status = stat()
            guard fstatat(directory, name, &status, AT_SYMLINK_NOFOLLOW) == 0, privateDraft(status) else { continue }
            if expired(status) { _ = unlinkat(directory, name, 0) }
            else { pending += 1 }
        }
        guard pending < 32 else { throw HandoffError.unavailable }
    }

    private static func isDraftName(_ name: String) -> Bool {
        name.hasSuffix("." + fileExtension) &&
            UUID(uuidString: String(name.dropLast(fileExtension.count + 1))) != nil
    }

    private static func ownerOnly(_ status: stat) -> Bool {
        status.st_uid == geteuid() && status.st_mode & (S_IRWXG | S_IRWXO) == 0
    }

    private static func privateDraft(_ status: stat) -> Bool {
        ownerOnly(status) && status.st_mode & S_IFMT == S_IFREG && status.st_nlink == 1
    }

    private static func expired(_ status: stat) -> Bool {
        time(nil) - status.st_mtimespec.tv_sec >= lifetime
    }

    private static func decode(_ data: Data) throws -> String {
        guard !data.isEmpty, data.count <= byteLimit,
              let text = String(data: data, encoding: .utf8),
              !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw HandoffError.invalidText }
        return text
    }

    private enum HandoffError: LocalizedError {
        case invalidText, unavailable

        var errorDescription: String? {
            switch self {
            case .invalidText: return "Provide up to 60,000 bytes of UTF-8 text."
            case .unavailable: return "The terminal draft is unavailable. Open Cove and run the command again."
            }
        }
    }
}
