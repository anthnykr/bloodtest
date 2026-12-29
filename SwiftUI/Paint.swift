import Foundation

public struct Color: Primitive, Sendable {
    let css: String
    init(_ value: String) { css = value }
    public init(red: Double, green: Double, blue: Double, opacity: Double = 1) {
        css = "rgba(\(red*255),\(green*255),\(blue*255),\(opacity))"
    }
    public init(white: Double, opacity: Double = 1) { self.init(red: white, green: white, blue: white, opacity: opacity) }
    public static let red = Self("#ff3b30"), orange = Self("#ff9500"), yellow = Self("#ffcc00"), green = Self("#34c759")
    public static let mint = Self("#00c7be"), cyan = Self("#32ade6"), blue = Self("#0088ff"), indigo = Self("#6155f5")
    public static let pink = Self("#ff2d55"), purple = Self("#af52de"), teal = Self("#30b0c7"), gray = Self("#8e8e93")
    public static let primary = Self("primary"), secondary = Self("secondary"), accentColor = blue
    public static let black = Self("black"), white = Self("white"), clear = Self("transparent")
    public func opacity(_ value: Double) -> Color { Self("color-mix(in srgb, \(css) \(100*value)%, transparent)") }
    public func _draw() { Rectangle().fill(self)._draw() }
}

public struct Font {
    public enum Weight: Int { case ultraLight = 100, thin = 200, light = 300, regular = 400, medium = 500, semibold = 600, bold = 700, heavy = 800, black = 900 }
    public enum Design: Int { case `default`, rounded, monospaced, serif }
    public enum TextStyle: Int {
        case largeTitle, title, title2, title3, headline, body, callout, subheadline, footnote, caption, caption2
    }
    let size: CGFloat, weight: Weight, design: Design, fixed: Bool
    public static func system(size: CGFloat, weight: Weight = .regular, design: Design = .default) -> Self {
        Self(size: size, weight: weight, design: design, fixed: true)
    }
    public static func system(_ style: TextStyle, design: Design = .default, weight: Weight? = nil) -> Self {
        let sizes: [CGFloat] = [34, 28, 22, 20, 17, 17, 16, 15, 13, 12, 11]
        return Self(size: sizes[style.rawValue], weight: weight ?? (style == .headline ? .semibold : .regular),
                    design: design, fixed: false)
    }
    public static let largeTitle = system(.largeTitle), title = system(.title), title2 = system(.title2), title3 = system(.title3)
    public static let headline = system(.headline), body = system(.body), subheadline = system(.subheadline)
    public static let callout = system(.callout), footnote = system(.footnote), caption = system(.caption), caption2 = system(.caption2)
    public func weight(_ w: Weight) -> Self { Self(size: size, weight: w, design: design, fixed: fixed) }
    public func bold() -> Self { weight(.bold) }
}

