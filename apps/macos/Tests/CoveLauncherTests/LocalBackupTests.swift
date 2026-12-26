import XCTest
@testable import CoveLauncher

final class LocalBackupTests: XCTestCase {
    func testBackupCommandsUseLocalIdentifiersAndRequireKnownMetadata() throws {
        let id = UUID()
        let idString = id.uuidString.lowercased()
        XCTAssertEqual(BackupCommand.create.arguments, ["--backup"])
        XCTAssertEqual(BackupCommand.list.arguments, ["--list-backups"])
        XCTAssertEqual(BackupCommand.restore(id).arguments, ["--restore-backup", idString])
        for date in ["2026-12-25T06:02:05Z", "2026-12-25T06:02:05.7345123Z"] {
            let result = Data(#"[{"id":"\#(idString)","created":"\#(date)","reason":"manual","bytes":128}]"#.utf8)
            let items = try BackupCommand.create.decode(result)
            XCTAssertEqual(items.count, 1)
            XCTAssertEqual(items.first?.id, id)
            XCTAssertEqual(items.first?.reason, .manual)
            XCTAssertThrowsError(try BackupCommand.restore(id).decode(result))
        }
        let bad = Data(#"[{"id":"../other","created":"2026-12-01T00:00:00Z","reason":"manual","bytes":1}]"#.utf8)
        XCTAssertThrowsError(try BackupCommand.list.decode(bad))
        XCTAssertThrowsError(try BackupCommand.create.decode(Data("[]".utf8)))
    }

    func testUpgradeExtendsReadinessOnlyAfterExplicitProgress() throws {
        let progress = Data((#"{"status":"preparing_backup"}"# + "\n").utf8)
        let ready = Data((#"{"url":"http://127.0.0.1:47123","launch_token":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}"# + "\n").utf8)
        let collector = ReadinessCollector()
        collector.append(progress)
        let clock = StartupClock(onSecondWait: { collector.append(ready) })
        var progressCount = 0
        XCTAssertNotNil(collector.waitForReadiness(using: clock) { progressCount += 1 })
        XCTAssertEqual(progressCount, 1)
        XCTAssertEqual(clock.waits, [5, 600])
        let together = ReadinessCollector()
        together.append(progress + ready)
        XCTAssertNotNil(together.waitForReadiness(using: StartupClock()))
        let stopped = ReadinessCollector()
        stopped.append(progress)
        stopped.finish()
        XCTAssertNil(stopped.waitForReadiness(using: StartupClock()))
        let ordinary = StartupClock()
        XCTAssertNil(ReadinessCollector().waitForReadiness(using: ordinary))
        XCTAssertEqual(ordinary.waits, [5])
    }
}

private final class StartupClock: ServiceClock {
    var waits: [TimeInterval] = []
    let onSecondWait: () -> Void

    init(onSecondWait: @escaping () -> Void = {}) { self.onSecondWait = onSecondWait }

    func wait(on semaphore: DispatchSemaphore, timeout: TimeInterval) -> DispatchTimeoutResult {
        waits.append(timeout)
        if waits.count == 2 { onSecondWait() }
        return semaphore.wait(timeout: .now())
    }
}
