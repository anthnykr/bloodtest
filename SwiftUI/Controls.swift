import Foundation

public enum ContentMode { case fit, fill }
public struct Image: Primitive {
    let name: String
    private let symbol: Bool
    private var flexible = false
    private var mode: ContentMode?
    public init(systemName: String) { name = systemName; symbol = true }
    public init(_ name: String) { self.name = name; symbol = false }
    public func resizable() -> Image { var copy = self; copy.flexible = true; return copy }
    public func aspectRatio(contentMode: ContentMode) -> Image { var copy = self; copy.mode = contentMode; return copy }
    public func scaledToFit() -> Image { aspectRatio(contentMode: .fit) }
    public func scaledToFill() -> Image { aspectRatio(contentMode: .fill) }
    public func _draw() {
        node(12) {
            attribute(symbol ? 10 : 11, name)
            if let mode { numbers(28, mode == .fit ? 1 : 2, 0, 0, 0) }
            if flexible { numbers(15, .infinity, .infinity, 0, 0) }
        }
    }
}

public struct Label: View {
    let title: String, symbol: String
    public init(_ title: String, systemImage: String) { self.title = title; symbol = systemImage }
    public var body: some View { HStack(spacing: 10) { Image(systemName: symbol); Text(title) } }
}

public struct Divider: View {
    public init() {}
    public var body: some View { Color("separator").frame(height: 0.5) }
}

public struct LabeledContent<Content: View>: View {
    let title: String, content: Content
    public init(_ title: String, @ViewBuilder content: () -> Content) {
        self.title = title; self.content = content()
    }
    public init(_ title: String, value: String) where Content == Text { self.init(title) { Text(value) } }
    public var body: some View { HStack { Text(title); Spacer(); content.foregroundStyle(.secondary) } }
}

public struct Stepper<Value: Strideable>: View {
    let title: String, value: Binding<Value>, bounds: ClosedRange<Value>?, step: Value.Stride
    public init(_ title: String, value: Binding<Value>, in bounds: ClosedRange<Value>? = nil, step: Value.Stride = 1) {
        self.title = title; self.value = value; self.bounds = bounds; self.step = step
    }
    public var body: some View {
        HStack(spacing: 6) {
            Text(title)
            Spacer()
            adjust("minus", "Decrement", -step)
            adjust("plus", "Increment", step)
        }
    }
    private func adjust(_ symbol: String, _ label: String, _ delta: Value.Stride) -> some View {
        let allowed = bounds.map { range in
            delta < 0 ? range.lowerBound.distance(to: value.wrappedValue) >= -delta
                      : value.wrappedValue.distance(to: range.upperBound) >= delta
        } ?? true
        return Button { value.wrappedValue = value.wrappedValue.advanced(by: delta) } label: {
            Image(systemName: symbol).frame(width: 40, height: 32).background(Color("field")).cornerRadius(9)
        }.buttonStyle(.plain).disabled(!allowed).accessibilityLabel("\(label) \(title)")
    }
}

public struct ProgressView: Primitive {
    let ratio: Double
    public init<V: BinaryFloatingPoint>(value: V, total: V = 1) {
        ratio = total > 0 ? min(1, max(0, Double(value / total))) : 0
    }
    public func _draw() { node(13) { numbers(26, min(1, max(0, animated(ratio, "progress"))), 0, 0, 0) } }
}
