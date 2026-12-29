@_exported import Foundation
@_exported import Observation

@freestanding(declaration, names: named(_swiftPreview))
public macro Preview(_ name: String? = nil, @ViewBuilder body: () -> any View) =
    #externalMacro(module: "PreviewMacros", type: "PreviewMacro")

@attached(peer)
public macro Previewable() = #externalMacro(module: "PreviewMacros", type: "PreviewableMacro")

public func _mountPreview<Content: View>(@ViewBuilder _ content: () -> Content) {
    root = content()._draw
}

// The host borrows Swift's UTF-8 buffer only for the duration of the call.
@_silgen_name("preview_begin") private func begin(_ kind: Int32)
@_silgen_name("preview_end") private func end()
@_silgen_name("preview_string") private func string(_ field: Int32, _ bytes: UnsafePointer<UInt8>?, _ count: Int)
@_silgen_name("preview_numbers") func numbers(_ field: Int32, _ a: Double, _ b: Double, _ c: Double, _ d: Double)
@_silgen_name("preview_request") func request(_ delay: Double)

func attribute(_ field: Int32, _ value: String) {
    var copy = value
    copy.withUTF8 { string(field, $0.baseAddress, $0.count) }
}

// Only direct children of a list or section are rows. Builders and ForEach
// do not emit layout nodes, so they stay transparent here too.
enum ListContext { case none, rows, row }
var listContext = ListContext.none
func node(_ kind: Int32, _ draw: () -> Void) {
    let row = listContext == .rows
    if row {
        listContext = .row
        begin(0)
        numbers(2, 0, -1, 0, 0)
        numbers(4, 16, 12, 16, 12)
        numbers(15, .infinity, -1, 0, 0)
        attribute(4, "row")
    }
    begin(kind)
    draw()
    end()
    if row { end(); listContext = .rows }
}

private var root: (() -> Void)?
private var handlers: [Int32: (Int32, Double, Double) -> Void] = [:]
private var storage: [String: Any] = [:]
private var visited = Set<String>()
private(set) var path = ""
var proposed = CGSize.zero
var viewport = CGSize.zero
private var afterRender: [() -> Void] = []
private(set) var edited = ""
private var presentation: (() -> Void)?

// A sheet can be attached to a single button. Render it at the root after
// its presenter, outside the parent's layout, hit targets and navigation.
func present(_ draw: @escaping () -> Void) {
    let owner = path
    presentation = { scoped("sheet:\(owner)", draw) }
}

func scoped(_ key: String, _ draw: () -> Void) {
    let previous = path
    path += "/\(key.utf8.count):\(key)"
    draw()
    path = previous
}

// A covered page keeps its state, but its tasks stop and it has no targets.
func retainPage() {
    for (key, value) in storage where key.hasPrefix(path + "/") && (value is PersistentState || value is ObservableObject) {
        visited.insert(key)
    }
}

func propose(_ width: CGFloat?, _ height: CGFloat?, _ draw: () -> Void) {
    let previous = proposed
    proposed = CGSize(width: width ?? proposed.width, height: height ?? proposed.height)
    draw()
    proposed = previous
}

// A drag or press can outlive the current display list. Reserve negative
// handles for gestures so a new control can't take over a pending release.
private var nextGesture: Int32 = 0

func registerHandler(_ action: @escaping (Int32, Double, Double) -> Void) -> Int32 {
    let id = Int32(handlers.count + 1)
    handlers[id] = action
    return id
}

func listen(_ role: String, gesture: Bool = false, _ action: @escaping (Int32, Double, Double) -> Void) {
    let id: Int32
    if gesture {
        if let previous: Int32 = remembered(role) { id = previous }
        else { nextGesture -= 1; id = nextGesture }
        remember(role, id)
        handlers[id] = action
    } else { id = registerHandler(action) }
    numbers(1, Double(id), 0, 0, 0)
    attribute(1, role)
}

private(set) var gestureOrigin = CGPoint.zero

@_cdecl("preview_event")
public func event(_ id: Int32, _ phase: Int32, _ x: Double, _ y: Double, _ startX: Double, _ startY: Double) {
    gestureOrigin = CGPoint(x: startX, y: startY)
    handlers[id]?(phase, x, y)
}

