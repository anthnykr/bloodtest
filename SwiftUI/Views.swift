import Foundation

public struct HorizontalAlignment {
    let value: Double
    public static let leading = Self(value: -1), center = Self(value: 0), trailing = Self(value: 1)
}
public struct VerticalAlignment {
    let value: Double
    public static let top = Self(value: -1), center = Self(value: 0), bottom = Self(value: 1)
}
public struct Alignment {
    let x, y: Double
    public static let topLeading = Self(x: -1, y: -1), top = Self(x: 0, y: -1), topTrailing = Self(x: 1, y: -1)
    public static let leading = Self(x: -1, y: 0), center = Self(x: 0, y: 0), trailing = Self(x: 1, y: 0)
    public static let bottomLeading = Self(x: -1, y: 1), bottom = Self(x: 0, y: 1), bottomTrailing = Self(x: 1, y: 1)
}

public struct VStack<Content: View>: Primitive {
    let content: Content, align: HorizontalAlignment, gap: CGFloat
    public init(alignment: HorizontalAlignment = .center, spacing: CGFloat? = nil, @ViewBuilder content: () -> Content) {
        self.content = content(); align = alignment; gap = spacing ?? 8
    }
    public func _draw() { node(1) { numbers(2, gap, align.value, 0, 0); content._draw() } }
}
public struct HStack<Content: View>: Primitive {
    let content: Content, align: VerticalAlignment, gap: CGFloat
    public init(alignment: VerticalAlignment = .center, spacing: CGFloat? = nil, @ViewBuilder content: () -> Content) {
        self.content = content(); align = alignment; gap = spacing ?? 8
    }
    public func _draw() { node(2) { numbers(2, gap, 0, align.value, 0); content._draw() } }
}
public struct ZStack<Content: View>: Primitive {
    let content: Content, align: Alignment
    public init(alignment: Alignment = .center, @ViewBuilder content: () -> Content) {
        self.content = content(); align = alignment
    }
    public func _draw() { node(3) { numbers(2, 0, align.x, align.y, 0); content._draw() } }
}
public struct Group<Content: View>: Primitive {
    let content: Content
    public init(@ViewBuilder content: () -> Content) { self.content = content() }
    public func _draw() { content._draw() }
}
public struct Spacer: Primitive {
    let min: CGFloat
    public init(minLength: CGFloat? = nil) { min = minLength ?? 0 }
    public func _draw() { node(4) { numbers(3, min, min, 0, 0) } }
}
public struct ForEach<Data: RandomAccessCollection, ID: Hashable, Content: View>: Primitive {
    let data: Data, key: KeyPath<Data.Element, ID>, content: (Data.Element) -> Content
    public init(_ data: Data, id: KeyPath<Data.Element, ID>, @ViewBuilder content: @escaping (Data.Element) -> Content) {
        self.data = data; key = id; self.content = content
    }
    public init(_ data: Data, @ViewBuilder content: @escaping (Data.Element) -> Content) where Data.Element: Identifiable, ID == Data.Element.ID {
        self.init(data, id: \.id, content: content)
    }
    public init(_ data: Range<Int>, @ViewBuilder content: @escaping (Int) -> Content) where Data == Range<Int>, ID == Int {
        self.init(data, id: \.self, content: content)
    }
    public func _draw() {
        for item in data { scoped(String(reflecting: item[keyPath: key])) { content(item)._draw() } }
    }
}

public struct Text: Primitive {
    let value: String
    public init(_ text: String) { value = text }
    public init(verbatim: String) { value = verbatim }
    public func _draw() { node(5) { attribute(0, value) } }
}
public struct Button<Label: View>: Primitive {
    let action: () -> Void, label: Label
    public init(action: @escaping () -> Void, @ViewBuilder label: () -> Label) {
        self.action = action; self.label = label()
    }
    public init(_ title: String, action: @escaping () -> Void) where Label == Text {
        self.init(action: action) { Text(title) }
    }
    public func _draw() { node(6) { listen("button") { _,_,_ in action() }; label._draw() } }
}
public struct Toggle: Primitive {
    let title: String, value: Binding<Bool>
    public init(_ title: String, isOn: Binding<Bool>) { self.title = title; value = isOn }
    public func _draw() {
        node(7) {
            attribute(0, title)
            numbers(10, value.wrappedValue ? 1 : 0, 0, 0, 0)
            listen("switch") { _,_,_ in value.wrappedValue.toggle() }
        }
    }
}

public struct AnimationTimelineSchedule {
    let interval: Double, paused: Bool
    public static var animation: Self { .animation() }
    public static func animation(minimumInterval: Double? = nil, paused: Bool = false) -> Self {
        Self(interval: minimumInterval ?? 0, paused: paused)
    }
}
public struct TimelineViewContext { public let date: Date }
public struct TimelineView<Content: View>: Primitive {
    public typealias Context = TimelineViewContext
    let schedule: AnimationTimelineSchedule, content: (Context) -> Content
    public init(_ schedule: AnimationTimelineSchedule, @ViewBuilder content: @escaping (Context) -> Content) {
        self.schedule = schedule; self.content = content
    }
    public func _draw() {
        if !schedule.paused { request(schedule.interval * 1000) }
        content(Context(date: Date()))._draw()
    }
}

public protocol Gesture { func _attach() }

