import Foundation

public enum DynamicTypeSize: Int, Comparable, CaseIterable {
    case xSmall, small, medium, large, xLarge, xxLarge, xxxLarge
    case accessibility1, accessibility2, accessibility3, accessibility4, accessibility5
    public var isAccessibilitySize: Bool { self >= .accessibility1 }
    public static func < (lhs: Self, rhs: Self) -> Bool { lhs.rawValue < rhs.rawValue }
}

public struct FillStyle {
    public var isEOFilled: Bool, isAntialiased: Bool
    public init(eoFill: Bool = false, antialiased: Bool = true) {
        isEOFilled = eoFill; isAntialiased = antialiased
    }
}

extension Shape where Self == Rectangle { public static var rect: Self { Self() } }
extension Shape where Self == Circle { public static var circle: Self { Self() } }
extension Shape where Self == Ellipse { public static var ellipse: Self { Self() } }
extension Shape where Self == Capsule { public static var capsule: Self { Self() } }
extension Shape where Self == RoundedRectangle {
    public static func rect(cornerRadius: CGFloat, style: RoundedCornerStyle = .continuous) -> Self {
        Self(cornerRadius: cornerRadius, style: style)
    }
}

public struct Material {
    fileprivate let level: Double
    public static let ultraThin = Self(level: 1), thin = Self(level: 2), regular = Self(level: 3)
    public static let thick = Self(level: 4), ultraThick = Self(level: 5), bar = Self(level: 6)
    public static let ultraThinMaterial = ultraThin, thinMaterial = thin, regularMaterial = regular
    public static let thickMaterial = thick, ultraThickMaterial = ultraThick
}

public struct Glass: Equatable, Sendable {
    fileprivate let level: Double
    fileprivate var color: Color?
    fileprivate var interactive = false
    public static let regular = Self(level: 1), clear = Self(level: 2), identity = Self(level: 0)
    public func tint(_ color: Color?) -> Self { var copy = self; copy.color = color; return copy }
    public func interactive(_ enabled: Bool = true) -> Self { var copy = self; copy.interactive = enabled; return copy }
    public static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.level == rhs.level && lhs.color?.css == rhs.color?.css && lhs.interactive == rhs.interactive
    }
}

public struct DefaultGlassEffectShape: Shape {
    public init() {}
    public func _shape() { Capsule()._shape() }
}

public struct GlassEffectContainer<Content: View>: Primitive {
    private let spacing: CGFloat, content: Content
    public init(spacing: CGFloat? = nil, @ViewBuilder content: () -> Content) {
        self.spacing = spacing ?? 8
        self.content = content()
    }
    public func _draw() {
        scoped("glassContainer") {
            node(0) {
                attribute(53, path)
                numbers(51, max(0, animated(spacing)), 0, 0, 0)
                content._draw()
            }
        }
    }
}

public struct GlassButtonStyle {
    fileprivate let glass: Glass
    public init(_ glass: Glass = .regular) { self.glass = glass }
    public static var glass: Self { Self() }
    public static func glass(_ glass: Glass) -> Self { Self(glass) }
}

public struct GlassProminentButtonStyle {
    public init() {}
    public static var glassProminent: Self { Self() }
}

extension View {
    public func buttonStyle(_ style: GlassButtonStyle) -> some View {
        layer {
            numbers(20, 4, style.glass.level, 0, 0)
            if let tint = style.glass.color { attribute(51, animated(tint)) }
        }
    }
    public func buttonStyle(_ style: GlassProminentButtonStyle) -> some View {
        layer { numbers(20, 5, 1, 0, 0) }
    }
}

extension Shape {
    public func fill(_ material: Material) -> some View {
        AnyView { node(9) { self._shape(); numbers(45, material.level, 0, 0, 0) } }
    }
}