@_cdecl("preview_input")
public func input(_ id: Int32, _ scalar: UInt32) {
    if scalar == UInt32.max {
        handlers[id]?(0, 0, 0)
        edited = ""
    } else if let value = Unicode.Scalar(scalar) {
        edited.unicodeScalars.append(value)
    }
}

// A frame may be triggered by a timer or input before its observed data
// changes. Invalidate the previous one-shot subscription before resubscribing.
@Observable private final class RenderPass { var generation = 0 }
private let pass = RenderPass()

@_cdecl("preview_frame")
public func renderFrame(_ width: Double, _ height: Double, _ safeWidth: Double, _ safeHeight: Double, _ dark: Int32, _ timestamp: Double, _ typeSize: Int32) {
    beginAnimations(timestamp)
    viewport = CGSize(width: width, height: height)
    proposed = CGSize(width: safeWidth, height: safeHeight)
    currentEnvironment.colorScheme = dark == 0 ? .light : .dark
    currentEnvironment.dynamicTypeSize = DynamicTypeSize(rawValue: Int(typeSize)) ?? .large
    handlers.removeAll(keepingCapacity: true)
    visited.removeAll(keepingCapacity: true)
    pass.generation &+= 1
    let generation = pass.generation
    withObservationTracking(options: [.didSet]) {
        _ = pass.generation
        root?()
        while let draw = presentation {
            presentation = nil
            handlers.removeAll(keepingCapacity: true)
            numbers(27, 0, 0, 0, 0)
            draw()
        }
    } onChange: { _ in
        if pass.generation == generation { request(0) }
    }
    finishTransitions()
    if !afterRender.isEmpty {
        for action in afterRender { action() }
        afterRender.removeAll()
    }
}

// Matched views use their final Blood layout before the frame's state expires.
@_cdecl("preview_finish")
public func finishFrame() -> Int32 {
    storage = storage.filter { visited.contains($0.key) }
    return animating ? 1 : 0
}

func remembered<Value>(_ key: String) -> Value? { storage[path + "@" + key] as? Value }

@discardableResult func remember<Value>(_ key: String, _ value: Value) -> Value? {
    let name = path + "@" + key
    visited.insert(name)
    return storage.updateValue(value, forKey: name) as? Value
}

protocol DynamicState { func mount(_ key: String) }
private protocol PersistentState { var encoded: Data? { get } }
private var restored: [String: Data] = [:]

// The host keeps value data only. No pointers, task handles or executable
// closures may cross from one Swift heap to the next.
@_silgen_name("preview_save") private func save(_ bytes: UnsafePointer<UInt8>?, _ count: Int)
@_silgen_name("preview_read") private func readState(_ bytes: UnsafeMutablePointer<UInt8>?)

@_cdecl("preview_snapshot")
public func snapshotState() -> Int32 {
    let cells = storage.compactMapValues { $0 as? PersistentState }
    let values = cells.compactMapValues(\.encoded)
    // Inactive tabs may not have mounted yet after an earlier restoration.
    let all = restored.merging(values) { _, current in current }
    guard let data = try? JSONEncoder().encode(all) else { return -1 }
    data.withUnsafeBytes { save($0.bindMemory(to: UInt8.self).baseAddress, $0.count) }
    return Int32(cells.count - values.count)
}

@_cdecl("preview_restore")
public func restoreState(_ size: Int) {
    var data = Data(count: size)
    data.withUnsafeMutableBytes { readState($0.bindMemory(to: UInt8.self).baseAddress) }
    restored = (try? JSONDecoder().decode([String: Data].self, from: data)) ?? [:]
}

private final class ViewTask<ID: Equatable> {
    let id: ID
    let work: Task<Void, Never>
    init(id: ID, action: @escaping () async -> Void) {
        self.id = id
        work = Task { await action() }
    }
    deinit { work.cancel() }
}

