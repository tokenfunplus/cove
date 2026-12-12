import AppKit
import ImageIO
import UniformTypeIdentifiers
import Vision
import WebKit

@MainActor
final class ScreenAnalysis {
    private var work: Task<ScreenAnalysisResult, Never>?
    private var activeID: UUID?
    private var saving = false

    func cancel() {
        activeID = nil
        work?.cancel()
    }

    func receive(_ payload: [String: Any], in view: WKWebView) {
        guard let address = view.url, let origin = Self.origin(of: address),
              let action = payload["action"] as? String,
              let rawID = payload["id"] as? String, let id = UUID(uuidString: rawID) else { return }
        if action == "cancel-screenshot-analysis" {
            if activeID == id { cancel() }
            return
        }
        if action == "save-screenshot-csv" {
            save(payload["csv"] as? String, id: id, origin: origin, in: view)
            return
        }
        guard action == "analyze-screenshot" else { return }
        guard work == nil else {
            respond(.failure("Wait for the current screenshot analysis to finish."), id: id, origin: origin, in: view)
            return
        }
        guard let encoded = payload["imagePNG"] as? String,
              !encoded.isEmpty, encoded.utf8.count <= (ScreenAnalyzer.maximumImageBytes + 2) / 3 * 4,
              let operation = payload["operation"] as? String else {
            respond(.failure("Cove could not read this screenshot."), id: id, origin: origin, in: view)
            return
        }
        let query = payload["label"] as? String ?? ""
        guard operation == "table" || (operation == "locate" && !query.isEmpty && query.utf8.count <= 256) else {
            respond(.failure("Enter a short label from the screenshot."), id: id, origin: origin, in: view)
            return
        }
        let job = Task.detached(priority: .userInitiated) {
            await ScreenAnalyzer.run(encoded: encoded, operation: operation, query: query)
        }
        work = job
        activeID = id
        Task { [weak self, weak view] in
            let result = await job.value
            guard let self else { return }
            work = nil
            guard activeID == id, let view else { return }
            activeID = nil
            respond(result, id: id, origin: origin, in: view)
        }
    }

    private func save(_ csv: String?, id: UUID, origin: String, in view: WKWebView) {
        guard let csv, !csv.isEmpty, csv.utf8.count <= 2 * 1024 * 1024 else {
            respond(.failure("The CSV is empty or larger than 2 MiB."), id: id, origin: origin, in: view)
            return
        }
        guard !saving, let window = view.window, window.isVisible, window.attachedSheet == nil else {
            respond(.failure("Close the current save dialog and try again."), id: id, origin: origin, in: view)
            return
        }
        saving = true
        let panel = NSSavePanel()
        panel.allowedContentTypes = [.commaSeparatedText]
        panel.nameFieldStringValue = "Screenshot table.csv"
        panel.beginSheetModal(for: window) { [weak self, weak view] response in
            guard let self else { return }
            self.saving = false
            guard let view, let address = view.url, Self.origin(of: address) == origin else { return }
            guard response == .OK, let url = panel.url else {
                self.respond(.cancelled, id: id, origin: origin, in: view)
                return
            }
            do {
                try Data(csv.utf8).write(to: url, options: .atomic)
                self.respond(.saved, id: id, origin: origin, in: view)
            } catch {
                self.respond(.failure("Cove could not save the CSV."), id: id, origin: origin, in: view)
            }
        }
    }

    private func respond(_ result: ScreenAnalysisResult, id: UUID, origin: String, in view: WKWebView) {
        var message = result.bridgeValue
        message["id"] = id.uuidString.lowercased()
        view.callAsyncJavaScript(
            """
            if (location.origin === origin && location.pathname === '/' && location.search === '?surface=quick-panel') {
                window.dispatchEvent(new CustomEvent('cove-screenshot-analysis', { detail: result }));
            }
            """,
            arguments: ["origin": origin, "result": message],
            in: nil,
            in: .page,
            completionHandler: nil
        )
    }

    private static func origin(of address: URL) -> String? {
        guard address.scheme == "http", address.host == "127.0.0.1", let port = address.port,
              (1...65535).contains(port), address.user == nil, address.password == nil,
              address.path == "/", address.query == "surface=quick-panel" else { return nil }
        return "http://127.0.0.1:\(port)"
    }
}

private enum ScreenAnalysisResult: Sendable {
    case rows([[String]])
    case location(String, CGRect)
    case failure(String)
    case saved
    case cancelled

    var bridgeValue: [String: Any] {
        switch self {
        case let .rows(rows):
            return ["kind": "table", "rows": rows]
        case let .location(label, rect):
            return ["kind": "location", "label": label, "rect": [
                "x": rect.minX, "y": 1 - rect.maxY, "width": rect.width, "height": rect.height,
            ]]
        case let .failure(message):
            return ["kind": "error", "message": message]
        case .saved:
            return ["kind": "saved"]
        case .cancelled:
            return ["kind": "cancelled"]
        }
    }
}

