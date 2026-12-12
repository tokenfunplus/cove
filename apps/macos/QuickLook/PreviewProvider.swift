import QuickLookUI
import UniformTypeIdentifiers

final class PreviewProvider: QLPreviewProvider, QLPreviewingController {
    func providePreview(for request: QLFilePreviewRequest) async throws -> QLPreviewReply {
        let file = request.fileURL
        return QLPreviewReply(dataOfContentType: .plainText, contentSize: CGSize(width: 480, height: 360)) { reply in
            let metadata = try PackagePreviewMetadata.load(file)
            reply.title = "Cove Mini App"
            reply.stringEncoding = .utf8
            return Data(metadata.previewText.utf8)
        }
    }
}