@propertyWrapper public final class State<Value>: DynamicState {
    private final class Cell: PersistentState {
        var value: Value
        init(_ value: Value) { self.value = value }
        var encoded: Data? {
            guard let value = value as? any Codable else { return nil }
            return try? JSONEncoder().encode(value)
        }
    }
    private var cell: Cell
    public init(wrappedValue: Value) { cell = Cell(wrappedValue) }
    public init(initialValue: Value) { cell = Cell(initialValue) }
    public init() where Value: ExpressibleByNilLiteral { cell = Cell(nil) }
    public var wrappedValue: Value {
        get { cell.value }
        set { cell.value = newValue; request(0) }
    }
    public var projectedValue: Binding<Value> {
        Binding(get: { self.wrappedValue }, set: { self.wrappedValue = $0 })
    }
    func mount(_ key: String) {
        let key = key + ":" + String(reflecting: Value.self)
        visited.insert(key)
        if let previous = storage[key] as? Cell { cell = previous }
        else {
            if let data = restored.removeValue(forKey: key), let type = Value.self as? any Decodable.Type,
               let decoded = try? JSONDecoder().decode(type, from: data), let value = decoded as? Value {
                cell.value = value
            }
            storage[key] = cell
        }
    }
}

public protocol ObservableObject: AnyObject {}

@propertyWrapper public final class Published<Value>: DynamicState {
    private let value: State<Value>
    public init(wrappedValue: Value) { value = State(wrappedValue: wrappedValue) }
    public var wrappedValue: Value {
        get { value.wrappedValue }
        set { value.wrappedValue = newValue }
    }
    func mount(_ key: String) { value.mount(key) }
}

@propertyWrapper public struct ObservedObject<ObjectType: ObservableObject> {
    public var wrappedValue: ObjectType
    public init(wrappedValue: ObjectType) { self.wrappedValue = wrappedValue }
    @dynamicMemberLookup public struct Wrapper {
        let object: ObjectType
        public subscript<Value>(dynamicMember key: ReferenceWritableKeyPath<ObjectType, Value>) -> Binding<Value> {
            Binding(get: { object[keyPath: key] }, set: { object[keyPath: key] = $0; request(0) })
        }
    }
    public var projectedValue: Wrapper { Wrapper(object: wrappedValue) }
}

@propertyWrapper public final class StateObject<ObjectType: ObservableObject>: DynamicState {
    private let make: () -> ObjectType
    private lazy var object = make()
    public init(wrappedValue: @autoclosure @escaping () -> ObjectType) { make = wrappedValue }
    public var wrappedValue: ObjectType { object }
    public var projectedValue: ObservedObject<ObjectType>.Wrapper { .init(object: object) }
    func mount(_ key: String) {
        let key = key + ":" + String(reflecting: ObjectType.self)
        visited.insert(key)
        if let previous = storage[key] as? ObjectType { object = previous }
        else { storage[key] = object }
        for field in Mirror(reflecting: object).children {
            if let name = field.label { (field.value as? DynamicState)?.mount(key + "." + name) }
        }
    }
}

@dynamicMemberLookup @propertyWrapper public struct Bindable<Value: AnyObject & Observable> {
    public var wrappedValue: Value
    public init(wrappedValue: Value) { self.wrappedValue = wrappedValue }
    public init(_ value: Value) { wrappedValue = value }
    public var projectedValue: Self { self }
    public subscript<Member>(dynamicMember key: ReferenceWritableKeyPath<Value, Member>) -> Binding<Member> {
        Binding(get: { wrappedValue[keyPath: key] }, set: { wrappedValue[keyPath: key] = $0 })
    }
}

@dynamicMemberLookup @propertyWrapper public struct Binding<Value> {
    private let read: () -> Value
    private let write: (Value) -> Void
    public init(get: @escaping () -> Value, set: @escaping (Value) -> Void) { read = get; write = set }
    public var wrappedValue: Value { get { read() } nonmutating set { write(newValue) } }
    public var projectedValue: Self { self }
    public subscript<Member>(dynamicMember key: WritableKeyPath<Value, Member>) -> Binding<Member> {
        Binding<Member>(get: { wrappedValue[keyPath: key] }, set: { wrappedValue[keyPath: key] = $0 })
    }
    public static func constant(_ value: Value) -> Self { Self(get: { value }, set: { _ in }) }
}

public protocol View {
    associatedtype Body: View
    @ViewBuilder var body: Body { get }
    func _draw()
}

