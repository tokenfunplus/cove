import Foundation
import XCTest
@testable import CoveLauncher

final class MiniAppFileSaveTests: XCTestCase {
    private func temporaryDestination() throws -> URL {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        addTeardownBlock { try FileManager.default.removeItem(at: directory) }
        return directory.appendingPathComponent("report.txt")
    }

    @MainActor
    func testCommitBeforeDeadlineRepliesOnceAfterWriting() async throws {
        let destination = try temporaryDestination()
        let bytes = Data("saved".utf8)
        let deadline = ContinuousClock.now + .seconds(600)
        var replies: [Bool] = []
        let save = MiniAppFileSave(deadline: deadline) { saved, error in
            XCTAssertNil(error)
            XCTAssertEqual(try? Data(contentsOf: destination), bytes)
            replies.append(saved)
        }
        let staged = try XCTUnwrap(save.prepare(at: destination))
        try bytes.write(to: staged)
        XCTAssertTrue(replies.isEmpty)
        XCTAssertFalse(FileManager.default.fileExists(atPath: destination.path))
        try save.commit(now: { deadline - .milliseconds(1) })
        save.cancel()
        try save.commit()
        XCTAssertEqual(replies, [true])
        XCTAssertFalse(FileManager.default.fileExists(atPath: staged.deletingLastPathComponent().path))
    }

    @MainActor
    func testCancelledSheetCannotStartOrFinishALateDownload() async throws {
        let destination = try temporaryDestination()
        var replies: [Bool] = []
        let save = MiniAppFileSave { saved, error in
            XCTAssertNil(error)
            replies.append(saved)
        }
        save.cancel()
        XCTAssertNil(try save.prepare(at: destination))
        try save.commit()
        XCTAssertEqual(replies, [false])
        XCTAssertFalse(FileManager.default.fileExists(atPath: destination.path))
    }

    @MainActor
    func testExpiryAndCancellationKeepOriginalAndIgnoreLateCallbacksAfterRetry() async throws {
        for expired in [true, false] {
            let destination = try temporaryDestination()
            let original = Data("original".utf8)
            try original.write(to: destination)
            let deadline = ContinuousClock.now + .seconds(600)
            var replies: [Bool] = []
            let save = MiniAppFileSave(deadline: deadline) { saved, error in
                XCTAssertNil(error)
                replies.append(saved)
            }
            let staged = try XCTUnwrap(save.prepare(at: destination))
            try Data("abandoned".utf8).write(to: staged)
            if expired {
                try save.commit(now: { deadline })
            } else {
                save.cancel()
            }
            XCTAssertEqual(replies, [false])
            XCTAssertFalse(FileManager.default.fileExists(atPath: staged.deletingLastPathComponent().path))
            XCTAssertEqual(try Data(contentsOf: destination), original)

            let retry = MiniAppFileSave { saved, _ in replies.append(saved) }
            let replacement = Data("retry".utf8)
            try replacement.write(to: XCTUnwrap(retry.prepare(at: destination)))
            try retry.commit()
            try save.commit()
            save.cancel(error: "Late download failure")
            XCTAssertEqual(replies, [false, true])
            XCTAssertEqual(try Data(contentsOf: destination), replacement)
        }
    }

    @MainActor
    func testDestinationChangesDuringDownloadRequireAnotherConfirmation() async throws {
        for change in ["created", "replaced", "edited", "removed"] {
            let destination = try temporaryDestination()
            let original = Data("original".utf8)
            let newer = Data("other work".utf8)
            if change != "created" { try original.write(to: destination) }
            var replies: [Bool] = []
            let save = MiniAppFileSave { saved, error in
                XCTAssertNotNil(error)
                replies.append(saved)
            }
            let staged = try XCTUnwrap(save.prepare(at: destination))
            try Data("download".utf8).write(to: staged)
            switch change {
            case "removed": try FileManager.default.removeItem(at: destination)
            case "replaced": try newer.write(to: destination, options: .atomic)
            default: try newer.write(to: destination)
            }
            XCTAssertThrowsError(try save.commit(), change)
            try save.commit()
            XCTAssertEqual(replies, [false], change)
            XCTAssertFalse(FileManager.default.fileExists(atPath: staged.deletingLastPathComponent().path))
            if change == "removed" {
                XCTAssertFalse(FileManager.default.fileExists(atPath: destination.path))
            } else {
                XCTAssertEqual(try Data(contentsOf: destination), newer, change)
            }
        }
    }

    @MainActor
    func testDirectoriesAndSymlinksAreNotReplacementTargets() async throws {
        let destination = try temporaryDestination()
        let directory = destination.deletingLastPathComponent()
        try FileManager.default.createSymbolicLink(at: destination, withDestinationURL: directory)
        XCTAssertThrowsError(try MiniAppFileSave().prepare(at: directory))
        XCTAssertThrowsError(try MiniAppFileSave().prepare(at: destination))
    }

    @MainActor
    func testFailedMoveCleansUpAndNeverReportsSuccess() async throws {
        let destination = try temporaryDestination()
        var failures = 0
        let save = MiniAppFileSave { saved, error in
            XCTAssertFalse(saved)
            XCTAssertNotNil(error)
            failures += 1
        }
        let staged = try XCTUnwrap(save.prepare(at: destination))
        // Simulate a missing download by leaving the staging directory empty.
        XCTAssertThrowsError(try save.commit())
        save.cancel()
        XCTAssertEqual(failures, 1)
        XCTAssertFalse(FileManager.default.fileExists(atPath: destination.path))
        XCTAssertFalse(FileManager.default.fileExists(atPath: staged.deletingLastPathComponent().path))
    }
}