private enum ScreenAnalyzer {
    static let maximumImageBytes = 4 * 1024 * 1024

    static func run(encoded: String, operation: String, query: String) async -> ScreenAnalysisResult {
        guard let data = Data(base64Encoded: encoded), data.count <= maximumImageBytes,
              let source = CGImageSourceCreateWithData(data as CFData, nil),
              CGImageSourceGetType(source) == UTType.png.identifier as CFString,
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = properties[kCGImagePropertyPixelWidth] as? Int, (1...8192).contains(width),
              let height = properties[kCGImagePropertyPixelHeight] as? Int, (1...8192).contains(height),
              width * height <= 16_777_216 else {
            return .failure("Choose a PNG screenshot up to 4 MiB and 16 megapixels.")
        }
        guard !Task.isCancelled else { return .cancelled }
        do {
            if operation == "table" {
                #if compiler(>=6.2)
                if #available(macOS 26.0, *) { return try await table(from: data) }
                #endif
                return .failure("Screenshot table recognition requires macOS 26 or later.")
            }
            return try locate(query, in: data)
        } catch {
            return .failure("Analysis could not finish. Try a smaller and clearer screenshot.")
        }
    }

    static func locate(_ label: String, in data: Data) throws -> ScreenAnalysisResult {
        let query = label.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return .failure("Enter a label visible in the screenshot.") }
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.automaticallyDetectsLanguage = true
        try VNImageRequestHandler(data: data).perform([request])
        var matches: [(String, CGRect)] = []
        let options: String.CompareOptions = [.caseInsensitive, .diacriticInsensitive, .widthInsensitive]
        for observation in request.results ?? [] {
            guard let line = observation.topCandidates(1).first, line.confidence >= 0.6 else { continue }
            let text = line.string
            var remaining = text.startIndex..<text.endIndex
            while let range = text.range(of: query, options: options, range: remaining) {
                remaining = range.upperBound..<text.endIndex
                // A short Latin label must not match inside a different word.
                guard !touchesLatinWord(query: query, text: text, match: range),
                      let bounds = try line.boundingBox(for: range)?.boundingBox else { continue }
                let rect = bounds.intersection(CGRect(x: 0, y: 0, width: 1, height: 1))
                guard !rect.isEmpty, !rect.isNull else { continue }
                matches.append((String(text[range]), rect))
                if matches.count > 1 {
                    return .failure("This label appears in more than one place. Use a more specific label or capture a smaller area.")
                }
            }
        }
        if let match = matches.first { return .location(match.0, match.1) }
        return .failure("Cove could not find that label. Enter the exact text or capture a clearer area.")
    }

    private static func touchesLatinWord(query: String, text: String, match: Range<String.Index>) -> Bool {
        func word(_ character: Character?) -> Bool {
            guard let character else { return false }
            return character.isNumber || (character.isLetter && String(character).range(of: #"\p{Latin}"#, options: .regularExpression) != nil)
        }
        let precededByWord = match.lowerBound > text.startIndex && word(text[text.index(before: match.lowerBound)])
        let followedByWord = match.upperBound < text.endIndex && word(text[match.upperBound])
        return (word(query.first) && precededByWord) || (word(query.last) && followedByWord)
    }

    #if compiler(>=6.2)
    @available(macOS 26.0, *)
    static func table(from data: Data) async throws -> ScreenAnalysisResult {
        var request = RecognizeDocumentsRequest()
        request.textRecognitionOptions.automaticallyDetectLanguage = true
        request.barcodeDetectionOptions.enabled = false
        let observations = try await ImageRequestHandler(data).perform(request)
        let tables = observations.flatMap { $0.document.tables }
        guard tables.count == 1, let table = tables.first else {
            return .failure(tables.isEmpty ? "No table was found. Capture the whole table clearly." : "Capture one table at a time.")
        }
        let rows = table.rows.count
        let columns = table.columns.count
        guard (1...100).contains(rows), (1...30).contains(columns) else {
            return .failure("Capture at most 100 rows and 30 columns.")
        }
        var matrix = Array(repeating: Array(repeating: "", count: columns), count: rows)
        var totalBytes = 0
        for row in 0..<rows {
            for column in 0..<columns {
                guard let cell = table.cell(row: row, col: column), cell.rowRange.lowerBound == row,
                      cell.columnRange.lowerBound == column else { continue }
                let text = cell.content.text.transcript
                let count = text.utf8.count
                totalBytes += count
                guard count <= 4_000, totalBytes <= 200_000 else {
                    return .failure("The table contains too much text. Capture fewer cells.")
                }
                matrix[row][column] = text
            }
        }
        return .rows(matrix)
    }
    #endif
}
