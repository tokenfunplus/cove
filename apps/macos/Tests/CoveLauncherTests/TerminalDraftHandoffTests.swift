import Foundation
import XCTest
@testable import CoveLauncher

final class TerminalDraftHandoffTests: XCTestCase {
    func testDraftIsPrivateAndSingleUse() throws {
        let text = "test failed at example.swift:12\n"
        let handoff = try TerminalDraftHandoff.stage(text)
        defer { try? FileManager.default.removeItem(at: handoff) }
        let attributes = try FileManager.default.attributesOfItem(atPath: handoff.path)
        XCTAssertEqual((attributes[.posixPermissions] as? NSNumber)?.intValue, 0o600)
        try TerminalDraftHandoff.consume(handoff) { draft in
            XCTAssertEqual(draft, text)
            XCTAssertThrowsError(try TerminalDraftHandoff.consume(handoff) { _ in
                XCTFail("A handoff already being delivered must not be accepted twice")
            })
        }
        XCTAssertFalse(FileManager.default.fileExists(atPath: handoff.path))
        XCTAssertThrowsError(try TerminalDraftHandoff.consume(handoff) { _ in })
    }

    func testRejectedDraftCanBeRetried() throws {
        enum AdmissionError: Error { case queueFull }
        let text = "output from a one-time command\n"
        let handoff = try TerminalDraftHandoff.stage(text)
        defer { try? FileManager.default.removeItem(at: handoff) }

        XCTAssertThrowsError(try TerminalDraftHandoff.consume(handoff) { _ in throw AdmissionError.queueFull }) { error in
            XCTAssertEqual(error as? AdmissionError, .queueFull)
        }
        XCTAssertTrue(FileManager.default.fileExists(atPath: handoff.path))
        try TerminalDraftHandoff.consume(handoff) { XCTAssertEqual($0, text) }
        XCTAssertFalse(FileManager.default.fileExists(atPath: handoff.path))
    }

    func testRejectsWhitespaceOversizeAndForeignFile() throws {
        XCTAssertThrowsError(try TerminalDraftHandoff.stage(" \n"))
        XCTAssertThrowsError(try TerminalDraftHandoff.stage(String(repeating: "a", count: 60_001)))
        let foreign = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".covedraft")
        try Data("outside the handoff".utf8).write(to: foreign)
        defer { try? FileManager.default.removeItem(at: foreign) }
        XCTAssertThrowsError(try TerminalDraftHandoff.consume(foreign) { _ in })
        XCTAssertTrue(FileManager.default.fileExists(atPath: foreign.path))
    }
}
