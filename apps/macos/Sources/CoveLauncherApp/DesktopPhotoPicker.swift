import AppKit
import CoreTransferable
import ImageIO
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

private struct DesktopPhoto: Transferable {
    let png: Data

    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(importedContentType: .image) { received in
            let bytes = try readDesktopFile(received.file, maximumBytes: 32 * 1024 * 1024)
            guard let source = CGImageSourceCreateWithData(bytes as CFData, nil) else {
                throw DesktopIntakeError.unreadableFile
            }
            for dimension in [2048, 1400, 960] {
                try Task.checkCancellation()
                let options: [CFString: Any] = [
                    kCGImageSourceCreateThumbnailFromImageAlways: true,
                    kCGImageSourceCreateThumbnailWithTransform: true,
                    kCGImageSourceThumbnailMaxPixelSize: dimension,
                ]
                guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
                    throw DesktopIntakeError.unreadableFile
                }
                let result = NSMutableData()
                guard let destination = CGImageDestinationCreateWithData(result, UTType.png.identifier as CFString, 1, nil) else {
                    throw DesktopIntakeError.unreadableFile
                }
                CGImageDestinationAddImage(destination, image, nil)
                if CGImageDestinationFinalize(destination), result.length <= DesktopDraftFile.maximumBytes {
                    return DesktopPhoto(png: result as Data)
                }
            }
            throw DesktopIntakeError.invalidFileSize
        }
    }
}

private struct DesktopPhotoPickerView: View {
    var accept: @MainActor (DesktopPhoto) throws -> Void
    var cancel: @MainActor () -> Void
    @State private var selection: PhotosPickerItem?
    @State private var loading = false
    @State private var error: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let error {
                Text(error).foregroundStyle(.red).accessibilityIdentifier("photo-import-error")
            }
            if loading { ProgressView("Opening photo…") }
            HStack {
                Button("Cancel", action: cancel).keyboardShortcut(.cancelAction)
                Spacer()
                PhotosPicker("Choose Photo…", selection: $selection, matching: .images)
                    .buttonStyle(.borderedProminent)
                    .disabled(loading)
            }
        }
        .padding(20)
        .frame(width: 360)
        .task(id: selection) {
            guard let selection else { return }
            loading = true
            error = nil
            defer {
                if !Task.isCancelled {
                    self.selection = nil
                    loading = false
                }
            }
            do {
                guard let photo = try await selection.loadTransferable(type: DesktopPhoto.self) else {
                    throw DesktopIntakeError.unreadableFile
                }
                try Task.checkCancellation()
                try accept(photo)
            } catch {
                if !Task.isCancelled { self.error = error.localizedDescription }
            }
        }
    }
}

@MainActor
private final class DesktopPhotoWindow: NSWindowController, NSWindowDelegate {
    static var active: DesktopPhotoWindow?

    static func show(onImport: @escaping (DesktopDraftFile) throws -> Void) {
        if let active {
            active.showWindow(nil)
            return
        }
        let window = NSWindow()
        window.title = "Import from Photos"
        window.styleMask = [.titled, .closable]
        window.isReleasedWhenClosed = false
        let controller = DesktopPhotoWindow(window: window)
        active = controller
        window.delegate = controller
        window.contentViewController = NSHostingController(rootView: DesktopPhotoPickerView(
            accept: { [weak controller] photo in
                guard let controller, Self.active === controller else { return }
                try onImport(DesktopDraftFile(photoPNG: photo.png))
                controller.close()
            },
            cancel: { [weak controller] in controller?.close() }
        ))
        window.setContentSize(NSSize(width: 360, height: 120))
        window.center()
        if #available(macOS 14, *) { NSApp.activate() }
        else { NSApp.activate(ignoringOtherApps: true) }
        controller.showWindow(nil)
    }

    func windowWillClose(_ notification: Notification) {
        window?.contentViewController = nil
        if Self.active === self { Self.active = nil }
    }
}

extension LauncherDesktopActions {
    func openPhotoPicker() {
        DesktopPhotoWindow.show { [weak self] file in
            guard let self else { throw DesktopIntakeError.unavailable }
            try stageImport(DesktopImport(text: "", file: file))
        }
    }
}
