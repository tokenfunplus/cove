import Darwin
import Foundation

struct DesktopDraftFile {
    static let maximumBytes = 4 * 1024 * 1024
    private static let extensions: Set<String> = ["pdf", "png", "txt", "md", "markdown"]

    let name: String
    let data: Data
    let isPhoto: Bool

    init(url: URL) throws {
        let name = url.lastPathComponent
        guard Self.extensions.contains(url.pathExtension.lowercased()),
              name.unicodeScalars.count <= 200, !name.contains("\\"),
              name.rangeOfCharacter(from: .controlCharacters) == nil else { throw DesktopIntakeError.unsupportedFile }
        self.name = name
        data = try readDesktopFile(url, maximumBytes: Self.maximumBytes)
        isPhoto = false
    }

    init(photoPNG: Data) throws {
        guard !photoPNG.isEmpty, photoPNG.count <= Self.maximumBytes else {
            throw DesktopIntakeError.invalidFileSize
        }
        name = "Photo.png"
        data = photoPNG
        isPhoto = true
    }
}

func readDesktopFile(_ url: URL, maximumBytes: Int) throws -> Data {
    guard url.isFileURL, url.host == nil || url.host == "" || url.host == "localhost" else {
        throw DesktopIntakeError.unreadableFile
    }
    let descriptor = url.withUnsafeFileSystemRepresentation { path in
        guard let path else { return Int32(-1) }
        return open(path, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK)
    }
    guard descriptor >= 0 else { throw DesktopIntakeError.unreadableFile }
    let handle = FileHandle(fileDescriptor: descriptor, closeOnDealloc: true)
    defer { try? handle.close() }
    var properties = stat()
    guard fstat(descriptor, &properties) == 0, properties.st_mode & S_IFMT == S_IFREG else {
        throw DesktopIntakeError.unreadableFile
    }
    guard properties.st_size > 0, properties.st_size <= maximumBytes else {
        throw DesktopIntakeError.invalidFileSize
    }
    var data = Data()
    do {
        while let chunk = try handle.read(upToCount: min(65_536, maximumBytes + 1 - data.count)), !chunk.isEmpty {
            data.append(chunk)
            guard data.count <= maximumBytes else { throw DesktopIntakeError.invalidFileSize }
        }
    } catch let error as DesktopIntakeError {
        throw error
    } catch {
        throw DesktopIntakeError.unreadableFile
    }
    guard !data.isEmpty else { throw DesktopIntakeError.unreadableFile }
    return data
}

struct DesktopImport {
    private static let maximumTextBytes = 60_000
    private static let maximumImageBytes = 4 * 1024 * 1024

    let id = UUID()
    let text: String
    let imagePNG: Data?
    let textIssue: String?
    let file: DesktopDraftFile?

    init(text: String, imagePNG: Data? = nil, textIssue: String? = nil, file: DesktopDraftFile? = nil) throws {
        guard text.utf8.count <= Self.maximumTextBytes else { throw DesktopIntakeError.textTooLong }
        if let imagePNG {
            guard file == nil, !imagePNG.isEmpty, imagePNG.count <= Self.maximumImageBytes else {
                throw DesktopIntakeError.invalidImageSize
            }
        } else if file == nil && text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            throw DesktopIntakeError.emptySelection
        }
        self.text = text
        self.imagePNG = imagePNG
        self.textIssue = textIssue
        self.file = file
    }

    var bridgeValue: [String: String] {
        var value = ["id": id.uuidString.lowercased(), "text": text]
        value["imagePNG"] = imagePNG?.base64EncodedString()
        value["textIssue"] = textIssue
        if let file {
            value["fileName"] = file.name
            value["fileData"] = file.data.base64EncodedString()
            value["fileSource"] = file.isPhoto ? "photo" : "finder"
        }
        return value
    }
}

enum DesktopIntakeError: LocalizedError {
    case emptySelection, textTooLong, invalidImageSize, queueFull, unavailable
    case unsupportedFile, invalidFileSize, unreadableFile

    var errorDescription: String? {
        switch self {
        case .emptySelection: return "Select some text to ask Cove."
        case .textTooLong: return "The imported text is too long. Choose a shorter selection."
        case .invalidImageSize: return "Choose a smaller area. Screen captures can be up to 4 MiB."
        case .queueFull: return "Finish reviewing the pending imports in Cove and try again."
        case .unavailable: return "Open Cove and try again."
        case .unsupportedFile: return "Choose one PDF, PNG, TXT, or Markdown file."
        case .invalidFileSize: return "Files must contain between 1 byte and 4 MiB."
        case .unreadableFile: return "Cove could not read the selected file. Check that it is available on this Mac."
        }
    }
}
