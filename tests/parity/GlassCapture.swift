import SwiftUI

@main struct GlassCapture: App {
    var body: some Scene {
        WindowGroup {
            let name = ProcessInfo.processInfo.environment["CAPTURE_CASE"]!
            GlassScene(name: name).preferredColorScheme(name == "Dark" ? .dark : .light)
                .task {
                    try? await Task.sleep(for: .seconds(1))
                    try! name.write(to: URL.documentsDirectory.appending(path: "ready"), atomically: true, encoding: .utf8)
                }
        }
    }
}
