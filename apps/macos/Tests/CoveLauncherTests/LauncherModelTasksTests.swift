import XCTest
@testable import CoveLauncher

final class LauncherModelTasksTests: XCTestCase {
    func testWorkStatusDoesNotRequireConversationDetails() throws {
        let busy = try JSONDecoder().decode(LauncherModelTasks.self, from: Data(#"{"downloads":[],"working":true}"#.utf8))
        XCTAssertEqual(busy.working, true)
        let previous = try JSONDecoder().decode(LauncherModelTasks.self, from: Data(#"{"downloads":[]}"#.utf8))
        XCTAssertNil(previous.working)
    }
}
