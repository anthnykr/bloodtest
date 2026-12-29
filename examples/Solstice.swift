import SwiftUI

@Observable final class Sky {
    var night: Bool
    var stars = true
    init(night: Bool) { self.night = night }
}

#Preview("Golden hour") {
    @Previewable @State var sky = Sky(night: false)
    Solstice().environment(sky)
}

#Preview("After dark") {
    Solstice().environment(Sky(night: true))
}

struct Solstice: View {
    @Environment(Sky.self) private var sky

    var body: some View {
        @Bindable var settings = sky
        VStack(alignment: .leading, spacing: 22) {
            Text("Solstice").font(.largeTitle.bold())
            Landscape(night: sky.night, stars: sky.stars)
            HStack {
                Text(sky.night ? "After dark" : "Golden hour").font(.title2.bold())
                Spacer()
                Text(sky.night ? "21:48" : "18:24").foregroundStyle(.secondary)
            }
            Divider()
            Toggle("Show stars", isOn: $settings.stars)
            Button {
                withAnimation(.easeInOut(duration: 1.25)) { sky.night.toggle() }
            } label: {
                Text(sky.night ? "Watch sunrise" : "Watch sunset")
                    .font(.headline).frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .tint(sky.night ? .indigo : Color(red: 0.72, green: 0.26, blue: 0.13))
        }.frame(width: 336).padding(.vertical, 24)
    }
}

private struct Landscape: View {
    let night: Bool, stars: Bool
    private let dusk = Color(red: 1, green: 0.56, blue: 0.35)
    private let ink = Color(red: 0.08, green: 0.09, blue: 0.24)

    var body: some View {
        ZStack {
            Rectangle().fill(night ? ink : dusk)
            LinearGradient(colors: [.clear, .white.opacity(0.35)], startPoint: .top, endPoint: .bottom)
            ForEach(0..<18) { i in
                Image(systemName: "star.fill").font(.system(size: CGFloat(6 + i % 5)))
                    .foregroundStyle(.white)
                    .offset(x: CGFloat((i * 97) % 304 - 148), y: CGFloat((i * i * 13 + i * 7) % 139 - 158))
            }
            .opacity(stars ? (night ? 1 : 0.36) : 0)
            .animation(.easeInOut(duration: 0.65), value: stars)
            Circle().fill(night ? .white : Color(red: 1, green: 0.91, blue: 0.58))
                .frame(width: 96, height: 96)
                .scaleEffect(night ? 0.72 : 1)
                .offset(x: night ? 78 : -64, y: night ? -94 : -12)
            Circle().fill(night ? .indigo : Color(red: 0.87, green: 0.35, blue: 0.26))
                .frame(width: 440, height: 440).offset(x: 110, y: 224)
            Circle().fill(night ? Color(red: 0.19, green: 0.2, blue: 0.48) : Color(red: 0.6, green: 0.22, blue: 0.25))
                .frame(width: 500, height: 500).offset(x: -130, y: 293)
            Circle().fill(ink).frame(width: 580, height: 580).offset(x: 115, y: 391)
        }.frame(width: 336, height: 354).cornerRadius(28)
    }
}
