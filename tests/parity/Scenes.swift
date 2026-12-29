import SwiftUI

// Each case is hosted by both Apple SwiftUI and BloodTest. Keep input values
// deterministic and layouts asymmetric, so mirrored or misplaced views fail.
enum SceneCase: String, CaseIterable {
    case alignment, flexible, insets, offsets, stackOrder, centeredCircle
    case overlay, background, clipping, mask, fit, fill, rotated, scaled
    case grid, columns, rows, adaptive, lineChart, gradient, alpha
    case radial, angular, stops
    case switchOn, buttons, headline, largeType, status
}

struct ReferenceScene: View {
    let scene: SceneCase
    private let ink = Color(red: 0.08, green: 0.14, blue: 0.29)
    private let iris = Color(red: 0.33, green: 0.25, blue: 0.86)
    private let coral = Color(red: 0.94, green: 0.31, blue: 0.24)
    private let mint = Color(red: 0.08, green: 0.62, blue: 0.51)

    var body: some View {
        switch scene {
        case .alignment:
            VStack(alignment: .trailing, spacing: 13) {
                ink.frame(width: 230, height: 42)
                HStack(alignment: .bottom, spacing: 11) {
                    mint.frame(width: 62, height: 28)
                    coral.frame(width: 47, height: 75)
                }
            }
        case .flexible:
            HStack(spacing: 12) {
                ink.frame(width: 50); Spacer(); coral.frame(width: 74); Spacer(); mint.frame(width: 24)
            }.frame(height: 108).padding(.horizontal, 28)
        case .insets:
            iris.frame(width: 122, height: 76).padding(.leading, 44).padding(.bottom, 14)
                .background(mint).padding(20).background(ink)
        case .offsets:
            ZStack {
                ink.frame(width: 190, height: 124)
                Circle().fill(coral).frame(width: 80, height: 80).offset(x: 80, y: -34)
                mint.frame(width: 60, height: 26).offset(x: -76, y: 48)
            }
        case .stackOrder:
            ZStack {
                Circle().fill(mint).frame(width: 120, height: 120).zIndex(2)
                coral.frame(width: 198, height: 68).offset(x: 36, y: 24)
                ink.frame(width: 175, height: 80).offset(x: -56, y: -14).zIndex(-1)
            }
        case .centeredCircle:
            Circle().fill(iris).frame(width: 242, height: 124).padding(12).background(ink)
        case .overlay:
            Capsule().fill(ink).frame(width: 226, height: 68)
                .overlay(alignment: .trailing) { Circle().fill(mint).padding(8).frame(width: 68, height: 68) }
        case .background:
            HStack(spacing: 24) {
                Circle().fill(iris).frame(width: 54, height: 54)
                coral.frame(width: 94, height: 12)
            }.padding(20).background { RoundedRectangle(cornerRadius: 24).fill(ink) }
        case .clipping:
            HStack(spacing: 0) { mint; iris }.frame(width: 172, height: 136).clipShape(Circle())
        case .mask:
            VStack(spacing: 0) { coral; ink }.frame(width: 238, height: 126)
                .mask { Capsule().padding(10) }
        case .fit:
            mint.aspectRatio(1.5, contentMode: .fit).frame(width: 280, height: 120)
        case .fill:
            HStack(spacing: 0) { iris; mint; ink }.aspectRatio(2, contentMode: .fill)
                .frame(width: 178, height: 132).clipped()
        case .rotated:
            RoundedRectangle(cornerRadius: 18).fill(iris).frame(width: 198, height: 106)
                .rotationEffect(.degrees(-28))
        case .scaled:
            HStack(spacing: 18) { ink; mint }.frame(width: 224, height: 156).scaleEffect(0.73)
        case .grid:
            Grid(horizontalSpacing: 14, verticalSpacing: 9) {
                GridRow { mint.frame(width: 64, height: 40); ink.frame(width: 90, height: 40) }
                GridRow { coral.frame(width: 38, height: 75); iris.frame(width: 52, height: 75) }
            }
        case .columns:
            LazyVGrid(columns: [GridItem(.fixed(58), spacing: 10), GridItem(.flexible())], spacing: 12) {
                ForEach(0..<6) { i in (i % 2 == 0 ? mint : ink).frame(height: 42) }
            }.frame(width: 256)
        case .rows:
            LazyHGrid(rows: [GridItem(.fixed(48), spacing: 12), GridItem(.fixed(32))], spacing: 10) {
                ForEach(0..<7) { i in (i % 2 == 0 ? iris : coral).frame(width: 54) }
            }.frame(height: 92)
        case .adaptive:
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 82), spacing: 12)], spacing: 10) {
                ForEach(0..<9) { i in (i % 2 == 0 ? ink : mint).frame(height: 32) }
            }.padding(.horizontal, 24)
        case .lineChart:
            Canvas { context, size in
                var path = Path()
                path.move(to: CGPoint(x: 0, y: size.height))
                for i in 0..<8 {
                    path.addLine(to: CGPoint(x: CGFloat(i) * 40, y: CGFloat((i * 61 + 42) % 111)))
                }
                path.addLine(to: CGPoint(x: size.width, y: size.height))
                path.closeSubpath()
                context.fill(path, with: .color(iris))
            }.frame(width: 280, height: 124)
        case .gradient:
            LinearGradient(colors: [mint, iris, ink], startPoint: .topLeading, endPoint: .bottomTrailing)
                .frame(width: 246, height: 176).cornerRadius(20)
        case .radial:
            RadialGradient(colors: [coral, iris, ink], center: UnitPoint(x: 0.35, y: 0.6), startRadius: 16, endRadius: 120)
                .frame(width: 260, height: 184)
        case .angular:
            Circle().fill(AngularGradient(colors: [iris, coral, mint, ink, iris], center: .center, angle: .degrees(32)))
                .frame(width: 192, height: 192)
        case .stops:
            LinearGradient(stops: [.init(color: mint, location: 0), .init(color: iris, location: 0.2),
                                   .init(color: ink, location: 0.65)], startPoint: .leading, endPoint: .trailing)
                .frame(width: 236, height: 140)
        case .alpha:
            ZStack {
                Circle().fill(ink).frame(width: 152, height: 152).offset(x: -40)
                Circle().fill(coral).frame(width: 138, height: 138).opacity(0.6).offset(x: 44)
            }
        case .switchOn:
            Toggle("", isOn: .constant(true)).frame(width: 230)
        case .buttons:
            HStack(spacing: 16) {
                Button("Save") {}.buttonStyle(.borderedProminent).tint(mint)
                Button("Discard") {}.buttonStyle(.borderedProminent).tint(ink)
            }
        case .headline:
            VStack(alignment: .leading, spacing: 8) {
                Text("Daily report").font(.title2.bold())
                Text("Monday, 12 June").font(.body)
            }.padding(24).foregroundStyle(.white).background(iris).cornerRadius(18)
        case .largeType:
            Text("Larger text").font(.body).dynamicTypeSize(.xxxLarge)
                .padding(18).foregroundStyle(.white).background(ink).cornerRadius(12)
        case .status:
            HStack(spacing: 12) {
                Circle().fill(mint).frame(width: 11, height: 11)
                Text("Synced").foregroundStyle(.white)
                Spacer()
                Text("09:41").foregroundStyle(.white)
            }.padding(18).frame(width: 280).background(ink).cornerRadius(16)
        }
    }
}
