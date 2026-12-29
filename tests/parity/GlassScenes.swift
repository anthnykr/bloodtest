import SwiftUI

struct GlassScene: View {
    @Namespace private var group
    let name: String

    var body: some View {
        ZStack {
            LinearGradient(colors: [Color(red: 0.09, green: 0.13, blue: 0.32),
                                    Color(red: 0.17, green: 0.48, blue: 0.81)],
                           startPoint: .leading, endPoint: .trailing)
            Circle().fill(Color(red: 0.95, green: 0.32, blue: 0.25))
                .frame(width: 148, height: 148).offset(x: 24, y: -12)
            Color.white.frame(width: 10, height: 240).offset(x: -70)
            if name == "Buttons" {
                VStack(spacing: 22) {
                    Button("Preview") {}.buttonStyle(.glass)
                    Button("Confirm") {}.buttonStyle(.glassProminent).tint(.blue)
                    Button("Cancel") {}.buttonStyle(.glass(.clear))
                }
            } else if name == "Merge" || name == "Union" {
                GlassEffectContainer(spacing: 36) {
                    HStack(spacing: 12) {
                        ForEach(0..<3) { index in
                            Color.clear.frame(width: 80, height: 80)
                                .glassEffect(.regular)
                                .glassEffectID(index, in: group)
                                .glassEffectUnion(id: name == "Union" ? 1 : nil, namespace: group)
                        }
                    }
                }
            } else {
                let surface: Glass = name == "Clear" ? .clear : name == "Tint" ? .regular.tint(.blue) :
                    name == "Identity" ? .identity : .regular
                VStack(spacing: 24) {
                    Color.clear.frame(width: 246, height: 62).glassEffect(surface)
                    HStack(spacing: 24) {
                        Color.clear.frame(width: 86, height: 86).glassEffect(surface.interactive(), in: .circle)
                        Color.clear.frame(width: 136, height: 86).glassEffect(surface, in: .rect(cornerRadius: 22))
                    }
                }
            }
        }.frame(width: 320, height: 240)
            .frame(maxWidth: .infinity, maxHeight: .infinity).ignoresSafeArea()
    }
}
