import Foundation

/// The trusted page supplies the mounted container URL for this window.
package enum MiniAppFileInput {
    package static func matches(document: URL, container: URL, service: URL) -> Bool {
        guard service.scheme == "http", service.host == "127.0.0.1", let port = service.port,
              let mounted = entry(container, prefix: "/browser-app-container/", port: port)
        else { return false }
        return entry(document, prefix: "/browser-app-assets/", port: port) == mounted
    }

    // JavaScript encodeURIComponent and Go PathEscape escape different characters.
    // Decode each segment once and compare the exact UTF-8 bytes of the resource name.
    private static func entry(_ url: URL, prefix: String, port: Int) -> [Data]? {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              parts.scheme == "http", parts.host == "127.0.0.1", parts.port == port,
              parts.user == nil, parts.password == nil, parts.query == nil, parts.fragment == nil,
              parts.percentEncodedPath.hasPrefix(prefix) else { return nil }
        let path = parts.percentEncodedPath.dropFirst(prefix.count)
        var names: [Data] = []
        for segment in path.split(separator: "/", omittingEmptySubsequences: false) {
            guard let name = segment.removingPercentEncoding,
                  !name.isEmpty, name != ".", name != "..",
                  !name.contains("/"), !name.contains("\\") else { return nil }
            names.append(Data(name.utf8))
        }
        return names.count >= 2 ? names : nil
    }
}