public struct DragGesture: Gesture {
    public struct Value {
        public let startLocation: CGPoint, translation: CGSize
        public var location: CGPoint { CGPoint(x: startLocation.x + translation.width, y: startLocation.y + translation.height) }
        public let time = Date()
    }
    var changed: ((Value) -> Void)?, ended: ((Value) -> Void)?
    let minimum: CGFloat
    public init(minimumDistance: CGFloat = 10) { minimum = minimumDistance }
    public func onChanged(_ action: @escaping (Value) -> Void) -> Self { var g = self; g.changed = action; return g }
    public func onEnded(_ action: @escaping (Value) -> Void) -> Self { var g = self; g.ended = action; return g }
    public func _attach() {
        listen("drag", gesture: true) { phase, x, y in
            let value = Value(startLocation: gestureOrigin, translation: CGSize(width: x, height: y))
            (phase == 1 ? changed : ended)?(value)
        }
        numbers(11, minimum, 0, 0, 0)
    }
}

extension Angle {
    public var degrees: Double { radians * 180 / .pi }
    public static let zero = Angle.radians(0)
    public init(degrees: Double) { self = .degrees(degrees) }
}

public struct TransformGesture<Output>: Gesture {
    public typealias Value = Output
    private let role: String, minimum: Double, convert: (Double, Double) -> Value
    private var changed: ((Value) -> Void)?, ended: ((Value) -> Void)?
    public init(minimumScaleDelta: CGFloat = 0.01) where Output == CGFloat {
        role = "pinch"; minimum = minimumScaleDelta; convert = { scale, _ in CGFloat(scale) }
    }
    public init(minimumAngleDelta: Angle = .degrees(1)) where Output == Angle {
        role = "rotation"; minimum = minimumAngleDelta.radians; convert = { angle, _ in .radians(angle) }
    }
    public init(minimumScaleDelta: CGFloat = 0.01) where Output == MagnifyValue {
        role = "pinch"; minimum = minimumScaleDelta
        convert = { MagnifyValue(magnification: $0, velocity: $1) }
    }
    public init(minimumAngleDelta: Angle = .degrees(1)) where Output == RotateValue {
        role = "rotation"; minimum = minimumAngleDelta.radians
        convert = { RotateValue(rotation: .radians($0), velocity: .radians($1)) }
    }
    public func onChanged(_ action: @escaping (Value) -> Void) -> Self { var g = self; g.changed = action; return g }
    public func onEnded(_ action: @escaping (Value) -> Void) -> Self { var g = self; g.ended = action; return g }
    public func _attach() {
        listen(role, gesture: true) { phase, value, velocity in
            (phase == 1 ? changed : ended)?(convert(value, velocity))
        }
        numbers(11, minimum, 0, 0, 0)
    }
}

public struct MagnifyValue {
    public let magnification, velocity: CGFloat
    public let startAnchor = UnitPoint(x: gestureOrigin.x, y: gestureOrigin.y)
    public let time = Date()
}
public struct RotateValue {
    public let rotation, velocity: Angle
    public let startAnchor = UnitPoint(x: gestureOrigin.x, y: gestureOrigin.y)
    public let time = Date()
}
public typealias MagnificationGesture = TransformGesture<CGFloat>
public typealias RotationGesture = TransformGesture<Angle>
public typealias MagnifyGesture = TransformGesture<MagnifyValue>
public typealias RotateGesture = TransformGesture<RotateValue>

public struct TapGesture: Gesture {
    let count: Int
    private var ended: ((()) -> Void)?
    public init(count: Int = 1) { self.count = count }
    public func onEnded(_ action: @escaping (()) -> Void) -> Self { var g = self; g.ended = action; return g }
    public func _attach() {
        listen("button", gesture: true) { _,_,_ in ended?(()) }
        numbers(11, 10, Double(count), 0, 0)
    }
}

public struct LongPressGesture: Gesture {
    let duration: Double, distance: CGFloat
    fileprivate var pressing: ((Bool) -> Void)?
    private var ended: ((Bool) -> Void)?
    public init(minimumDuration: Double = 0.5, maximumDistance: CGFloat = 10) {
        duration = minimumDuration; distance = maximumDistance
    }
    public func onChanged(_ action: @escaping (Bool) -> Void) -> Self { var g = self; g.pressing = action; return g }
    public func onEnded(_ action: @escaping (Bool) -> Void) -> Self { var g = self; g.ended = action; return g }
    public func _attach() {
        listen("hold", gesture: true) { phase,_,_ in
            if phase == 2 { ended?(true) } else { pressing?(phase == 1) }
        }
        numbers(11, distance, 0, duration, 0)
    }
}

public struct SimultaneousGesture<First: Gesture, Second: Gesture>: Gesture {
    let first: First, second: Second
    public init(_ first: First, _ second: Second) { self.first = first; self.second = second }
    public func _attach() { scoped("first", first._attach); scoped("second", second._attach) }
}
extension Gesture {
    public func simultaneously<Other: Gesture>(with other: Other) -> SimultaneousGesture<Self, Other> {
        SimultaneousGesture(self, other)
    }
}

extension View {
    public func gesture<G: Gesture>(_ gesture: G) -> some View {
        AnyView { scoped("gesture") { node(0) { gesture._attach(); self._draw() } } }
    }
    public func simultaneousGesture<G: Gesture>(_ gesture: G) -> some View {
        AnyView { scoped("simultaneous") { node(0) { numbers(33, 1, 0, 0, 0); gesture._attach(); self._draw() } } }
    }
    public func onTapGesture(count: Int = 1, perform action: @escaping () -> Void) -> some View {
        gesture(TapGesture(count: count).onEnded { _ in action() })
    }
    public func onLongPressGesture(minimumDuration: Double = 0.5, maximumDistance: CGFloat = 10,
                                   pressing: ((Bool) -> Void)? = nil, perform action: @escaping () -> Void) -> some View {
        var press = LongPressGesture(minimumDuration: minimumDuration, maximumDistance: maximumDistance)
        press.pressing = pressing
        return gesture(press.onEnded { _ in action() })
    }
}