extension View {
    public func _draw() {
        scoped(String(reflecting: Self.self)) {
            for (index, field) in Mirror(reflecting: self).children.enumerated() {
                (field.value as? DynamicState)?.mount("\(path)#\(field.label ?? String(index))")
            }
            body._draw()
        }
    }
    public func task(_ action: @escaping () async -> Void) -> some View {
        task(id: true, action)
    }
    public func task<ID: Equatable>(id: ID, _ action: @escaping () async -> Void) -> some View {
        AnyView {
            scoped("task") {
                visited.insert(path)
                if (storage[path] as? ViewTask<ID>)?.id != id {
                    storage[path] = ViewTask(id: id, action: action)
                }
                self._draw()
            }
        }
    }
    public func onAppear(perform action: @escaping () -> Void) -> some View {
        AnyView {
            scoped("appear") {
                visited.insert(path)
                if storage[path] == nil { storage[path] = true; afterRender.append { action(); request(0) } }
                self._draw()
            }
        }
    }
    public func onChange<Value: Equatable>(of value: Value, _ action: @escaping (Value, Value) -> Void) -> some View {
        AnyView {
            scoped("change") {
                if let previous = remember("value", value), previous != value {
                    afterRender.append { action(previous, value) }
                }
                self._draw()
            }
        }
    }
}

public protocol Primitive: View where Body == Never {}
extension Primitive { public var body: Never { fatalError("Primitive has no body") } }
extension Never: View {
    public typealias Body = Never
    public var body: Never { fatalError() }
    public func _draw() {}
}

public struct AnyView: Primitive {
    private let draw: () -> Void
    let source: (any View)?
    init(_ draw: @escaping () -> Void) { self.draw = draw; source = nil }
    public init<V: View>(_ view: V) { draw = view._draw; source = view }
    public func _draw() { draw() }
}

// Container builders need individual elements for tags, tabs and grid cells.
// Ordinary stacks still draw the sequence directly with stable positional IDs.
protocol ViewChildren { var children: [AnyView] { get } }
func viewChildren<V: View>(_ view: V) -> [AnyView] {
    if let group = view as? ViewChildren { return group.children }
    if let erased = view as? AnyView {
        if let source = erased.source { return viewChildren(source) }
        return [erased]
    }
    return [AnyView(view)]
}
private struct Siblings: Primitive, ViewChildren {
    let views: [any View]
    var children: [AnyView] { views.flatMap { viewChildren($0) } }
    func _draw() {
        for (i, view) in views.enumerated() { scoped(String(i)) { view._draw() } }
    }
}
extension Group: ViewChildren { var children: [AnyView] { viewChildren(content) } }
extension ForEach: ViewChildren {
    var children: [AnyView] { data.flatMap { viewChildren(content($0)) } }
}

public struct EmptyView: Primitive {
    public init() {}
    public func _draw() {}
}

@resultBuilder public enum ViewBuilder {
    public static func buildBlock<V: View>(_ view: V) -> V { view }
    public static func buildBlock(_ views: any View...) -> AnyView {
        AnyView(Siblings(views: views))
    }
    public static func buildOptional(_ view: (any View)?) -> AnyView { AnyView(Siblings(views: view.map { [$0] } ?? [])) }
    public static func buildEither<V: View>(first: V) -> AnyView { AnyView { scoped("then", first._draw) } }
    public static func buildEither<V: View>(second: V) -> AnyView { AnyView { scoped("else", second._draw) } }
}

public protocol Scene { func _draw() }
public struct WindowGroup<Content: View>: Scene {
    let content: () -> Content
    public init(_ title: String = "", @ViewBuilder content: @escaping () -> Content) { self.content = content }
    public func _draw() { content()._draw() }
}
public protocol App {
    associatedtype Body: Scene
    init()
    var body: Body { get }
}
extension App {
    public static func main() {
        let app = Self()
        root = {
            for field in Mirror(reflecting: app).children {
                if let name = field.label { (field.value as? DynamicState)?.mount("App#" + name) }
            }
            app.body._draw()
        }
    }
}

public struct GeometryProxy { public let size: CGSize }
public struct GeometryReader<Content: View>: Primitive {
    let content: (GeometryProxy) -> Content
    public init(@ViewBuilder content: @escaping (GeometryProxy) -> Content) { self.content = content }
    public func _draw() {
        node(3) {
            numbers(2, 0, -1, -1, 0)
            numbers(3, proposed.width, proposed.height, 0, 0)
            content(GeometryProxy(size: proposed))._draw()
        }
    }
}
