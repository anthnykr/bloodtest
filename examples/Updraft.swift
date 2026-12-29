import SwiftUI

@main
struct Updraft: App {
    var body: some Scene {
        WindowGroup { Flight() }
    }
}

struct Flight: View {
    @State private var start = Date()
    @State private var boost = Date()
    @State private var flying = false
    @State private var lifts = 0

    var body: some View {
        GeometryReader { screen in
            TimelineView(.animation) { tick in
                let age = tick.date.timeIntervalSince(boost)
                let landed = flying && age >= 5
                let elapsed = tick.date.timeIntervalSince(start)
                let seconds = elapsed - max(0, age - 5)
                let meters = Int(seconds * 24) + lifts * 8
                let summary = lifts == 1 ? "1 lift" : "\(lifts) lifts"
                let size = screen.size
                let wide = size.width > size.height
                let height = flying ? min(1, age / 5) : 0.45
                let time = flying ? seconds : elapsed * 0.2

                ZStack {
                    Sky(size: size, time: time)
                    Kite()
                        .rotationEffect(.degrees(flying ? height * 36 - 21 : -12))
                        .position(x: size.width * 0.42,
                                  y: size.height * (0.31 + 0.32 * height) + sin(time * 2) * 7)
                    VStack(spacing: 10) {
                        Text("S  O  L  A  R     /     0  1")
                            .font(.system(size: 12, weight: .bold, design: .monospaced))
                            .opacity(0.78)
                        Text(flying ? "\(meters) m" : "Updraft")
                            .font(.system(size: wide ? 40 : 60, weight: .heavy, design: .rounded))
                        Spacer()
                        Text(landed ? "Landed after \(summary)" : flying ? "\(summary)  ·  \(max(0, 5 - Int(age)))s to landing" : "Ride the wind. Stay in the air.")
                            .font(.system(size: 16, weight: .medium))
                        Button {
                            if !flying || landed {
                                start = Date()
                                flying = true
                                lifts = 0
                            } else {
                                lifts += 1
                            }
                            boost = Date()
                        } label: {
                            Text(landed ? "Fly again" : flying ? "Catch wind" : "Start flight")
                                .font(.system(size: 18, weight: .bold))
                                .foregroundColor(ink)
                                .frame(width: 245, height: 56)
                                .background(sunlight)
                                .cornerRadius(28)
                        }
                        .buttonStyle(.plain)
                        .padding(.top, 8)
                    }
                    .foregroundColor(.white)
                    .padding(.top, wide ? 22 : 82)
                    .padding(.bottom, wide ? 28 : 66)
                }
            }
        }
        .ignoresSafeArea()
    }
}

private let ink = Color(red: 0.055, green: 0.095, blue: 0.16)
private let sunlight = Color(red: 1, green: 0.91, blue: 0.68)

private struct Sky: View {
    let size: CGSize
    let time: Double

    var body: some View {
        let w = size.width, h = size.height
        let diameter = min(w, h) * 0.44
        ZStack {
            LinearGradient(colors: [
                Color(red: 0.13, green: 0.1, blue: 0.3),
                Color(red: 0.76, green: 0.32, blue: 0.43),
                Color(red: 1, green: 0.62, blue: 0.36),
                sunlight, ink
            ], startPoint: .top, endPoint: .bottom)
            ForEach(0..<24) { i in
                Circle().fill(Color.white.opacity(0.55))
                    .frame(width: CGFloat(i % 3 + 1), height: CGFloat(i % 3 + 1))
                    .position(x: w * Double((i * 29 + 7) % 97) / 97,
                              y: h * Double((i * 41 + 6) % 89) / 210)
            }
            ForEach(0..<5) { i in
                let d = diameter * (1 + Double(i) * 0.28)
                Circle().fill(sunlight.opacity(i == 0 ? 1 : 0.09))
                    .frame(width: d, height: d)
                    .position(x: w * 0.72, y: h * 0.48)
            }
            ForEach(0..<4) { i in
                ridge(i).fill(ink.opacity(0.26 + Double(i) * 0.24))
            }
        }
    }

    func ridge(_ layer: Int) -> Path {
        let w = size.width, h = size.height
        let depth = Double(layer)
        let shift = time * (10 + depth * 14)
        let step = max(40, w / 7)
        return Path { path in
            path.move(to: CGPoint(x: 0, y: h))
            for index in 0...10 {
                let seed = Double(index) + floor(shift / step) + depth * 4
                let x = Double(index) * step - shift.truncatingRemainder(dividingBy: step)
                let peak = 0.56 + depth * 0.065 + 0.075 * sin(seed * 1.6) + 0.03 * cos(seed * 3)
                path.addLine(to: CGPoint(x: x, y: h * peak))
            }
            path.addLine(to: CGPoint(x: w + step * 3, y: h))
            path.closeSubpath()
        }
    }
}

private struct Kite: View {
    var body: some View {
        ZStack {
            Path { p in
                p.move(to: CGPoint(x: 0, y: 2))
                p.addLine(to: CGPoint(x: 110, y: 22))
                p.addLine(to: CGPoint(x: 28, y: 58))
                p.addLine(to: CGPoint(x: 36, y: 29))
                p.closeSubpath()
            }.fill(.white)
            Path { p in
                p.move(to: CGPoint(x: 36, y: 29))
                p.addLine(to: CGPoint(x: 110, y: 22))
                p.addLine(to: CGPoint(x: 28, y: 58))
                p.closeSubpath()
            }.fill(sunlight)
            Path { p in
                p.move(to: CGPoint(x: 36, y: 29))
                p.addLine(to: CGPoint(x: 110, y: 22))
                p.addLine(to: CGPoint(x: 47, y: 36))
                p.closeSubpath()
            }.fill(ink)
        }
        .frame(width: 110, height: 60)
        .shadow(color: ink.opacity(0.22), radius: 9, y: 10)
    }
}
