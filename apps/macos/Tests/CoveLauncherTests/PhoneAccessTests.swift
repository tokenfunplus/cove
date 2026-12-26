import Foundation
import XCTest
@testable import CoveLauncher

final class PhoneAccessTests: XCTestCase {
    // Public DER for a synthetic test CA. Its private key was discarded at creation.
    private let certificate = [
        "MIIBbDCCARKgAwIBAgIURWfGRomJ0ABjlSYIsq8gmeNYL6MwCgYIKoZIzj0EAwIwHDEaMBgGA1UEAw",
        "wRU3ludGhldGljIFRlc3QgQ0EwHhcNMjYxMjE1MTQwMTAzWhcNMzYxMjEyMTQwMTAzWjAcMRowGAYD",
        "VQQDDBFTeW50aGV0aWMgVGVzdCBDQTBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABAk5k6mprmYLVL",
        "NSE7l1ChdVvzhNGoggLlm0RMSzTv4y3B24lMcdDDcmYASQw26c9pm6xxTE6B7OrKoJVsh8JI6jMjAw",
        "MB0GA1UdDgQWBBTtgcLjI3WcfDci+eBmx7dRVpgtvTAPBgNVHRMBAf8EBTADAQH/MAoGCCqGSM49BA",
        "MCA0gAMEUCIQC264o7GCtlfmYVv9vqcTPM3mfpLm4auLRA1/Tg6KwxwwIgTc6Wc5V4Kg9QbeDdTsPd",
        "tX+Rvm4VqQVtBqRt1CJ7u/Q=",
    ].joined()
    private let fingerprint = "B3:D4:15:33:68:9A:6A:44:C6:82:9D:4D:01:57:C3:5E:40:19:14:BA:2C:1D:66:D3:94:1F:FA:A8:00:70:88:EF"

    private func prepared(_ changes: [String: String] = [:]) throws -> PhoneStatus {
        var values: [String: Any] = [
            "state": "ready", "mode": "local", "attempt": "", "url": "", "code": "", "expires": 0,
            "conversation": "", "address": "192.168.1.5", "certificate": certificate, "fingerprint": fingerprint,
        ]
        for (key, value) in changes { values[key] = value }
        return try JSONDecoder().decode(PhoneStatus.self, from: JSONSerialization.data(withJSONObject: values))
    }

    private func status(
        attempt: String = "first", state: String = "compare", code: String = "012345",
        models: [String]? = ["local"], apps: [String]? = ["a", "b"]
    ) -> PhoneStatus {
        PhoneStatus(
            attempt: attempt, state: state, url: "", code: code, conversation: "",
            models: models?.map { .init(id: $0, name: "Model") },
            apps: apps?.map { .init(id: $0, name: "Notes") }, expires: 0
        )
    }

    func testPhoneEndReasons() throws {
        XCTAssertEqual(try request(.stop(attempt: "one", reason: "sleep"))["reason"] as? String, "sleep")
        let status = try prepared(["state": "ended", "reason": "idle"])
        XCTAssertEqual(status.reason, "idle")
    }

    func testSingleCopyQuickApprovalIsExplicitAndScoped() throws {
        let data = #"{"attempt":"one","state":"compare","mode":"local","code":"123456","conversation":"","url":"","expires":0,"apps":[{"id":"food","name":"Food","health":true,"generation":"Text","vision":"Local","ocr":"Read"}]}"#
        let status = try JSONDecoder().decode(PhoneStatus.self, from: Data(data.utf8))
        var selection = PhoneAccessSelection(comparison: status)
        XCTAssertNil(selection.approval(for: status))
        selection.apps[0].selected = true
        XCTAssertNil(try request(selection.approval(for: status))["healthApps"])
        selection.apps[0].allowOCR = true
        let quick = try XCTUnwrap(selection.quickSelection(for: status))
        let fields = try request(quick.approval(for: status))
        XCTAssertEqual(fields["healthApps"] as? [String], ["food"])
        XCTAssertEqual(fields["visionApps"] as? [String], ["food"])
        XCTAssertNil(fields["ocrApps"])
        XCTAssertNil(fields["generationApps"])
        let withText = try XCTUnwrap(selection.quickSelection(for: status, allowGeneration: true))
        XCTAssertEqual(try request(withText.approval(for: status))["generationApps"] as? [String], ["food"])
        let otherModel = try JSONDecoder().decode(PhoneStatus.self, from: Data(data.replacingOccurrences(of: "Text", with: "Other").utf8))
        XCTAssertNil(selection.quickSelection(for: otherModel, allowGeneration: true))
        let changed = try JSONDecoder().decode(PhoneStatus.self, from: Data(data.replacingOccurrences(of: "123456", with: "123457").utf8))
        XCTAssertNil(selection.quickSelection(for: changed))
        XCTAssertNil(quick.approval(for: changed))
    }