public struct UnitPoint: Equatable {
    let x, y: CGFloat
    public init(x: CGFloat, y: CGFloat) { self.x = x; self.y = y }
    public static let center = Self(x: 0.5, y: 0.5)
    public static let top = Self(x: 0.5, y: 0), bottom = Self(x: 0.5, y: 1), leading = Self(x: 0, y: 0.5), trailing = Self(x: 1, y: 0.5)
    public static let topLeading = Self(x: 0, y: 0), bottomTrailing = Self(x: 1, y: 1), topTrailing = Self(x: 1, y: 0), bottomLeading = Self(x: 0, y: 1)
}
public struct Gradient {
    public struct Stop {
        public var color: Color, location: CGFloat
        public init(color: Color, location: CGFloat) { self.color = color; self.location = location }
    }
    public var stops: [Stop]
    public init(stops: [Stop]) { self.stops = stops }
    public init(colors: [Color]) {
        stops = colors.enumerated().map { Stop(color: $1, location: CGFloat($0) / CGFloat(max(1, colors.count - 1))) }
    }
    func send() {
        for stop in stops {
            numbers(50, stop.location, 0, 0, 0)
            attribute(7, stop.color.css)
        }
    }
}
public struct LinearGradient: Primitive {
    let ramp: Gradient, from: UnitPoint, to: UnitPoint
    public init(gradient: Gradient, startPoint: UnitPoint, endPoint: UnitPoint) { ramp = gradient; from = startPoint; to = endPoint }
    public init(colors: [Color], startPoint: UnitPoint, endPoint: UnitPoint) {
        self.init(gradient: Gradient(colors: colors), startPoint: startPoint, endPoint: endPoint)
    }
    public init(stops: [Gradient.Stop], startPoint: UnitPoint, endPoint: UnitPoint) {
        self.init(gradient: Gradient(stops: stops), startPoint: startPoint, endPoint: endPoint)
    }
    func gradient() {
        numbers(12, from.x, from.y, to.x, to.y)
        ramp.send()
    }
    public func _draw() { node(9, gradient) }
}
public struct RadialGradient: Primitive {
    let ramp: Gradient, center: UnitPoint, start: CGFloat, end: CGFloat
    public init(gradient: Gradient, center: UnitPoint, startRadius: CGFloat, endRadius: CGFloat) {
        ramp = gradient; self.center = center; start = startRadius; end = endRadius
    }
    public init(colors: [Color], center: UnitPoint, startRadius: CGFloat, endRadius: CGFloat) {
        self.init(gradient: Gradient(colors: colors), center: center, startRadius: startRadius, endRadius: endRadius)
    }
    public init(stops: [Gradient.Stop], center: UnitPoint, startRadius: CGFloat, endRadius: CGFloat) {
        self.init(gradient: Gradient(stops: stops), center: center, startRadius: startRadius, endRadius: endRadius)
    }
    func gradient() {
        numbers(48, center.x, center.y, start, end)
        ramp.send()
    }
    public func _draw() { node(9, gradient) }
}
public struct AngularGradient: Primitive {
    let ramp: Gradient, center: UnitPoint, angle: Angle
    public init(gradient: Gradient, center: UnitPoint, angle: Angle = .zero) {
        ramp = gradient; self.center = center; self.angle = angle
    }
    public init(colors: [Color], center: UnitPoint, angle: Angle = .zero) {
        self.init(gradient: Gradient(colors: colors), center: center, angle: angle)
    }
    public init(stops: [Gradient.Stop], center: UnitPoint, angle: Angle = .zero) {
        self.init(gradient: Gradient(stops: stops), center: center, angle: angle)
    }
    func gradient() {
        numbers(49, center.x, center.y, angle.radians, 0)
        ramp.send()
    }
    public func _draw() { node(9, gradient) }
}

// Pass numeric coordinates directly to the painter. Animated meshes would
// otherwise format and reparse thousands of floating point strings per frame.
@_silgen_name("preview_path") private func sendPath(_ data: UnsafePointer<Double>?, _ count: Int)

public struct Path: Shape {
    private var data: [Double] = []
    public init() {}
    public init(_ draw: (inout Path) -> Void) { draw(&self) }
    public mutating func move(to p: CGPoint) { data.append(0); data.append(p.x); data.append(p.y) }
    public mutating func addLine(to p: CGPoint) { data.append(1); data.append(p.x); data.append(p.y) }
    public mutating func addQuadCurve(to p: CGPoint, control c: CGPoint) { data.append(contentsOf: [2, c.x, c.y, p.x, p.y]) }
    public mutating func addCurve(to p: CGPoint, control1 a: CGPoint, control2 b: CGPoint) {
        data.append(contentsOf: [3, a.x, a.y, b.x, b.y, p.x, p.y])
    }
    public mutating func closeSubpath() { data.append(4) }
    public mutating func addRect(_ r: CGRect) { data.append(contentsOf: [5, r.minX, r.minY, r.width, r.height]) }
    public func _shape() { data.withUnsafeBufferPointer { sendPath($0.baseAddress, $0.count) } }
}

