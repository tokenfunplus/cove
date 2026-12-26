import Darwin
import Foundation

/// Holds a single download until WebKit finishes writing to a private staging directory.
/// The window handles the sheet and transport. Only this object commits the file and replies.
@MainActor
package final class MiniAppFileSave {
    private let deadline: ContinuousClock.Instant?
    private var reply: ((Bool, String?) -> Void)?
    private var staging: (directory: URL, file: URL, destination: URL, original: FileVersion?)?

    // Bind replacement consent to the regular file present when the sheet closed.
    private struct FileVersion: Equatable {
        let device: dev_t
        let inode: ino_t
        let size: off_t
        let modified: time_t
        let nanoseconds: Int

        init?(_ url: URL) throws {
            var info = stat()
            guard lstat(url.path, &info) == 0 else {
                if errno == ENOENT { return nil }
                throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO)
            }
            guard info.st_mode & S_IFMT == S_IFREG else { throw CocoaError(.fileWriteFileExists) }
            device = info.st_dev
            inode = info.st_ino
            size = info.st_size
            modified = info.st_mtimespec.tv_sec
            nanoseconds = info.st_mtimespec.tv_nsec
        }
    }

    package init(deadline: ContinuousClock.Instant? = nil,
                 reply: @escaping (Bool, String?) -> Void = { _, _ in }) {
        self.deadline = deadline
        self.reply = reply
    }

    package func prepare(at destination: URL) throws -> URL? {
        guard reply != nil, staging == nil else { return nil }
        let original = try FileVersion(destination)
        let directory = try FileManager.default.url(for: .itemReplacementDirectory, in: .userDomainMask,
                                                    appropriateFor: destination.deletingLastPathComponent(), create: true)
        let file = directory.appendingPathComponent("download")
        staging = (directory, file, destination, original)
        return file
    }

    package func cancel(error: String? = nil) {
        resolve(saved: false, error: error)
    }

    package func commit(now: () -> ContinuousClock.Instant = { .now }) throws {
        guard let staging else { return }
        do {
            if let original = staging.original, try FileVersion(staging.destination) != original {
                throw CocoaError(.fileWriteFileExists)
            }
            // Check after filesystem queries, immediately before the move.
            if let deadline, now() >= deadline {
                cancel()
                return
            }
            if staging.original != nil {
                _ = try FileManager.default.replaceItemAt(staging.destination, withItemAt: staging.file)
            } else if renamex_np(staging.file.path, staging.destination.path, UInt32(RENAME_EXCL)) != 0 {
                // A new file may have appeared during the download. Never replace it.
                throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO)
            }
            resolve(saved: true, error: nil)
        } catch {
            cancel(error: "The file could not be saved.")
            throw error
        }
    }

    private func resolve(saved: Bool, error: String?) {
        guard let reply else { return }
        self.reply = nil
        if let staging {
            self.staging = nil
            try? FileManager.default.removeItem(at: staging.directory)
        }
        reply(saved, error)
    }
}
