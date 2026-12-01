import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers
import Vision

struct CapturedScreenRegion {
    let pngData: Data
    let text: String
    let textIssue: String?

    static let maximumImageBytes = 4 * 1024 * 1024

    init(pngData: Data) throws {
        guard pngData.count <= Self.maximumImageBytes else { throw ScreenCaptureError.tooLarge }
        guard let source = CGImageSourceCreateWithData(pngData as CFData, nil),
              CGImageSourceGetType(source) == UTType.png.identifier as CFString,
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = properties[kCGImagePropertyPixelWidth] as? Int,
              let height = properties[kCGImagePropertyPixelHeight] as? Int,
              width > 0, height > 0 else { throw ScreenCaptureError.unavailable }
        guard width <= 8192, height <= 8192, width * height <= 16_777_216 else {
            throw ScreenCaptureError.tooLarge
        }

        self.pngData = pngData
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.automaticallyDetectsLanguage = true
        do {
            try VNImageRequestHandler(data: pngData).perform([request])
            let recognized = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
                .joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
            if recognized.utf8.count <= 60_000 {
                text = recognized
                textIssue = nil
            } else {
                text = ""
                textIssue = "The recognized text is too long. Capture a smaller area to import the text."
            }
        } catch {
            text = ""
            textIssue = "Text recognition was unavailable for this screenshot."
        }
    }
}

private enum ScreenCaptureError: LocalizedError {
    case permission, unavailable, tooLarge

    var errorDescription: String? {
        switch self {
        case .permission:
            return "Allow Cove to record the screen in System Settings > Privacy & Security, then try again."
        case .unavailable:
            return "Cove could not capture this area. Try capturing it again."
        case .tooLarge:
            return "The screenshot is too large. Capture a smaller area."
        }
    }
}

@MainActor
enum ScreenRegionCapture {
    static func capture() async throws -> CapturedScreenRegion? {
        guard CGPreflightScreenCaptureAccess() || CGRequestScreenCaptureAccess() else {
            throw ScreenCaptureError.permission
        }
        let files = FileManager.default
        let directory = files.temporaryDirectory.appendingPathComponent("cove-capture-" + UUID().uuidString, isDirectory: true)
        do {
            try files.createDirectory(at: directory, withIntermediateDirectories: false,
                                      attributes: [.posixPermissions: 0o700])
        } catch {
            throw ScreenCaptureError.unavailable
        }
        defer { try? files.removeItem(at: directory) }
        let image = directory.appendingPathComponent("region.png")
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
        process.arguments = ["-i", "-s", "-x", "-t", "png", image.path]
        process.standardInput = FileHandle.nullDevice
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        let status: Int32 = try await withTaskCancellationHandler {
            try Task.checkCancellation()
            return try await withCheckedThrowingContinuation { continuation in
                process.terminationHandler = { completed in
                    continuation.resume(returning: completed.terminationStatus)
                }
                do { try process.run() }
                catch { continuation.resume(throwing: ScreenCaptureError.unavailable) }
            }
        } onCancel: {
            Task { @MainActor in
                if process.isRunning { process.terminate() }
            }
        }
        try Task.checkCancellation()
        // Escape exits the system picker without producing an image.
        if !files.fileExists(atPath: image.path), status == 0 || status == 1 {
            guard CGPreflightScreenCaptureAccess() else { throw ScreenCaptureError.permission }
            return nil
        }
        guard status == 0 else { throw ScreenCaptureError.unavailable }
        return try await Task.detached(priority: .userInitiated) {
            guard let handle = try? FileHandle(forReadingFrom: image) else { throw ScreenCaptureError.unavailable }
            defer { try? handle.close() }
            // Unlink the private temporary file before decoding and text recognition.
            guard (try? files.removeItem(at: image)) != nil,
                  let bytes = try? handle.read(upToCount: CapturedScreenRegion.maximumImageBytes + 1),
                  !bytes.isEmpty else { throw ScreenCaptureError.unavailable }
            return try CapturedScreenRegion(pngData: bytes)
        }.value
    }
}