    private func request(_ control: PhoneControl?) throws -> [String: Any] {
        let data = try JSONEncoder().encode(XCTUnwrap(control))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    func testLauncherRequestsAndAppNamesMatchTheLocalService() throws {
        let input = """
        {"attempt":"first","state":"compare","url":"","code":"012345","conversation":"",
         "models":null,"apps":[{"id":"b","name":"Notes - Work"}],"expires":1234}
        """
        let comparison = try JSONDecoder().decode(PhoneStatus.self, from: Data(input.utf8))
        let selection = PhoneAccessSelection(comparison: comparison)
        XCTAssertEqual(selection.apps.first?.name, "Notes - Work")
        XCTAssertNil(selection.approval(for: comparison))
        let setup = PhonePairingSetup()
        XCTAssertEqual(setup.mode, .standard)
        XCTAssertEqual(try request(setup.start(interface: "en0")) as? [String: String],
                       ["action": "start", "mode": "standard", "interface": "en0"])
        XCTAssertEqual(try request(.status(attempt: comparison.attempt)) as? [String: String],
                       ["action": "status", "attempt": "first"])
        XCTAssertEqual(try request(.stop(attempt: comparison.attempt)) as? [String: String],
                       ["action": "stop", "attempt": "first"])
    }

    func testLocalPreparationAndStartAreSeparateAndPinTheCertificate() throws {
        let setup = PhonePairingSetup(mode: .local)
        XCTAssertFalse(setup.ready)
        XCTAssertNil(setup.start(interface: "en0"))
        let prepare = PhoneControl.prepare(interface: "en0")
        XCTAssertEqual(prepare.timeout, 60)
        XCTAssertEqual(try request(prepare) as? [String: String],
                       ["action": "prepare", "mode": "local", "interface": "en0"])
        let verified = try XCTUnwrap(PhoneCertificate(prepared: prepared(), interface: "en0"))
        XCTAssertEqual(verified.der, Data(base64Encoded: certificate))
        XCTAssertEqual(verified.fingerprint, fingerprint)
        let local = PhonePairingSetup(mode: .local, certificate: verified)
        XCTAssertTrue(local.ready)
        XCTAssertNil(local.start(interface: "en1"))
        XCTAssertEqual(try request(local.start(interface: "en0")) as? [String: String],
                       ["action": "start", "mode": "local", "interface": "en0", "fingerprint": fingerprint])
        let standard = PhonePairingSetup(mode: .standard, certificate: verified)
        XCTAssertNil(standard.certificate)
        XCTAssertNil(try request(standard.start(interface: "en0"))["fingerprint"])
    }

    func testInvalidCertificatesAreNotAvailableForExportOrPairing() throws {
        for changes in [["address": "example.org"], ["address": "203.0.113.2"], ["state": "network"], ["attempt": "stale"],
                        ["mode": "standard"], ["fingerprint": String(fingerprint.dropFirst())],
                        ["certificate": "invalid"], ["certificate": "AQIDBA=="]] {
            XCTAssertNil(try PhoneCertificate(prepared: prepared(changes), interface: "en0"))
        }
    }

    func testRefreshingLocalInvitationsRequiresTheSameAddressAndCertificate() throws {
        let first = try XCTUnwrap(PhoneCertificate(prepared: prepared(), interface: "en0"))
        let same = try XCTUnwrap(PhoneCertificate(prepared: prepared(), interface: "en0"))
        let changed = try prepared(["address": "192.168.1.6"])
        XCTAssertEqual(first, same)
        XCTAssertNotEqual(first, PhoneCertificate(prepared: changed, interface: "en0"))
        XCTAssertNotEqual(first, try PhoneCertificate(prepared: prepared(), interface: "en1"))
    }

    func testLocalInvitationMustMatchPreparedAddressAndMode() throws {
        let verified = try XCTUnwrap(PhoneCertificate(prepared: prepared(), interface: "en0"))
        let setup = PhonePairingSetup(mode: .local, certificate: verified)
        func scan(_ origin: String, mode: String = "local") throws -> PhoneStatus {
            try prepared(["state": "scan", "mode": mode, "attempt": "fresh",
                          "url": origin + "/phone/index.html#1.fixture"])
        }
        XCTAssertTrue(try setup.acceptsInvitation(scan("https://192.168.1.5:12345")))
        XCTAssertFalse(try setup.acceptsInvitation(scan("https://192.168.1.5:12345", mode: "standard")))
        for origin in ["http://192.168.1.5:12345", "https://192.168.1.6:12345", "https://www.hicove.io",
                       "https://192.168.1.5", "https://other@192.168.1.5:12345"] {
            XCTAssertFalse(try setup.acceptsInvitation(scan(origin)))
        }
    }

    func testChatOnlySendsAnExplicitEmptyList() throws {
        let comparison = status(apps: nil)
        var selection = PhoneAccessSelection(comparison: comparison)
        let body = try request(selection.approval(for: comparison))
        XCTAssertEqual(body["action"] as? String, "approve")
        XCTAssertEqual(body["attempt"] as? String, comparison.attempt)
        XCTAssertEqual(body["code"] as? String, comparison.code)
        XCTAssertEqual(body["model"] as? String, "local")
        XCTAssertEqual(body["apps"] as? [String], [])
        selection.model = ""
        XCTAssertNil(selection.approval(for: comparison))
    }

    func testAppsOnlyRequiresExplicitSelectionAndDistinguishesCopiesByID() throws {
        let comparison = status(models: nil)
        var selection = PhoneAccessSelection(comparison: comparison)
        XCTAssertNil(selection.approval(for: comparison))
        selection.apps[1].selected = true
        let body = try request(selection.approval(for: comparison))
        XCTAssertEqual(body["model"] as? String, "")
        XCTAssertEqual(body["apps"] as? [String], ["b"])
        XCTAssertNil(body["app"])
        XCTAssertNil(selection.approval(for: status(models: nil, apps: ["a"])))
    }

    func testCameraIsPerCopyAndSeparateFromEditingAndModels() throws {
        let input = """
        {"attempt":"first","state":"compare","mode":"local","url":"","code":"012345","conversation":"",
         "apps":[{"id":"a","name":"Notes","camera":true}],"expires":1234}
        """
        let comparison = try JSONDecoder().decode(PhoneStatus.self, from: Data(input.utf8))
        var selection = PhoneAccessSelection(comparison: comparison)
        XCTAssertTrue(selection.apps[0].canCapture)
        XCTAssertNil(selection.quickSelection(for: comparison))
        selection.apps[0].selected = true
        XCTAssertNil(try request(selection.approval(for: comparison))["cameraApps"])
        selection.apps[0].allowCamera = true
        var fields = try request(selection.approval(for: comparison))
        XCTAssertEqual(fields["cameraApps"] as? [String], ["a"])
        XCTAssertNil(fields["editApps"])
        XCTAssertNil(fields["visionApps"])
        selection.apps[0].allowEdit = true
        fields = try request(selection.approval(for: comparison))
        XCTAssertEqual(fields["editApps"] as? [String], ["a"])
        XCTAssertNil(fields["deleteApps"])
        XCTAssertNil(selection.approval(for: status(models: nil, apps: ["a"])))
        selection.apps[0].selected = false
        selection.apps[0].selected = true
        fields = try request(selection.approval(for: comparison))
        XCTAssertNil(fields["cameraApps"])
        XCTAssertNil(fields["editApps"])
        var ineligible = PhoneAccessSelection(comparison: status(models: nil))
        ineligible.apps[0].selected = true
        ineligible.apps[0].allowCamera = true
        XCTAssertNil(ineligible.approval(for: comparison))
    }

    private func setAll(_ value: Bool, in selection: inout PhoneAccessSelection) {
        for index in selection.apps.indices {
            for path in selection.apps[index].permissionKeyPaths {
                selection.apps[index][keyPath: path] = value
            }
        }
    }

    func testAllowAllWithChatIsLimitedToTheDisplayedCopies() throws {
        let comparison = status()
        var selection = PhoneAccessSelection(comparison: comparison)
        setAll(true, in: &selection)
        let later = status(apps: ["a", "b", "new"])
        let body = try request(selection.approval(for: later))
        XCTAssertEqual(body["model"] as? String, "local")
        XCTAssertEqual(body["apps"] as? [String], ["a", "b"])
        XCTAssertEqual(body["deleteApps"] as? [String], ["a", "b"])
        selection.apps[0].selected = false
        XCTAssertEqual(try request(selection.approval(for: later))["apps"] as? [String], ["b"])
        XCTAssertNil(selection.approval(for: status(models: nil)))
    }

    private func appChoices(model: String = "Local Model", speech: Bool = true) throws -> PhoneStatus {
        let input = """
        {"attempt":"first","state":"compare","url":"","code":"012345","conversation":"","expires":1234,
         "models":null,"apps":[
            {"id":"both","name":"Tide","camera":true,"vision":"Vision","ocr":"Reader","transcription":"Voice","generation":"\(model)","speech":\(speech)},
            {"id":"voice","name":"Reader","speech":true,"generation":""},
            {"id":"text","name":"Writer","generation":"Other Model","speech":false},
            {"id":"neither","name":"Notes"}
         ]}
        """
        return try JSONDecoder().decode(PhoneStatus.self, from: Data(input.utf8))
    }

    func testAllowAllIncludesNestedPermissionsOnlyWhereAvailable() throws {
        let comparison = try appChoices()
        var selection = PhoneAccessSelection(comparison: comparison)
        setAll(true, in: &selection)
        let body = try request(selection.approval(for: comparison))
        for field in ["apps", "editApps", "deleteApps"] {
            XCTAssertEqual(body[field] as? [String], ["both", "voice", "text", "neither"], field)
        }
        XCTAssertEqual(body["generationApps"] as? [String], ["both", "text"])
        XCTAssertEqual(body["speechApps"] as? [String], ["both", "voice"])
        for field in ["cameraApps", "visionApps", "ocrApps", "transcriptionApps"] {
            XCTAssertEqual(body[field] as? [String], ["both"], field)
        }
        XCTAssertNil(body["healthApps"])
        XCTAssertNil(try selection.approval(for: appChoices(model: "Changed")))

        selection.apps[0].allowEdit = false
        XCTAssertFalse(selection.apps[0].allowDelete)
        XCTAssertEqual(try request(selection.approval(for: comparison))["deleteApps"] as? [String], ["voice", "text", "neither"])
        setAll(false, in: &selection)
        XCTAssertNil(selection.approval(for: comparison))
        for app in selection.apps {
            XCTAssertTrue(app.permissionKeyPaths.allSatisfy { !app[keyPath: $0] })
        }
    }

    func testAllowAllOnlyOffersShortcutsOverLocalHTTPS() throws {
        for mode in ["local", "standard"] {
            let data = """
            {"attempt":"one","state":"compare","mode":"\(mode)","code":"123456","conversation":"","url":"","expires":0,
             "apps":[{"id":"food","name":"Food","health":true,"vision":"","ocr":" ","transcription":""}]}
            """
            let comparison = try JSONDecoder().decode(PhoneStatus.self, from: Data(data.utf8))
            var selection = PhoneAccessSelection(comparison: comparison)
            setAll(true, in: &selection)
            let fields = try request(selection.approval(for: comparison))
            XCTAssertEqual(fields["healthApps"] as? [String], mode == "local" ? ["food"] : nil)
            XCTAssertNil(fields["ocrApps"])
        }
    }

    func testSelectingCopiesIndividuallyKeepsOptionalPermissionsOff() throws {
        let comparison = try appChoices()
        var selection = PhoneAccessSelection(comparison: comparison)
        XCTAssertEqual(selection.apps[0].generationModel, "Local Model")
        XCTAssertTrue(selection.apps[0].canSpeak)
        XCTAssertNil(selection.apps[1].generationModel)
        XCTAssertFalse(selection.apps[2].canSpeak)
        for index in selection.apps.indices { selection.apps[index].selected = true }
        let body = try request(selection.approval(for: comparison))
        XCTAssertEqual(body["apps"] as? [String], ["both", "voice", "text", "neither"])
        XCTAssertNil(body["editApps"])
        XCTAssertNil(body["deleteApps"])
        XCTAssertNil(body["generationApps"])
        XCTAssertNil(body["speechApps"])
        XCTAssertNil(body["cameraApps"])
        XCTAssertNil(body["visionApps"])
        XCTAssertNil(body["ocrApps"])
        XCTAssertNil(body["transcriptionApps"])
    }

    func testInputToolsRequireSeparateApprovalAndResetOnDeselect() throws {
        let comparison = try appChoices()
        var selection = PhoneAccessSelection(comparison: comparison)
        selection.apps[0].selected = true
        selection.apps[0].allowVision = true
        var body = try request(selection.approval(for: comparison))
        XCTAssertEqual(body["visionApps"] as? [String], ["both"])
        XCTAssertNil(body["ocrApps"])
        XCTAssertNil(body["transcriptionApps"])
        selection.apps[0].allowOCR = true
        selection.apps[0].allowTranscription = true
        body = try request(selection.approval(for: comparison))
        XCTAssertEqual(body["ocrApps"] as? [String], ["both"])
        XCTAssertEqual(body["transcriptionApps"] as? [String], ["both"])
        selection.apps[0].selected = false
        selection.apps[0].selected = true
        body = try request(selection.approval(for: comparison))
        XCTAssertNil(body["visionApps"])
        XCTAssertNil(body["ocrApps"])
        XCTAssertNil(body["transcriptionApps"])
        selection.apps[1].selected = true
        selection.apps[1].allowOCR = true
        XCTAssertNil(selection.approval(for: comparison))
    }

    func testEachOptionalGrantIsSeparateAndClearedOnDeselect() throws {
        let comparison = try appChoices()
        var selection = PhoneAccessSelection(comparison: comparison)
        for index in 0...2 { selection.apps[index].selected = true }
        selection.apps[0].allowGeneration = true
        selection.apps[0].allowSpeech = true
        selection.apps[1].allowSpeech = true
        selection.apps[2].allowGeneration = true
        var body = try request(selection.approval(for: comparison))
        XCTAssertEqual(body["generationApps"] as? [String], ["both", "text"])
        XCTAssertEqual(body["speechApps"] as? [String], ["both", "voice"])
        selection.apps[0].selected = false
        selection.apps[0].selected = true
        body = try request(selection.approval(for: comparison))
        XCTAssertEqual(body["apps"] as? [String], ["both", "voice", "text"])
        XCTAssertEqual(body["generationApps"] as? [String], ["text"])
        XCTAssertEqual(body["speechApps"] as? [String], ["voice"])
    }

    func testOptionalGrantsRequireSelectedCopiesAndUnchangedEligibility() throws {
        let comparison = try appChoices()
        var selection = PhoneAccessSelection(comparison: comparison)
        selection.apps[1].selected = true
        selection.apps[0].allowSpeech = true
        XCTAssertNil(selection.approval(for: comparison))
        selection.apps[0].selected = true
        XCTAssertNil(try selection.approval(for: appChoices(speech: false)))
        selection.apps[0].allowGeneration = true
        XCTAssertNil(try selection.approval(for: appChoices(model: "Replacement")))
        selection.apps[1].allowGeneration = true
        XCTAssertNil(selection.approval(for: comparison))
        selection.apps[1].allowGeneration = false
        selection.apps[2].selected = true
        selection.apps[2].allowSpeech = true
        XCTAssertNil(selection.approval(for: comparison))
    }

    func testApprovalIsBoundToOneAttemptAndSixDisplayedDigits() {
        var selection = PhoneAccessSelection(comparison: status())
        selection.apps[0].selected = true
        let next = status(attempt: "next")
        XCTAssertNil(selection.approval(for: next))
        XCTAssertFalse(PhoneAccessSelection(comparison: next).apps.contains(where: \.selected))
        XCTAssertNil(selection.approval(for: status(state: "scan")))
        XCTAssertNil(selection.approval(for: status(state: "connected")))
        XCTAssertNil(selection.approval(for: status(code: "654321")))
        for code in ["", "12345", "12345x"] {
            let invalid = status(code: code)
            XCTAssertNil(PhoneAccessSelection(comparison: invalid).approval(for: invalid))
        }
    }
}
