import SwiftUI

struct Daylight: View {
    var body: some View { Solstice().environment(Sky(night: false)) }
}

struct Nightfall: View {
    var body: some View { Solstice().environment(Sky(night: true)) }
}

// Asymmetric sizes make swapped axes, alignment and spacer regressions visible.
struct Stacks: View {
    private let ink = Color(red: 0.08, green: 0.12, blue: 0.25)
    private let mint = Color(red: 0.28, green: 0.89, blue: 0.73)

    var body: some View {
        VStack(alignment: .leading, spacing: 19) {
            HStack(spacing: 12) {
                Circle().fill(mint).frame(width: 52, height: 52)
                Spacer()
                Rectangle().fill(.white).frame(width: 83, height: 16)
            }
            HStack(alignment: .bottom, spacing: 11) {
                ForEach(0..<6) { i in
                    Rectangle().fill(i == 4 ? Color.white : mint)
                        .frame(width: 34, height: CGFloat(36 + 21 * i))
                }
            }
            Rectangle().fill(mint).frame(width: 95, height: 8)
        }
        .frame(width: 282, alignment: .leading).padding(24).background(ink).cornerRadius(24)
    }
}

struct Drawing: View {
    var body: some View {
        ZStack {
            LinearGradient(colors: [Color(red: 0.12, green: 0.16, blue: 0.48),
                                    Color(red: 0.97, green: 0.39, blue: 0.35)],
                           startPoint: .top, endPoint: .bottom)
            Circle().fill(.white).frame(width: 92, height: 92).offset(x: 69, y: -46)
            Canvas { context, size in
                var ridge = Path()
                ridge.move(to: CGPoint(x: 0, y: size.height))
                ridge.addLine(to: CGPoint(x: 0, y: 102))
                ridge.addQuadCurve(to: CGPoint(x: size.width, y: 162), control: CGPoint(x: 108, y: 258))
                ridge.addLine(to: CGPoint(x: size.width, y: size.height))
                ridge.closeSubpath()
                context.fill(ridge, with: .color(Color(red: 0.07, green: 0.09, blue: 0.21)))
            }
        }
        .frame(width: 306, height: 240).clipped()
    }
}
