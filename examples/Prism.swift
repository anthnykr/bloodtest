import SwiftUI

@main struct PrismApp: App {
    var body: some Scene { WindowGroup { Prism() } }
}

struct Prism: View {
    @AppStorage("palette") private var palette = 0
    @State private var shape = 0
    @State private var twist = 64.0
    @State private var reset = false
    private let names = ["Solar", "Glacier", "Orchid", "Lagoon", "Citrus", "Dusk"]
    private let colors: [[Color]] = [
        [.yellow, .orange, .pink, .purple], [.mint, .cyan, .blue, .indigo],
        [.pink, .purple, .indigo, .blue], [.green, .mint, .teal, .blue],
        [.green, .yellow, .orange, .red], [.cyan, .indigo, .purple, .pink]
    ]

    private var poster: some View {
        let ramp = colors[palette]
        return ZStack {
            RadialGradient(colors: [ramp[3], Color(white: 0.055)], center: .bottomLeading,
                           startRadius: 0, endRadius: 305)
            ForEach(0..<24) { i in
                let t = Double(i) / 23
                let angle = t * twist
                Ellipse().fill(AngularGradient(colors: ramp + [ramp[0]], center: .center, angle: .degrees(100)))
                    .frame(width: shape == 2 ? 150 : 233 - 142 * t, height: 108 - 54 * t)
                    .rotationEffect(.degrees(-38 + angle * (shape == 0 ? 2.7 : 1)))
                    .offset(x: shape == 1 ? (t - 0.5) * 96 : 0,
                            y: shape == 0 ? -8 : (t - 0.5) * 126)
            }
        }
        .frame(width: 334, height: 324)
        .overlay(alignment: .bottomLeading) {
            Text("0\(palette + 1)   /   \(names[palette].uppercased())")
                .font(.system(size: 12, weight: .bold, design: .monospaced))
                .foregroundStyle(.white).padding(20)
        }
        .clipShape(RoundedRectangle(cornerRadius: 26))
        .animation(.interactiveSpring(response: 0.32), value: shape)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            HStack {
                Text("Prism").font(.largeTitle.bold())
                Spacer()
                Button { reset = true } label: {
                    Image(systemName: "arrow.counterclockwise").frame(width: 40, height: 40)
                        .background(Color.gray.opacity(0.12), in: Circle())
                }.buttonStyle(.plain).accessibilityLabel("Reset")
            }
            poster
            Picker("Pattern", selection: $shape) {
                Text("Orbit").tag(0); Text("Drift").tag(1); Text("Echo").tag(2)
            }.pickerStyle(.segmented)
            VStack(spacing: 8) {
                HStack {
                    Text("Twist").font(.headline)
                    Spacer()
                    Text("\(Int(twist))°").foregroundStyle(.secondary)
                }
                Slider(value: $twist, in: 0...180, step: 1).accessibilityLabel("Twist")
            }
            Text("Palette").font(.headline)
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 10), count: 6)) {
                ForEach(0..<6) { i in
                    Button { palette = i } label: {
                        Circle().fill(LinearGradient(colors: colors[i], startPoint: .topLeading, endPoint: .bottomTrailing))
                            .frame(width: 44, height: 44)
                            .overlay { if i == palette { Image(systemName: "checkmark").foregroundStyle(.white).bold() } }
                    }.buttonStyle(.plain).accessibilityLabel(names[i])
                }
            }
        }.frame(width: 334)
        .alert("Reset design?", isPresented: $reset) {
            Button("Reset", role: .destructive) { palette = 0; shape = 0; twist = 64 }
            Button("Cancel", role: .cancel) {}
        }
    }
}
