import Foundation

@propertyWrapper public struct FocusState<Value: Hashable>: DynamicState {
    public typealias Binding = SwiftUI.Binding<Value>
    private let state: State<Value>
    public init() where Value == Bool { state = State(wrappedValue: false) }
    public init<Wrapped>() where Value == Wrapped? { state = State(wrappedValue: nil) }
    public var wrappedValue: Value {
        get { state.wrappedValue }
        nonmutating set { state.wrappedValue = newValue }
    }
    public var projectedValue: Binding { state.projectedValue }
    func mount(_ key: String) { state.mount(key) }
}

extension View {
    private func focus<Value: Equatable>(_ binding: Binding<Value>, _ active: Value, _ inactive: Value) -> some View {
        AnyView {
            node(0) {
                let id = registerHandler { phase, _, _ in
                    // A blur can follow an explicit transfer to another field.
                    if phase == 1 { binding.wrappedValue = active }
                    else if binding.wrappedValue == active { binding.wrappedValue = inactive }
                }
                numbers(71, binding.wrappedValue == active ? 1 : 0, 0, 0, 0)
                numbers(72, Double(id), 0, 0, 0)
                self._draw()
            }
        }
    }
    public func focused(_ binding: FocusState<Bool>.Binding) -> some View {
        focus(binding, true, false)
    }
    public func focused<Value: Hashable>(_ binding: FocusState<Value?>.Binding, equals value: Value) -> some View {
        focus(binding, value, nil)
    }
    public func onSubmit(_ action: @escaping () -> Void) -> some View {
        AnyView {
            node(0) {
                let id = registerHandler { _, _, _ in action() }
                numbers(73, Double(id), 0, 0, 0)
                self._draw()
            }
        }
    }
}

private func drawField(_ type: String, _ title: String?, _ text: Binding<String>,
                       editing: ((Bool) -> Void)? = nil, commit: (() -> Void)? = nil) {
    node(8) {
        attribute(70, type)
        attribute(0, text.wrappedValue)
        if let title, !title.isEmpty { attribute(2, title) }
        if type == "textarea" { numbers(15, -1, .infinity, 0, 0) }
        if let commit {
            let id = registerHandler { _, _, _ in commit() }
            numbers(73, Double(id), 0, 0, 0)
        }
        listen("textbox") { phase, _, _ in
            if phase == 0 { text.wrappedValue = edited }
            else { editing?(phase == 1) }
        }
    }
}

public struct TextField: Primitive {
    let title: String, text: Binding<String>, axis: Axis
    let editing: ((Bool) -> Void)?, commit: (() -> Void)?
    public init(_ title: String, text: Binding<String>, axis: Axis = .horizontal,
                onEditingChanged: ((Bool) -> Void)? = nil, onCommit: (() -> Void)? = nil) {
        self.title = title; self.text = text; self.axis = axis
        editing = onEditingChanged; commit = onCommit
    }
    public func _draw() {
        drawField(axis == .vertical ? "textarea" : "text", title, text, editing: editing, commit: commit)
    }
}

public struct SecureField: Primitive {
    let title: String, text: Binding<String>, commit: (() -> Void)?
    public init(_ title: String, text: Binding<String>, onCommit: (() -> Void)? = nil) {
        self.title = title; self.text = text; commit = onCommit
    }
    public func _draw() { drawField("password", title.isEmpty ? "SecureField" : title, text, commit: commit) }
}

public struct TextEditor: Primitive {
    let text: Binding<String>
    public init(text: Binding<String>) { self.text = text }
    public func _draw() { drawField("textarea", nil, text) }
}

public struct Slider<Value: BinaryFloatingPoint>: Primitive {
    let value: Binding<Value>, bounds: ClosedRange<Value>, step: Value
    let editing: (Bool) -> Void
    private var title: String?
    public init(value: Binding<Value>, in bounds: ClosedRange<Value> = 0...1, step: Value = 0,
                onEditingChanged: @escaping (Bool) -> Void = { _ in }) {
        self.value = value; self.bounds = bounds; self.step = step; editing = onEditingChanged
    }
    public init(value: Binding<Value>, in bounds: ClosedRange<Value> = 0...1, step: Value = 0,
                @ViewBuilder label: () -> Text, onEditingChanged: @escaping (Bool) -> Void = { _ in }) {
        self.init(value: value, in: bounds, step: step, onEditingChanged: onEditingChanged)
        title = label().value
    }
    public func _draw() {
        node(8) {
            attribute(70, "range")
            if let title { attribute(2, title) }
            let current = Double(value.wrappedValue)
            attribute(0, String(current))
            numbers(70, Double(bounds.lowerBound), Double(bounds.upperBound), Double(step), current)
            listen("slider") { phase, x, _ in
                if phase == 0 { value.wrappedValue = Value(x) }
                else { editing(phase == 1) }
            }
        }
    }
}

public struct DatePicker: View {
    public struct Components: OptionSet {
        public let rawValue: Int
        public init(rawValue: Int) { self.rawValue = rawValue }
        public static let date = Self(rawValue: 1), hourAndMinute = Self(rawValue: 2)
    }
    let title: String, selection: Binding<Date>, bounds: ClosedRange<Date>, components: Components
    public init(_ title: String, selection: Binding<Date>, in bounds: ClosedRange<Date> = .distantPast ... .distantFuture,
                displayedComponents: Components = [.date, .hourAndMinute]) {
        self.title = title; self.selection = selection; self.bounds = bounds; components = displayedComponents
    }
    public init(_ title: String, selection: Binding<Date>, in bounds: PartialRangeFrom<Date>,
                displayedComponents: Components = [.date, .hourAndMinute]) {
        self.init(title, selection: selection, in: bounds.lowerBound ... .distantFuture, displayedComponents: displayedComponents)
    }
    public init(_ title: String, selection: Binding<Date>, in bounds: PartialRangeThrough<Date>,
                displayedComponents: Components = [.date, .hourAndMinute]) {
        self.init(title, selection: selection, in: .distantPast ... bounds.upperBound, displayedComponents: displayedComponents)
    }
    public var body: some View {
        HStack {
            if !title.isEmpty { Text(title) }
            AnyView {
                node(8) {
                    let date = selection.wrappedValue
                    // HTML's date and time controls use timezone-free ISO fields. Keep
                    // their calendar in UTC, independent of the browser's timezone.
                    let iso = date.formatted(.iso8601)
                    let type = components == .date ? "date" : components == .hourAndMinute ? "time" : "datetime-local"
                    attribute(70, type)
                    attribute(0, String(type == "time" ? iso.dropFirst(11).prefix(5) : iso.prefix(type == "date" ? 10 : 16)))
                    if !title.isEmpty { attribute(2, title) }
                    numbers(70, bounds.lowerBound.timeIntervalSince1970, bounds.upperBound.timeIntervalSince1970, 0, date.timeIntervalSince1970)
                    listen("date") { _, x, _ in
                        selection.wrappedValue = min(bounds.upperBound, max(bounds.lowerBound, Date(timeIntervalSince1970: x)))
                    }
                }
            }
        }
    }
}
