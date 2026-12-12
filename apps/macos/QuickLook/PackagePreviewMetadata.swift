import Compression
import Darwin
import Foundation

struct PackagePreviewMetadata: Decodable {
    let format: String
    let name: String
    let publisher: String
    let version: String
    let capabilities: [String]
    let minHostVersion: String?

    private enum CodingKeys: String, CodingKey {
        case format, name, publisher, version, capabilities
        case minHostVersion = "min_host_version"
    }

    static func load(_ url: URL) throws -> Self {
        let limit = 33 << 20
        let file = open(url.path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | O_CLOEXEC)
        guard file >= 0 else { throw PreviewError.invalid }
        let handle = FileHandle(fileDescriptor: file, closeOnDealloc: true)
        defer { try? handle.close() }
        var status = stat()
        guard fstat(file, &status) == 0, status.st_mode & S_IFMT == S_IFREG,
              status.st_size > 0, status.st_size <= limit,
              let archive = try handle.read(upToCount: limit + 1), archive.count <= limit else {
            throw PreviewError.invalid
        }
        let manifest = try JSONDecoder().decode(Self.self, from: extractManifest(archive))
        guard manifest.format == "cove.browser-app/1", manifest.capabilities.count <= 64 else {
            throw PreviewError.invalid
        }
        return manifest
    }

    var previewText: String {
        func display(_ value: String) -> String {
            String(value.unicodeScalars.filter { !CharacterSet.controlCharacters.contains($0) }.prefix(160))
        }
        var lines = [display(name), "", "Declared publisher: " + display(publisher), "Version: " + display(version)]
        if let minHostVersion { lines.append("Minimum Cove version: " + display(minHostVersion)) }
        lines += ["", "Requested permissions"]
        lines += capabilities.isEmpty ? ["None"] : capabilities.map { "• " + display($0) }
        lines += ["", "Open in Cove to validate the package and review installation."]
        return lines.joined(separator: "\n")
    }
}

private enum PreviewError: Error { case invalid }

// Quick Look needs only the root manifest. Never extract archive files to disk
// or parse App-owned views here. Installation validates the complete package.
private func extractManifest(_ archive: Data) throws -> Data {
    let manifestName = Data("manifest.json".utf8)
    let minimumEndSize = 22
    guard archive.count >= minimumEndSize else { throw PreviewError.invalid }
    let end = stride(from: archive.count - minimumEndSize, through: max(0, archive.count - minimumEndSize - 65_535), by: -1)
        .first { archive.le32($0) == 0x06054b50 && $0 + minimumEndSize + archive.le16($0 + 20) == archive.count }
    guard let end else { throw PreviewError.invalid }
    let count = archive.le16(end + 10)
    let directory = archive.le32(end + 16)
    guard archive.le16(end + 4) == 0, archive.le16(end + 6) == 0,
          archive.le16(end + 8) == count, count > 0, count <= 2_112,
          directory + archive.le32(end + 12) == end else { throw PreviewError.invalid }

    var offset = directory
    var manifest: Data?
    for _ in 0..<count {
        let entry = offset
        let filename = entry + 46
        guard filename <= end, archive.le32(entry) == 0x02014b50 else { throw PreviewError.invalid }
        let nameEnd = filename + archive.le16(entry + 28)
        offset = nameEnd + archive.le16(entry + 30) + archive.le16(entry + 32)
        guard offset <= end else { throw PreviewError.invalid }
        guard archive[filename..<nameEnd].elementsEqual(manifestName) else { continue }
        guard manifest == nil else { throw PreviewError.invalid }
        manifest = try readManifestEntry(archive, entry: entry, before: directory, name: manifestName)
    }
    guard offset == end, let manifest else { throw PreviewError.invalid }
    return manifest
}

private func readManifestEntry(_ archive: Data, entry: Int, before directory: Int, name: Data) throws -> Data {
    let flags = archive.le16(entry + 8)
    let method = archive.le16(entry + 10)
    let compressedSize = archive.le32(entry + 20)
    let size = archive.le32(entry + 24)
    let local = archive.le32(entry + 42)
    let unixMode = archive.le32(entry + 38) >> 16
    guard flags & 1 == 0, archive.le16(entry + 34) == 0, unixMode & 0xf000 != 0xa000,
          size > 0, size <= 1 << 20, compressedSize > 0, compressedSize <= 2 << 20,
          local + 30 <= directory, archive.le32(local) == 0x04034b50,
          archive.le16(local + 6) == flags, archive.le16(local + 8) == method else { throw PreviewError.invalid }
    let nameStart = local + 30
    let nameEnd = nameStart + archive.le16(local + 26)
    let dataStart = nameEnd + archive.le16(local + 28)
    guard dataStart + compressedSize <= directory,
          archive[nameStart..<nameEnd].elementsEqual(name) else { throw PreviewError.invalid }
    let compressed = archive.subdata(in: dataStart..<(dataStart + compressedSize))
    let result: Data
    switch method {
    case 0:
        guard compressedSize == size else { throw PreviewError.invalid }
        result = compressed
    case 8:
        var output = Data(count: size + 1)
        let decoded = output.withUnsafeMutableBytes { (destination: UnsafeMutableRawBufferPointer) in
            compressed.withUnsafeBytes { (source: UnsafeRawBufferPointer) in
                compression_decode_buffer(
                    destination.baseAddress!.assumingMemoryBound(to: UInt8.self), destination.count,
                    source.baseAddress!.assumingMemoryBound(to: UInt8.self), source.count, nil, COMPRESSION_ZLIB
                )
            }
        }
        guard decoded == size else { throw PreviewError.invalid }
        output.removeLast()
        result = output
    default: throw PreviewError.invalid
    }
    guard result.crc32 == UInt32(archive.le32(entry + 16)) else { throw PreviewError.invalid }
    return result
}

private extension Data {
    func le16(_ offset: Int) -> Int {
        Int(self[offset]) | (Int(self[offset + 1]) << 8)
    }

    func le32(_ offset: Int) -> Int {
        le16(offset) | (le16(offset + 2) << 16)
    }

    var crc32: UInt32 {
        var crc = UInt32.max
        for byte in self {
            crc ^= UInt32(byte)
            for _ in 0..<8 {
                let lowBit = crc & 1
                crc >>= 1
                if lowBit != 0 { crc ^= 0xedb88320 }
            }
        }
        return ~crc
    }
}
