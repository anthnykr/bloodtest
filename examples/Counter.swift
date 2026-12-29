import SwiftUI

struct ContentView: View {
    @State private var count = 0
    @State private var doubles = false

    var body: some View {
        VStack(spacing: 24) {
            Text("Count: \(count)").font(.largeTitle.bold())
            Toggle("Double steps", isOn: $doubles)
            HStack(spacing: 16) {
                Button("Reset") { count = 0 }.disabled(count == 0)
                Button("Increment") { count += doubles ? 2 : 1 }
                    .buttonStyle(.borderedProminent)
            }
        }
        .frame(width: 260)
        .padding()
    }
}
