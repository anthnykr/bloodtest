import Foundation

// Keep the page and its metadata together without drawing inactive content.
private struct Choice: Primitive {
    let view: AnyView
    var tag: AnyHashable?
    var tab: AnyView?
    func _draw() { view._draw() }
}

extension View {
    public func tag<Value: Hashable>(_ tag: Value, includeOptional: Bool = true) -> some View {
        var item = self as? Choice ?? Choice(view: AnyView(self))
        item.tag = AnyHashable(tag)
        return item
    }
    public func tabItem<Label: View>(@ViewBuilder _ label: () -> Label) -> some View {
        var item = self as? Choice ?? Choice(view: AnyView(self))
        item.tab = AnyView(label())
        return item
    }
}

private protocol ImplicitTags { var tags: [AnyHashable] { get } }
extension ForEach: ImplicitTags {
    fileprivate var tags: [AnyHashable] { data.map { $0[keyPath: key] } }
}

private func choices<Content: View>(_ content: Content) -> [Choice] {
    let implicit = (content as? ImplicitTags)?.tags ?? []
    return viewChildren(content).enumerated().map { index, child in
        var item = child.source as? Choice ?? Choice(view: child)
        if item.tag == nil { item.tag = implicit.indices.contains(index) ? implicit[index] : AnyHashable(index) }
        return item
    }
}

private struct ChoiceButton<Label: View>: Primitive {
    let selected: Bool, action: () -> Void
    @ViewBuilder let label: () -> Label
    func _draw() {
        node(6) {
            listen("button") { _,_,_ in action() }
            numbers(10, selected ? 1 : 0, 0, 0, 0)
            label()._draw()
        }
    }
}

public struct TabView<SelectionValue: Hashable, Content: View>: View {
    private let selection: Binding<SelectionValue>?, content: Content
    @State private var index = 0
    public init(@ViewBuilder content: () -> Content) where SelectionValue == Int {
        selection = nil; self.content = content()
    }
    public init(selection: Binding<SelectionValue>, @ViewBuilder content: () -> Content) {
        self.selection = selection; self.content = content()
    }
    public var body: some View {
        let items = choices(content)
        let selected = selection.flatMap { binding in
            items.firstIndex { $0.tag?.base as? SelectionValue == binding.wrappedValue }
        } ?? (items.indices.contains(index) ? index : 0)
        VStack(spacing: 0) {
            AnyView {
                for i in items.indices {
                    scoped("tab:\(String(reflecting: items[i].tag))") {
                        if i == selected {
                            propose(nil, max(0, proposed.height - 59)) { items[i]._draw() }
                        } else { retainPage() }
                    }
                }
            }.frame(maxWidth: .infinity, maxHeight: .infinity)
            HStack(spacing: 0) {
                ForEach(items.indices, id: \.self) { i in
                    ChoiceButton(selected: i == selected, action: {
                        if let value = items[i].tag?.base as? SelectionValue { selection?.wrappedValue = value }
                        index = i
                    }) {
                        VStack(spacing: 3) {
                            if let tab = items[i].tab, let label = viewChildren(tab).first?.source as? Label {
                                Image(systemName: label.symbol).font(.title3)
                                Text(label.title)
                            } else if let tab = items[i].tab { tab }
                            else { Text("\(i + 1)") }
                        }.font(.caption).lineLimit(1).frame(maxWidth: .infinity).frame(height: 58)
                            .foregroundStyle(i == selected ? .accentColor : .secondary)
                            .background((i == selected ? Color.gray.opacity(0.15) : Color.clear), in: Capsule())
                    }
                }
            }.buttonStyle(.plain).glassEffect().padding(.horizontal, 12)
        }
    }
}

public protocol PickerStyle {}
public struct DefaultPickerStyle: PickerStyle { public init() {} }
public struct MenuPickerStyle: PickerStyle { public init() {} }
public struct InlinePickerStyle: PickerStyle { public init() {} }
public struct SegmentedPickerStyle: PickerStyle { public init() {} }
extension PickerStyle where Self == DefaultPickerStyle { public static var automatic: Self { Self() } }
extension PickerStyle where Self == MenuPickerStyle { public static var menu: Self { Self() } }
extension PickerStyle where Self == InlinePickerStyle { public static var inline: Self { Self() } }
extension PickerStyle where Self == SegmentedPickerStyle { public static var segmented: Self { Self() } }
private var currentPickerStyle: any PickerStyle = .automatic
extension View {
    public func pickerStyle<Style: PickerStyle>(_ style: Style) -> some View {
        AnyView {
            let previous = currentPickerStyle
            defer { currentPickerStyle = previous }
            currentPickerStyle = style
            self._draw()
        }
    }
}

public struct Picker<Label: View, SelectionValue: Hashable, Content: View>: View {
    private let label: Label, selection: Binding<SelectionValue>, content: Content
    public init(selection: Binding<SelectionValue>, @ViewBuilder content: () -> Content, @ViewBuilder label: () -> Label) {
        self.selection = selection; self.content = content(); self.label = label()
    }
    @_disfavoredOverload
    public init(_ title: String, selection: Binding<SelectionValue>, @ViewBuilder content: () -> Content) where Label == Text {
        self.init(selection: selection, content: content) { Text(title) }
    }
    // Keep the original IDs for a single ForEach before builder erasure.
    public init<Data, Row>(_ title: String, selection: Binding<SelectionValue>,
        content: () -> ForEach<Data, SelectionValue, Row>) where Label == Text, Content == ForEach<Data, SelectionValue, Row> {
        self.label = Text(title); self.selection = selection; self.content = content()
    }
    public var body: some View {
        let items = choices(content)
        let selected = items.firstIndex { $0.tag?.base as? SelectionValue == selection.wrappedValue }
        let select: (Int) -> Void = { i in
            if let value = items[i].tag?.base as? SelectionValue { selection.wrappedValue = value }
        }
        let options = ForEach(items.indices, id: \.self) { i in
            Button { select(i) } label: {
                HStack {
                    items[i]
                    Spacer()
                    if i == selected { Image(systemName: "checkmark").foregroundStyle(.accentColor) }
                }
            }
        }
        if currentPickerStyle is SegmentedPickerStyle {
            HStack(spacing: 2) {
                ForEach(items.indices, id: \.self) { i in
                    ChoiceButton(selected: selected == i, action: { select(i) }) {
                        items[i].font(.footnote.weight(selected == i ? .semibold : .regular)).lineLimit(1)
                            .frame(maxWidth: .infinity).frame(height: 30)
                            .background(selected == i ? Color("row") : .clear).cornerRadius(7)
                    }
                }
            }.padding(2).background(Color("field")).cornerRadius(9).buttonStyle(.plain)
        } else if currentPickerStyle is InlinePickerStyle {
            VStack(alignment: .leading, spacing: 12) { label.font(.headline); options }.buttonStyle(.plain)
        } else {
            Menu { options } label: {
                HStack {
                    label.foregroundStyle(.primary)
                    Spacer()
                    if let selected { items[selected] }
                    Image(systemName: "chevron.down").font(.footnote)
                }
            }.accessibilityLabel((label as? Text)?.value ?? "")
        }
    }
}
