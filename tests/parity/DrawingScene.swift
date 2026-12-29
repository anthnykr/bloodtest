import SwiftUI

enum DrawingScene: String, CaseIterable, View {
    case insetRamp, horizonStops, reverseCapsule, verticalSpectrum
    case ellipseGlow, cornerLight, radialBands, angularSectors, offsetSweep
    case quadraticTide, cubicLoop, crossingRibbons, triangleStrip, windingCutout, windingUnion
    case stepArea, stackedColumns, rangeBand, shadedRidge
    case nestedOutlines, capsuleTracks, ellipseOrbit, circlePair, joinedStroke

    private var navy: Color { Color(red: 0.08, green: 0.16, blue: 0.32) }
    private var violet: Color { Color(red: 0.36, green: 0.24, blue: 0.72) }
    private var jade: Color { Color(red: 0.04, green: 0.56, blue: 0.48) }
    private var sky: Color { Color(red: 0.28, green: 0.68, blue: 0.84) }
    private var amber: Color { Color(red: 0.96, green: 0.60, blue: 0.16) }

    var body: some View {
        switch self {
        case .insetRamp:
            LinearGradient(colors: [navy, sky, jade], startPoint: UnitPoint(x: 0.18, y: 0.74),
                           endPoint: UnitPoint(x: 0.78, y: 0.25))
                .frame(height: 176).padding(.horizontal, 32)
        case .horizonStops:
            LinearGradient(stops: [
                .init(color: violet, location: 0), .init(color: amber, location: 0.42),
                .init(color: navy, location: 0.42), .init(color: navy, location: 0.56),
                .init(color: sky, location: 0.56), .init(color: jade, location: 1)
            ], startPoint: .top, endPoint: .bottom).frame(width: 304, height: 200)
        case .reverseCapsule:
            Capsule().fill(LinearGradient(colors: [amber, violet, navy], startPoint: .topTrailing,
                                          endPoint: .bottomLeading))
                .frame(width: 294, height: 118)
        case .verticalSpectrum:
            RoundedRectangle(cornerRadius: 34, style: .circular).fill(LinearGradient(stops: [
                .init(color: navy, location: 0.12), .init(color: violet, location: 0.24),
                .init(color: sky, location: 0.66), .init(color: jade, location: 0.88)
            ], startPoint: .bottom, endPoint: .top)).frame(width: 180).padding(.vertical, 48)
        case .ellipseGlow:
            Ellipse().fill(RadialGradient(colors: [sky, jade, navy], center: UnitPoint(x: 0.68, y: 0.28),
                                          startRadius: 34, endRadius: 158))
                .frame(width: 312, height: 196)
        case .cornerLight:
            RadialGradient(stops: [
                .init(color: amber, location: 0), .init(color: violet, location: 0.32),
                .init(color: navy, location: 0.94)
            ], center: .bottomLeading, startRadius: 0, endRadius: 320).frame(width: 284, height: 220)
        case .radialBands:
            Circle().fill(RadialGradient(stops: [
                .init(color: jade, location: 0), .init(color: jade, location: 0.3),
                .init(color: navy, location: 0.3), .init(color: navy, location: 0.7),
                .init(color: sky, location: 0.7), .init(color: violet, location: 1)
            ], center: UnitPoint(x: 0.40, y: 0.54), startRadius: 12, endRadius: 122))
                .frame(width: 260, height: 260)
        case .angularSectors:
            AngularGradient(stops: [
                .init(color: navy, location: 0), .init(color: navy, location: 0.15),
                .init(color: jade, location: 0.15), .init(color: jade, location: 0.62),
                .init(color: violet, location: 0.62), .init(color: violet, location: 1)
            ], center: .center, angle: .degrees(-90)).frame(width: 266, height: 218)
        case .offsetSweep:
            RoundedRectangle(cornerRadius: 28, style: .circular).fill(AngularGradient(
                colors: [sky, navy, violet, jade, sky], center: UnitPoint(x: 0.31, y: 0.68), angle: .degrees(115)
            )).frame(width: 300, height: 212)

        case .quadraticTide:
            Canvas { context, size in
                let w = size.width, h = size.height
                var tide = Path()
                tide.move(to: CGPoint(x: 0, y: h * 0.55))
                tide.addQuadCurve(to: CGPoint(x: w * 0.4, y: h * 0.4), control: CGPoint(x: w * 0.2, y: 0))
                tide.addQuadCurve(to: CGPoint(x: w, y: h * 0.22), control: CGPoint(x: w * 0.8, y: h))
                tide.addLine(to: CGPoint(x: w, y: h))
                tide.addLine(to: CGPoint(x: 0, y: h))
                tide.closeSubpath()
                context.fill(tide, with: .color(jade))
            }.padding(44)
        case .cubicLoop:
            Canvas { context, _ in
                var loop = Path()
                loop.move(to: CGPoint(x: 20, y: 110))
                loop.addCurve(to: CGPoint(x: 274, y: 46), control1: CGPoint(x: 38, y: 2),
                              control2: CGPoint(x: 188, y: 84))
                loop.addCurve(to: CGPoint(x: 20, y: 110), control1: CGPoint(x: 306, y: 204),
                              control2: CGPoint(x: 2, y: 254))
                loop.closeSubpath()
                context.fill(loop, with: .color(violet))
            }.frame(width: 310, height: 226)
        case .crossingRibbons:
            Canvas { context, _ in
                for i in 0..<2 {
                    let start: CGFloat = i == 0 ? 16 : 132
                    let end: CGFloat = i == 0 ? 146 : 4
                    var ribbon = Path()
                    ribbon.move(to: CGPoint(x: 0, y: start))
                    ribbon.addCurve(to: CGPoint(x: 312, y: end), control1: CGPoint(x: 196, y: start),
                                    control2: CGPoint(x: 96, y: end))
                    ribbon.addLine(to: CGPoint(x: 312, y: end + 64))
                    ribbon.addCurve(to: CGPoint(x: 0, y: start + 64), control1: CGPoint(x: 96, y: end + 64),
                                    control2: CGPoint(x: 196, y: start + 64))
                    ribbon.closeSubpath()
                    context.fill(ribbon, with: .color(i == 0 ? sky : navy))
                }
            }.frame(width: 312, height: 216)
        case .triangleStrip:
            Canvas { context, size in
                let step = size.width / 5
                var strip = Path()
                for i in 0..<5 {
                    let x = CGFloat(i) * step
                    let base: CGFloat = i.isMultiple(of: 2) ? size.height : 0
                    strip.move(to: CGPoint(x: x, y: base))
                    strip.addLine(to: CGPoint(x: x + step * 0.32, y: size.height - base))
                    strip.addLine(to: CGPoint(x: x + step * 0.9, y: base))
                    strip.closeSubpath()
                }
                context.fill(strip, with: .color(navy))
            }.frame(height: 180).padding(.horizontal, 28)
        case .windingCutout:
            Canvas { context, _ in
                var panel = Path()
                panel.move(to: CGPoint(x: 0, y: 0))
                panel.addLine(to: CGPoint(x: 288, y: 12))
                panel.addLine(to: CGPoint(x: 288, y: 196))
                panel.addLine(to: CGPoint(x: 0, y: 208))
                panel.closeSubpath()
                // Trace the inner contour in the opposite direction to leave a hole.
                panel.move(to: CGPoint(x: 48, y: 34))
                panel.addLine(to: CGPoint(x: 68, y: 166))
                panel.addLine(to: CGPoint(x: 258, y: 132))
                panel.addLine(to: CGPoint(x: 222, y: 52))
                panel.closeSubpath()
                context.fill(panel, with: .color(violet))
            }.frame(width: 288, height: 208)
        case .windingUnion:
            Canvas { context, _ in
                var blocks = Path()
                blocks.addRect(CGRect(x: 0, y: 12, width: 154, height: 114))
                blocks.addRect(CGRect(x: 92, y: 74, width: 118, height: 140))
                blocks.addRect(CGRect(x: 164, y: 0, width: 132, height: 100))
                context.fill(blocks, with: .color(jade))
            }.frame(width: 296, height: 214)

        case .stepArea:
            Canvas { context, size in
                let levels: [CGFloat] = [0.24, 0.62, 0.48, 0.84, 0.68, 0.36, 0.76]
                let width = size.width / CGFloat(levels.count)
                var area = Path()
                area.move(to: CGPoint(x: 0, y: size.height))
                for (i, level) in levels.enumerated() {
                    let y = size.height * (1 - level)
                    area.addLine(to: CGPoint(x: CGFloat(i) * width, y: y))
                    area.addLine(to: CGPoint(x: CGFloat(i + 1) * width, y: y))
                }
                area.addLine(to: CGPoint(x: size.width, y: size.height))
                area.closeSubpath()
                context.fill(area, with: .color(navy))
            }.frame(height: 250).padding(.horizontal, 30)
        case .stackedColumns:
            Canvas { context, size in
                let values: [CGFloat] = [90, 56, 116, 82, 148, 104]
                let step = size.width / CGFloat(values.count)
                var lower = Path(), upper = Path()
                for (i, value) in values.enumerated() {
                    let x = CGFloat(i) * step, y = size.height - value
                    let cap = CGFloat(32 + (i * 37) % 64)
                    lower.addRect(CGRect(x: x, y: y, width: step - 12, height: value))
                    upper.addRect(CGRect(x: x, y: y - cap, width: step - 12, height: cap))
                }
                context.fill(lower, with: .color(violet))
                context.fill(upper, with: .color(sky))
            }.frame(height: 240).padding(.horizontal, 36)
        case .rangeBand:
            Canvas { context, size in
                let high: [CGFloat] = [64, 22, 40, 96, 54, 8, 62]
                let low: [CGFloat] = [142, 164, 112, 208, 176, 96, 154]
                let step = size.width / CGFloat(high.count - 1)
                var band = Path()
                band.move(to: CGPoint(x: 0, y: high[0]))
                for i in high.indices.dropFirst() {
                    band.addLine(to: CGPoint(x: CGFloat(i) * step, y: high[i]))
                }
                for i in low.indices.reversed() {
                    band.addLine(to: CGPoint(x: CGFloat(i) * step, y: low[i]))
                }
                band.closeSubpath()
                context.fill(band, with: .color(jade))
            }.frame(height: 216).padding(.horizontal, 40)
        case .shadedRidge:
            Path { ridge in
                ridge.move(to: CGPoint(x: 0, y: 186))
                ridge.addLine(to: CGPoint(x: 94, y: 36))
                ridge.addLine(to: CGPoint(x: 152, y: 108))
                ridge.addLine(to: CGPoint(x: 212, y: 0))
                ridge.addLine(to: CGPoint(x: 310, y: 186))
                ridge.closeSubpath()
            }.fill(LinearGradient(colors: [sky, violet, navy], startPoint: .top, endPoint: .bottom))
                .frame(width: 310, height: 186)

        case .nestedOutlines:
            ZStack {
                Rectangle().stroke(navy, lineWidth: 16).frame(width: 296, height: 212)
                RoundedRectangle(cornerRadius: 36, style: .circular).stroke(jade, lineWidth: 24)
                    .frame(width: 222, height: 138)
            }
        case .capsuleTracks:
            HStack(alignment: .bottom, spacing: 38) {
                Capsule().stroke(violet, lineWidth: 20).frame(width: 84, height: 226)
                Capsule().stroke(navy, lineWidth: 14).frame(width: 164, height: 68)
            }
        case .ellipseOrbit:
            ZStack {
                Ellipse().stroke(jade, lineWidth: 26).frame(width: 292, height: 172)
                Ellipse().stroke(violet, lineWidth: 18).frame(width: 114, height: 244).offset(x: 46)
            }
        case .circlePair:
            ZStack {
                Circle().stroke(navy, lineWidth: 30).frame(width: 292, height: 228)
                Circle().stroke(sky, lineWidth: 16).frame(width: 112, height: 152).offset(x: -26, y: 18)
            }
        case .joinedStroke:
            Path { line in
                line.move(to: CGPoint(x: 10, y: 148))
                line.addLine(to: CGPoint(x: 92, y: 42))
                line.addLine(to: CGPoint(x: 174, y: 132))
                line.addQuadCurve(to: CGPoint(x: 306, y: 30), control: CGPoint(x: 278, y: 224))
            }.stroke(navy, lineWidth: 26).frame(width: 320, height: 196)
        }
    }
}