public struct GraphicsContext {
    public enum Shading { case color(Color) }
    public func fill(_ path: Path, with shading: Shading) {
        switch shading { case .color(let color): attribute(15, color.css) }
        path._shape()
    }
}

public struct Canvas: Primitive {
    let renderer: (inout GraphicsContext, CGSize) -> Void
    public init(renderer: @escaping (inout GraphicsContext, CGSize) -> Void) { self.renderer = renderer }
    public func _draw() {
        node(9) {
            numbers(34, 0, 0, 0, 0)
            var context = GraphicsContext()
            renderer(&context, proposed)
        }
    }
}
public protocol Shape: Primitive { func _shape() }
extension Shape {
    public func _draw() { node(9) { _shape() } }
    public func fill(_ color: Color) -> some View { foregroundColor(color) }
    public func fill(_ gradient: LinearGradient) -> some View {
        AnyView { node(9) { self._shape(); gradient.gradient() } }
    }
    public func fill(_ gradient: RadialGradient) -> some View {
        AnyView { node(9) { self._shape(); gradient.gradient() } }
    }
    public func fill(_ gradient: AngularGradient) -> some View {
        AnyView { node(9) { self._shape(); gradient.gradient() } }
    }
    public func stroke(_ color: Color, lineWidth: CGFloat = 1) -> some View {
        AnyView { node(9) { self._shape(); attribute(3, color.css); numbers(13, lineWidth, 0, 0, 0) } }
    }
}
public struct Rectangle: Shape { public init() {}; public func _shape() {} }
public struct Circle: Shape { public init() {}; public func _shape() { numbers(14, -1, 0, 0, 0) } }
public struct Ellipse: Shape { public init() {}; public func _shape() { numbers(47, 1, 0, 0, 0) } }
public struct Capsule: Shape { public init() {}; public func _shape() { numbers(14, -2, 0, 0, 0) } }
public enum RoundedCornerStyle { case circular, continuous }
public struct RoundedRectangle: Shape {
    let radius: CGFloat
    public init(cornerRadius: CGFloat, style: RoundedCornerStyle = .circular) { radius = cornerRadius }
    public func _shape() { numbers(14, radius, 0, 0, 0) }
}
public struct Angle {
    public let radians: Double
    public static func radians(_ r: Double) -> Self { Self(radians: r) }
    public static func degrees(_ d: Double) -> Self { .radians(d * .pi / 180) }
}
public enum Edge {
    case top, leading, bottom, trailing
    public struct Set: OptionSet {
        public let rawValue: Int
        public init(rawValue: Int) { self.rawValue = rawValue }
        public static let top = Self(rawValue: 1), leading = Self(rawValue: 2), bottom = Self(rawValue: 4), trailing = Self(rawValue: 8)
        public static let horizontal: Self = [.leading, .trailing], vertical: Self = [.top, .bottom], all: Self = [.horizontal,.vertical]
    }
}
public enum ButtonStyle: Int { case automatic, plain, bordered, borderedProminent }
public enum TextAlignment: Int { case leading, center, trailing }
extension View {
    func layer(_ name: String = #function, _ style: @escaping () -> Void) -> some View {
        AnyView { scoped(name) { node(0) { style(); self._draw() } } }
    }
    public func frame(width: CGFloat? = nil, height: CGFloat? = nil, alignment: Alignment = .center) -> some View {
        AnyView {
            scoped("frame") {
                node(0) {
                    let w = width.map { CGFloat(max(0, animated($0))) }
                    let h = height.map { CGFloat(max(0, animated($0, "y"))) }
                    numbers(2, 0, alignment.x, alignment.y, 0)
                    numbers(3, w ?? -1, h ?? -1, 0, 0)
                    propose(w, h, self._draw)
                }
            }
        }
    }
    public func frame(maxWidth: CGFloat? = nil, maxHeight: CGFloat? = nil, alignment: Alignment = .center) -> some View {
        layer { numbers(2, 0, alignment.x, alignment.y, 0); numbers(15, maxWidth ?? -1, maxHeight ?? -1, 0, 0) }
    }
    public func padding(_ length: CGFloat = 16) -> some View { padding(.all, length) }
    public func padding(_ edges: Edge.Set, _ length: CGFloat = 16) -> some View {
        let left = edges.contains(.leading) ? length : 0, right = edges.contains(.trailing) ? length : 0
        let top = edges.contains(.top) ? length : 0, bottom = edges.contains(.bottom) ? length : 0
        return AnyView {
            scoped("padding") {
                node(0) {
                    numbers(4, left, top, right, bottom)
                    propose(max(0, proposed.width - left - right), max(0, proposed.height - top - bottom), self._draw)
                }
            }
        }
    }
    public func font(_ font: Font) -> some View {
        layer { numbers(5, font.size, Double(font.weight.rawValue), Double(font.design.rawValue), font.fixed ? 1 : 0) }
    }
    public func fontWeight(_ weight: Font.Weight) -> some View { layer { numbers(6, Double(weight.rawValue), 0, 0, 0) } }
    public func bold() -> some View { fontWeight(.bold) }
    public func lineLimit(_ limit: Int?) -> some View { layer { numbers(24, Double(limit ?? 0), 0, 0, 0) } }
    public func multilineTextAlignment(_ alignment: TextAlignment) -> some View {
        layer { numbers(25, Double(alignment.rawValue), 0, 0, 0) }
    }
    public func foregroundColor(_ color: Color) -> some View { layer { attribute(3, animated(color)) } }
    public func foregroundStyle(_ color: Color) -> some View { foregroundColor(color) }
    public func background(_ color: Color) -> some View { layer { attribute(4, animated(color)) } }
    public func cornerRadius(_ radius: CGFloat) -> some View { layer { numbers(7, max(0, animated(radius)), 0, 0, 0) } }
    public func clipped() -> some View { cornerRadius(0) }
    public func opacity(_ opacity: Double) -> some View { layer { numbers(8, max(0, min(1, animated(opacity))), 0, 0, 0) } }
    public func offset(x: CGFloat = 0, y: CGFloat = 0) -> some View { layer { numbers(9, animated(x), animated(y, "y"), 0, 0) } }
    public func offset(_ size: CGSize) -> some View { offset(x: size.width, y: size.height) }
    public func position(x: CGFloat, y: CGFloat) -> some View { layer { numbers(16, animated(x), animated(y, "y"), 0, 0) } }
    public func rotationEffect(_ angle: Angle) -> some View { layer { numbers(17, animated(angle.radians), 1, 0, 0) } }
    public func scaleEffect(_ scale: CGFloat) -> some View { layer { numbers(17, 0, animated(scale), 0, 0) } }
    public func disabled(_ value: Bool) -> some View { layer { numbers(18, value ? 1 : 0, 0, 0, 0) } }
    public func allowsHitTesting(_ value: Bool) -> some View { layer { numbers(19, value ? 1 : 0, 0, 0, 0) } }
    public func accessibilityLabel(_ value: String) -> some View { layer { attribute(2, value) } }
    public func accessibilityIdentifier(_ value: String) -> some View { layer { attribute(5, value) } }
    public func buttonStyle(_ style: ButtonStyle) -> some View { layer { numbers(20, Double(style.rawValue), 0, 0, 0) } }
    public func tint(_ color: Color) -> some View { layer { attribute(8, animated(color)) } }
    public func shadow(color: Color = .black.opacity(0.33), radius: CGFloat, x: CGFloat = 0, y: CGFloat = 0) -> some View {
        layer { attribute(9, color.css); numbers(21, radius, x, y, 0) }
    }
    public func ignoresSafeArea() -> some View {
        AnyView {
            numbers(22, 1, 0, 0, 0)
            propose(viewport.width, viewport.height, self._draw)
        }
    }
}
