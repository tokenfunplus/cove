import CoveLauncher
import Darwin
import Foundation

@MainActor
func reviewMiniAppPackage(_ url: URL, launcher: LauncherStateMachine, service: BundledServiceManager) async {
    struct Launch: Decodable { let url: String }
    do {
        let archive = try await Task.detached(priority: .userInitiated) {
            try readMiniAppArchive(url)
        }.value
        switch launcher.state {
        case .ready: break
        default: try launcher.start()
        }
        let data = try await service.stageMiniAppPackage(archive)
        let launch = try JSONDecoder().decode(Launch.self, from: data)
        guard launcher.openMiniAppPackageReview(launch.url) else { throw NativeMiniAppImportError.invalid }
    } catch {
        miniAppNotice("Cove could not review this App package. Choose a valid .coveapp file and try again.")
    }
}

private enum NativeMiniAppImportError: Error { case invalid }

private func readMiniAppArchive(_ url: URL) throws -> Data {
    guard url.isFileURL, url.pathExtension.lowercased() == "coveapp" else {
        throw NativeMiniAppImportError.invalid
    }
    let file = open(url.path, O_RDONLY | O_CLOEXEC | O_NOFOLLOW | O_NONBLOCK)
    guard file >= 0 else { throw NativeMiniAppImportError.invalid }
    let handle = FileHandle(fileDescriptor: file, closeOnDealloc: true)
    defer { try? handle.close() }
    let limit = 33 << 20
    var status = stat()
    guard fstat(file, &status) == 0, status.st_mode & S_IFMT == S_IFREG,
          status.st_size > 0, status.st_size <= limit,
          let data = try handle.read(upToCount: limit + 1), data.count <= limit else {
        throw NativeMiniAppImportError.invalid
    }
    return data
}