extension View {
    // Each slot is exactly one subtree, even for EmptyView or multi-view builders.
    // Keep the primary's state separate from an identically typed decoration.
    private func decorated<V: View>(_ kind: Int32, _ secondary: V, _ alignment: Alignment, mask: Bool = false) -> some View {
        AnyView {
            scoped(mask ? "mask" : kind == 14 ? "overlay" : "background") {
                node(kind) {
                    numbers(2, 0, alignment.x, alignment.y, 0)
                    func decoration() {
                        scoped("secondary") {
                            node(3) {
                                numbers(2, 0, alignment.x, alignment.y, 0)
                                if mask { numbers(42, 1, 0, 0, 0) }
                                secondary._draw()
                            }
                        }
                    }
                    if kind == 15 { decoration() }
                    node(0, self._draw)
                    if kind == 14 { decoration() }
                }
            }
        }
    }
    public func overlay<V: View>(_ overlay: V, alignment: Alignment = .center) -> some View {
        decorated(14, overlay, alignment)
    }
    public func overlay(alignment: Alignment = .center, @ViewBuilder content: () -> some View) -> some View {
        decorated(14, content(), alignment)
    }
    public func overlay(_ color: Color, alignment: Alignment = .center) -> some View {
        decorated(14, color, alignment)
    }
    public func overlay(_ material: Material) -> some View { overlay(Rectangle().fill(material)) }
    public func overlay<S: Shape>(_ color: Color, in shape: S) -> some View { overlay(shape.fill(color)) }
    public func overlay<S: Shape>(_ material: Material, in shape: S) -> some View { overlay(shape.fill(material)) }
    public func background<V: View>(_ background: V, alignment: Alignment = .center) -> some View {
        decorated(15, background, alignment)
    }
    public func background(alignment: Alignment = .center, @ViewBuilder content: () -> some View) -> some View {
        decorated(15, content(), alignment)
    }
    public func background(_ material: Material) -> some View { background(Rectangle().fill(material)) }
    public func background<S: Shape>(_ material: Material, in shape: S) -> some View { background(shape.fill(material)) }
    public func background<S: Shape>(_ color: Color, in shape: S) -> some View { background(shape.fill(color)) }
    public func background<S: Shape>(_ gradient: LinearGradient, in shape: S) -> some View { background(shape.fill(gradient)) }
    public func mask<V: View>(_ mask: V) -> some View { decorated(14, mask, .center, mask: true) }
    public func mask(alignment: Alignment = .center, @ViewBuilder _ mask: () -> some View) -> some View {
        decorated(14, mask(), alignment, mask: true)
    }
    public func clipShape<S: Shape>(_ shape: S, style: FillStyle = FillStyle()) -> some View {
        layer { numbers(43, style.isEOFilled ? 1 : 0, 0, 0, 0); shape._shape() }
    }
    public func blur(radius: CGFloat, opaque: Bool = false) -> some View {
        layer { numbers(44, max(0, animated(radius)), opaque ? 1 : 0, 0, 0) }
    }
    public func zIndex(_ value: Double) -> some View { layer { numbers(41, value, 0, 0, 0) } }
    public func dynamicTypeSize(_ size: DynamicTypeSize) -> some View {
        dynamicTypeSize(size...size)
    }
    public func dynamicTypeSize<R: RangeExpression>(_ range: R) -> some View where R.Bound == DynamicTypeSize {
        AnyView {
            let previous = currentEnvironment.dynamicTypeSize
            defer { currentEnvironment.dynamicTypeSize = previous }
            let sizes = DynamicTypeSize.allCases.filter(range.contains)
            let size = min(max(previous, sizes.first ?? previous), sizes.last ?? previous)
            currentEnvironment.dynamicTypeSize = size
            self.layer("dynamicTypeSize") { numbers(40, Double(size.rawValue), 0, 0, 0) }._draw()
        }
    }
    public func aspectRatio(_ aspectRatio: CGFloat? = nil, contentMode: ContentMode) -> some View {
        AnyView {
            scoped("aspectRatio") {
                node(16) {
                    numbers(2, aspectRatio ?? 0, contentMode == .fill ? 1 : 0, 0, 0)
                    self._draw()
                }
            }
        }
    }
    public func aspectRatio(_ size: CGSize, contentMode: ContentMode) -> some View {
        aspectRatio(size.height > 0 ? size.width / size.height : nil, contentMode: contentMode)
    }
    public func scaledToFit() -> some View { aspectRatio(contentMode: .fit) }
    public func scaledToFill() -> some View { aspectRatio(contentMode: .fill) }
    public func glassEffect(_ glass: Glass = .regular) -> some View { glassEffect(glass, in: DefaultGlassEffectShape()) }
    public func glassEffect<S: Shape>(_ glass: Glass = .regular, in shape: S) -> some View {
        background(AnyView {
            if glass.level > 0 {
                node(9) {
                    shape._shape()
                    numbers(46, glass.level, glass.interactive ? 1 : 0, 0, 0)
                    if let tint = glass.color { attribute(46, animated(tint)) }
                }
            }
        })
    }
}
