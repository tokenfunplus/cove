import Foundation

/// Holds a single download until WebKit finishes writing to a private staging directory.
/// The window handles the sheet and transport. Only this object commits the file and replies.
@MainActor
package final class MiniAppFileSave {
    private let deadline: ContinuousClock.Instant?
    private var reply: ((Bool, String?) -> Void)?
    private var staging: (directory: URL, file: URL, destination: URL)?

    package init(deadline: ContinuousClock.Instant? = nil,
                 reply: @escaping (Bool, String?) -> Void = { _, _ in }) {
        self.deadline = deadline
        self.reply = reply
    }

    package func prepare(at destination: URL) throws -> URL? {
        guard reply != nil, staging == nil else { return nil }
        let directory = try FileManager.default.url(for: .itemReplacementDirectory, in: .userDomainMask,
                                                    appropriateFor: destination.deletingLastPathComponent(), create: true)
        let file = directory.appendingPathComponent("download")
        staging = (directory, file, destination)
        return file
    }

    package func cancel(error: String? = nil) {
        resolve(saved: false, error: error)
    }

    package func commit(now: () -> ContinuousClock.Instant = { .now }) throws {
        guard let staging else { return }
        let manager = FileManager.default
        let replacing = manager.fileExists(atPath: staging.destination.path)
        // Check on the main actor immediately before the move. A delayed timer or
        // a late WebKit callback cannot extend the write deadline.
        if let deadline, now() >= deadline {
            cancel()
            return
        }
        do {
            if replacing {
                _ = try manager.replaceItemAt(staging.destination, withItemAt: staging.file)
            } else {
                try manager.moveItem(at: staging.file, to: staging.destination)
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
