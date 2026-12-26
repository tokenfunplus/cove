import Foundation
import XCTest
@testable import CoveLauncher

final class MiniAppFileInputTests: XCTestCase {
    private let service = URL(string: "http://127.0.0.1:19547")!
    private let container = "http://127.0.0.1:19547/browser-app-container/"
    private let assets = "http://127.0.0.1:19547/browser-app-assets/"

    func testOnlyTheMountedEntryCanRequestFiles() throws {
        let name = "release-1/UI/photo%20desk.html"
        let mounted = try XCTUnwrap(URL(string: container + name))
        let file = try XCTUnwrap(URL(string: assets + name))
        XCTAssertTrue(MiniAppFileInput.matches(document: file, container: mounted, service: service))
        for text in [assets + "release-1/other.html", assets + "release-2/UI/photo%20desk.html",
                     assets + name + "?file=1", container + name, "about:blank",
                     "http://127.0.0.1:19548/browser-app-assets/" + name] {
            let url = try XCTUnwrap(URL(string: text))
            XCTAssertFalse(MiniAppFileInput.matches(document: url, container: mounted, service: service))
        }
    }

    func testEntryNamesMatchAcrossHostAndServiceEscaping() throws {
        let mounted = try XCTUnwrap(URL(string: container + "r1/text%2Bnotes/edit(1)%2520.html"))
        let file = try XCTUnwrap(URL(string: assets + "r1/text+notes/edit%281%29%2520.html"))
        XCTAssertTrue(MiniAppFileInput.matches(document: file, container: mounted, service: service))
        for name in ["r1/text+notes/edit(1)%20.html", "r1/text%20notes/edit(1)%2520.html",
                     "r1/text+notes%2Fedit(1)%2520.html", "r1/text+notes/edit(1)%2520.html#part"] {
            let other = try XCTUnwrap(URL(string: assets + name))
            XCTAssertFalse(MiniAppFileInput.matches(document: other, container: mounted, service: service))
        }
    }

    func testBothURLsAreBoundToTheCurrentLocalService() throws {
        for base in ["http://localhost:19547/", "https://127.0.0.1:19547/", "http://127.0.0.1:19546/",
                     "http://other@127.0.0.1:19547/"] {
            let mounted = try XCTUnwrap(URL(string: base + "browser-app-container/r1/index.html"))
            let file = try XCTUnwrap(URL(string: base + "browser-app-assets/r1/index.html"))
            XCTAssertFalse(MiniAppFileInput.matches(document: file, container: mounted, service: service))
        }
        for name in ["r1", "r1/", "r1/../other", "r1/%2Fother", "r1/index.html?x=1", "r1/%2e%2e/foo"] {
            let mounted = try XCTUnwrap(URL(string: container + name))
            let file = try XCTUnwrap(URL(string: assets + name))
            XCTAssertFalse(MiniAppFileInput.matches(document: file, container: mounted, service: service))
        }
    }
}
