import Foundation

public struct LauncherModelTasks: Decodable, Sendable {
    public let working: Bool?
    public let downloads: [LauncherDownload]
    public let voiceNoteModel: LauncherTranscriptionModel?

    enum CodingKeys: String, CodingKey {
        case downloads, working
        case voiceNoteModel = "voice_note_model"
    }
}

public struct LauncherDownload: Decodable, Identifiable, Sendable {
    public let id: String
    public let name: String
    public let downloadedBytes: Int64
    public let bytes: Int64

    enum CodingKeys: String, CodingKey {
        case id, name, bytes
        case downloadedBytes = "downloaded_bytes"
    }

    public var progress: Double? {
        guard bytes > 0 else { return nil }
        return min(1, max(0, Double(downloadedBytes) / Double(bytes)))
    }
}

public struct LauncherTranscriptionModel: Decodable, Sendable {
    public let id: String
    public let name: String
}
