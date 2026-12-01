import Foundation

struct DesktopImport {
    private static let maximumTextBytes = 60_000
    private static let maximumImageBytes = 4 * 1024 * 1024

    let id = UUID()
    let text: String
    let imagePNG: Data?
    let textIssue: String?

    init(text: String, imagePNG: Data? = nil, textIssue: String? = nil) throws {
        guard text.utf8.count <= Self.maximumTextBytes else { throw DesktopIntakeError.textTooLong }
        if let imagePNG {
            guard !imagePNG.isEmpty && imagePNG.count <= Self.maximumImageBytes else {
                throw DesktopIntakeError.invalidImageSize
            }
        } else if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            throw DesktopIntakeError.emptySelection
        }
        self.text = text
        self.imagePNG = imagePNG
        self.textIssue = textIssue
    }

    var bridgeValue: [String: String] {
        var value = ["id": id.uuidString.lowercased(), "text": text]
        value["imagePNG"] = imagePNG?.base64EncodedString()
        value["textIssue"] = textIssue
        return value
    }
}

enum DesktopIntakeError: LocalizedError {
    case emptySelection, textTooLong, invalidImageSize, queueFull, unavailable

    var errorDescription: String? {
        switch self {
        case .emptySelection: return "Select some text to ask Cove."
        case .textTooLong: return "The imported text is too long. Choose a shorter selection."
        case .invalidImageSize: return "Choose a smaller area. Screen captures can be up to 4 MiB."
        case .queueFull: return "Finish reviewing the pending imports in Cove and try again."
        case .unavailable: return "Open Cove and try again."
        }
    }
}
