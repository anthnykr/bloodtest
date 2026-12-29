import SwiftUI

@main struct LumaApp: App {
    var body: some Scene { WindowGroup { Luma() } }
}

struct Luma: View {
    @Namespace private var lenses
    @State private var palette = 0
    @State private var gap = 12.0
    @State private var clear = false
    @State private var joined = false
    @State private var expanded = true
    private let names = ["Afterglow", "Blue hour", "Daybreak"]
    private let icons = ["sparkles", "moon.fill", "sun.max.fill"]
    private let ramps: [[Color]] = [
        [.orange, .pink, .purple, .indigo], [.mint, .cyan, .blue, .indigo], [.yellow, .orange, .red, .pink]
    ]

    private var landscape: some View {
        let colors = ramps[palette]
        let ink = Color(red: 0.025, green: 0.035, blue: 0.13)
        return ZStack {
            RadialGradient(colors: [colors[1], colors[3], ink], center: .center, startRadius: 18, endRadius: 352)
            ForEach(0..<65) { i in
                let size = i % 5 == 0 ? 2.0 : 1.0
                Circle().fill(Color.white.opacity(0.7)).frame(width: size, height: size)
                    .offset(x: Double((i * 181) % 394 - 197), y: Double((i * i * 19) % 276 - 371))
            }
            Circle().fill(LinearGradient(colors: [.white, colors[0], colors[1]], startPoint: .top, endPoint: .bottom))
                .frame(width: 228, height: 228).offset(y: -68)
            ForEach(0..<11) { i in
                let even = i % 2 == 0
                let edge = colors[i % 3]
                Ellipse().fill(LinearGradient(colors: [edge, colors[3], ink], startPoint: .top, endPoint: .center))
                    .frame(width: 760, height: 264)
                    .overlay { Ellipse().stroke(Color.white.opacity(0.42), lineWidth: 1) }
                    .rotationEffect(.degrees(even ? -19 : 23))
                    .offset(x: even ? 85 : -120, y: Double(i * 27 + 104))
            }
            LinearGradient(colors: [.clear, ink], startPoint: .center, endPoint: .bottom)
        }.frame(maxWidth: .infinity, maxHeight: .infinity).clipped()
    }

    private var controls: some View {
        GlassEffectContainer(spacing: 32) {
            HStack(spacing: gap) {
                ForEach(0..<3) { i in
                    if expanded || i == palette {
                        Button { palette = i } label: {
                            Image(systemName: icons[i]).font(.system(size: 28, weight: .medium))
                                .foregroundStyle(clear ? .white : .primary)
                                .frame(width: 78, height: 78)
                        }.buttonStyle(.plain).accessibilityLabel(names[i])
                            .glassEffect((clear ? Glass.clear : .regular).interactive())
                            .glassEffectID(i, in: lenses)
                            .glassEffectUnion(id: joined ? 0 : nil, namespace: lenses)
                            .glassEffectTransition(.matchedGeometry)
                    }
                }
            }
        }
    }

    var body: some View {
        ZStack {
            landscape
            VStack(spacing: 16) {
                HStack {
                    Image(systemName: "drop.fill")
                    Text("LUMA").font(.headline)
                    Spacer()
                    Button { clear.toggle() } label: {
                        Text(clear ? "Regular" : "Clear").foregroundStyle(.white)
                    }.buttonStyle(.glass(.clear))
                }
                Spacer().frame(height: 25)
                VStack(spacing: 6) {
                    Text("0\(palette + 1)   /   03").font(.system(size: 13, weight: .medium, design: .monospaced))
                    Text(names[palette]).font(.system(size: 42, weight: .bold, design: .rounded))
                }
                Spacer().frame(height: 190)
                controls
                Spacer()
                VStack(spacing: 12) {
                    HStack {
                        Text("Lens spacing").font(.headline)
                        Spacer()
                        Text("\(Int(gap)) pt").font(.system(size: 14, design: .monospaced))
                    }
                    Slider(value: $gap, in: 0...46, step: 1).tint(.white).accessibilityLabel("Lens spacing")
                    HStack(spacing: 12) {
                        Button(joined ? "Separate" : "Unify") { joined.toggle() }
                            .buttonStyle(.glass)
                        Button(expanded ? "Collapse" : "Expand") {
                            withAnimation(.spring(duration: 0.65, bounce: 0.18)) { expanded.toggle() }
                        }.buttonStyle(.glassProminent).tint(.indigo)
                    }
                }.padding(22).glassEffect(.clear, in: .rect(cornerRadius: 32))
            }.foregroundStyle(.white).frame(width: 330, height: 698)
        }.frame(maxWidth: .infinity, maxHeight: .infinity).ignoresSafeArea()
    }
}
