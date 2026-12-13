import AppKit
import PDFKit
import Vision

// One bounded request per process. Neither document nor output is written to disk.
let input = FileHandle.standardInput.readDataToEndOfFile()
guard input.count <= 4 * 1024 * 1024, CommandLine.arguments.count == 2,
      let number = Int(CommandLine.arguments[1]), (0...50).contains(number) else { exit(1) }

func reply(_ fields: [String: Any]) throws {
    FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: fields))
}

if number == 0 {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.automaticallyDetectsLanguage = true
    try VNImageRequestHandler(data: input).perform([request])
    let lines = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
    try reply(["text": String(lines.joined(separator: "\n").prefix(60000))])
} else {
    guard let pdf = PDFDocument(data: input), !pdf.isLocked, pdf.pageCount <= 50,
          let page = pdf.page(at: number - 1), let ref = page.pageRef else { exit(1) }
    let box = page.bounds(for: .cropBox)
    guard box.width > 0, box.height > 0, max(box.width, box.height) < 20000 else { exit(1) }
    let factor = 1600 / max(box.width, box.height)
    let size = CGSize(width: box.width * factor, height: box.height * factor)
    let image = page.thumbnail(of: size, for: .cropBox)
    guard let tiff = image.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff),
          let png = bitmap.representation(using: .png, properties: [:]) else { exit(1) }
    let rect = CGRect(origin: .zero, size: image.size)
    let transform = ref.getDrawingTransform(.cropBox, rect: rect, rotate: 0, preserveAspectRatio: true)
    var lines: [[String: Any]] = []
    for line in page.selection(for: box)?.selectionsByLine().prefix(3000) ?? [] {
        let bounds = line.bounds(for: page).applying(transform).intersection(rect)
        guard !bounds.isEmpty, let text = line.string, !text.isEmpty else { continue }
        lines.append(["text": String(text.prefix(3000)), "x": bounds.minX / rect.width,
                      "y": 1 - bounds.maxY / rect.height, "width": bounds.width / rect.width,
                      "height": bounds.height / rect.height])
    }
    try reply(["png": png.base64EncodedString(), "lines": lines])
}
