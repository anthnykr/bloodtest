import SwiftUI
import UIKit

// Render the app surface, without simulator chrome, status bar or a hardware notch.
@main struct Capture: App {
    var body: some Scene {
        WindowGroup {
            Color.white.task {
                // UIKit cannot snapshot from inside SwiftUI's initial Core Animation commit.
                await Task.yield()
                do {
                    let output = URL.documentsDirectory.appending(path: ProcessInfo.processInfo.environment["CAPTURE_ID"]!)
                    try FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)
                    let scene = UIApplication.shared.connectedScenes.first as! UIWindowScene
                    let window = UIWindow(windowScene: scene)
                    window.frame = CGRect(x: 0, y: 0, width: 390, height: 844)
                    window.overrideUserInterfaceStyle = .light
                    window.isHidden = false
                    defer { window.isHidden = true }

                    @MainActor func capture<V: View>(_ view: V) throws {
                        // Match the phone proposal (47 pt top, 34 pt bottom) on any iPhone.
                        let root = view.frame(width: 390, height: 763).padding(.top, 47).padding(.bottom, 34)
                            .background(Color.white).dynamicTypeSize(.large).environment(\.locale, Locale(identifier: "en_US"))
                        let host = UIHostingController(rootView: root)
                        host.safeAreaRegions = []
                        window.rootViewController = host
                        host.view.frame = CGRect(x: 0, y: 0, width: 390, height: 844)
                        host.view.layoutIfNeeded()
                        let format = UIGraphicsImageRendererFormat()
                        format.scale = 2
                        format.preferredRange = .standard
                        let png = UIGraphicsImageRenderer(bounds: host.view.bounds, format: format).pngData { _ in
                            precondition(host.view.drawHierarchy(in: host.view.bounds, afterScreenUpdates: true))
                        }
                        try png.write(to: output.appending(path: "\(V.self).png"), options: .atomic)
                    }

                    try capture(Stacks())
                    try capture(Drawing())
                    try capture(ContentView())
                    try capture(Daylight())
                    try capture(Nightfall())
                    try ProcessInfo.processInfo.operatingSystemVersionString.write(
                        to: output.appending(path: "runtime.txt"), atomically: true, encoding: .utf8)
                } catch { fatalError("Native capture failed: \(error)") }
            }
        }
    }
}
