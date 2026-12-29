import SwiftUI
import UIKit

@main struct Matrix: App {
    var body: some Scene {
        WindowGroup {
            Color.white.task {
                await Task.yield()
                do { try await record() } catch { fatalError("Capture failed: \(error)") }
            }
        }
    }

    @MainActor private func record() async throws {
        let folder = URL.documentsDirectory.appending(path: ProcessInfo.processInfo.environment["CAPTURE_ID"]!)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let window = UIWindow(windowScene: UIApplication.shared.connectedScenes.first as! UIWindowScene)
        window.overrideUserInterfaceStyle = .light
        window.isHidden = false
        defer { window.isHidden = true }
        let sizes: [(String, CGFloat, CGFloat, CGFloat, CGFloat, CGFloat)] = [
            ("phone", 390, 844, 0, 47, 34), ("landscape", 844, 390, 47, 0, 21),
            ("tablet", 820, 1180, 0, 24, 20), ("wide", 1180, 820, 0, 24, 20)
        ]
        let format = UIGraphicsImageRendererFormat()
        format.scale = 2
        format.preferredRange = .standard
        for (name, w, h, side, top, bottom) in sizes {
            let bounds = CGRect(x: 0, y: 0, width: w, height: h)
            window.frame = bounds
            @MainActor func capture<V: View>(_ scene: V, _ id: String) async throws {
                try autoreleasepool {
                    let root = scene
                        .frame(width: w - 2 * side, height: h - top - bottom)
                        .padding(.horizontal, side).padding(.top, top).padding(.bottom, bottom)
                        .background(Color.white).dynamicTypeSize(.large).environment(\.locale, Locale(identifier: "en_US"))
                    let host = UIHostingController(rootView: root)
                    host.safeAreaRegions = []
                    window.rootViewController = host
                    host.view.frame = bounds
                    host.view.layoutIfNeeded()
                    let png = UIGraphicsImageRenderer(bounds: bounds, format: format).pngData { _ in
                        precondition(host.view.drawHierarchy(in: bounds, afterScreenUpdates: true))
                    }
                    try png.write(to: folder.appending(path: "\(id).\(name).png"), options: .atomic)
                }
                await Task.yield()
            }
            @MainActor func captureAll<V: View & CaseIterable & RawRepresentable>(_ type: V.Type) async throws where V.RawValue == String {
                for scene in V.allCases { try await capture(scene, "\(type).\(scene.rawValue)") }
            }
            for scene in SceneCase.allCases { try await capture(ReferenceScene(scene: scene), scene.rawValue) }
            try await captureAll(ComponentScene.self)
            if name == "phone" { try await captureAll(ScreenScene.self) }
            try await captureAll(LayoutScene.self)
            try await captureAll(LayerScene.self)
            try await captureAll(DrawingScene.self)
        }
        try ProcessInfo.processInfo.operatingSystemVersionString.write(to: folder.appending(path: "runtime.txt"), atomically: true, encoding: .utf8)
    }
}
