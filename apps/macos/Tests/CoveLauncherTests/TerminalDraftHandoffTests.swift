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
        XCTAssertEqual(try TerminalDraftHandoff.consume(handoff), text)
        XCTAssertFalse(FileManager.default.fileExists(atPath: handoff.path))
        XCTAssertThrowsError(try TerminalDraftHandoff.consume(handoff))
    }

    func testRejectsWhitespaceOversizeAndForeignFile() throws {
        XCTAssertThrowsError(try TerminalDraftHandoff.stage(" \n"))
        XCTAssertThrowsError(try TerminalDraftHandoff.stage(String(repeating: "a", count: 60_001)))
        let foreign = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".covedraft")
        try Data("outside the handoff".utf8).write(to: foreign)
        defer { try? FileManager.default.removeItem(at: foreign) }
        XCTAssertThrowsError(try TerminalDraftHandoff.consume(foreign))
        XCTAssertTrue(FileManager.default.fileExists(atPath: foreign.path))
    }
}
