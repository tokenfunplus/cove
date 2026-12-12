import AVFoundation
import Foundation

enum VoiceNoteRecordingError: LocalizedError {
    case microphoneAccess, unavailable, empty

    var errorDescription: String? {
        switch self {
        case .microphoneAccess:
            return "Allow Cove to use the microphone in System Settings > Privacy & Security, then try again."
        case .unavailable:
            return "Cove could not record a voice note. Check your microphone and try again."
        case .empty:
            return "The recording did not contain any audio."
        }
    }
}

@MainActor
final class VoiceNoteRecorder: NSObject, AVAudioRecorderDelegate {
    private static let maximumBytes = 16 * 1024 * 1024
    // Leave a margin for the audio container under the processing worker's five-minute limit.
    private static let maximumDuration: TimeInterval = 295

    private var recorder: AVAudioRecorder?
    private var directory: URL?
    private let didFinish: (Result<Data, Error>) -> Void

    init(didFinish: @escaping (Result<Data, Error>) -> Void) {
        self.didFinish = didFinish
    }

    static func authorize() async throws {
        switch AVCaptureDevice.authorizationStatus(for: .audio) {
        case .authorized:
            return
        case .notDetermined:
            if await AVCaptureDevice.requestAccess(for: .audio) { return }
        default:
            break
        }
        throw VoiceNoteRecordingError.microphoneAccess
    }

    func start() throws {
        let files = FileManager.default
        let directory = files.temporaryDirectory.appendingPathComponent("cove-voice-note-" + UUID().uuidString)
        do {
            try files.createDirectory(at: directory, withIntermediateDirectories: false,
                                      attributes: [.posixPermissions: 0o700])
            self.directory = directory
            let recorder = try AVAudioRecorder(url: directory.appendingPathComponent("note.m4a"), settings: [
                AVFormatIDKey: kAudioFormatMPEG4AAC,
                AVSampleRateKey: 44_100,
                AVNumberOfChannelsKey: 1,
                AVEncoderBitRateKey: 48_000
            ])
            recorder.delegate = self
            self.recorder = recorder
            guard recorder.record(forDuration: Self.maximumDuration) else {
                throw VoiceNoteRecordingError.unavailable
            }
        } catch {
            cancel()
            throw VoiceNoteRecordingError.unavailable
        }
    }

    func stop() {
        guard let recorder else { return }
        recorder.delegate = nil
        recorder.stop()
        complete(recorder: ObjectIdentifier(recorder), succeeded: true)
    }

    func cancel() {
        recorder?.delegate = nil
        recorder?.stop()
        recorder = nil
        removeRecording()
    }

    nonisolated func audioRecorderDidFinishRecording(_ recorder: AVAudioRecorder, successfully flag: Bool) {
        let identity = ObjectIdentifier(recorder)
        Task { @MainActor [weak self] in self?.complete(recorder: identity, succeeded: flag) }
    }

    nonisolated func audioRecorderEncodeErrorDidOccur(_ recorder: AVAudioRecorder, error: Error?) {
        let identity = ObjectIdentifier(recorder)
        Task { @MainActor [weak self] in self?.complete(recorder: identity, succeeded: false) }
    }

    private func complete(recorder identity: ObjectIdentifier, succeeded: Bool) {
        guard let recorder, ObjectIdentifier(recorder) == identity else { return }
        recorder.delegate = nil
        if recorder.isRecording { recorder.stop() }
        self.recorder = nil
        let result = Result {
            guard succeeded else { throw VoiceNoteRecordingError.unavailable }
            let handle = try FileHandle(forReadingFrom: recorder.url)
            defer { try? handle.close() }
            guard let data = try handle.read(upToCount: Self.maximumBytes + 1),
                  !data.isEmpty, data.count <= Self.maximumBytes else {
                throw VoiceNoteRecordingError.empty
            }
            return data
        }
        removeRecording()
        didFinish(result)
    }

    private func removeRecording() {
        if let directory { try? FileManager.default.removeItem(at: directory) }
        directory = nil
    }
}
