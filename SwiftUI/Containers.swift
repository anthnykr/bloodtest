import Foundation

public enum ColorScheme { case light, dark }
public struct DismissAction {
    let action: () -> Void
    public func callAsFunction() { action() }
}
public struct EnvironmentValues {
    public var colorScheme: ColorScheme = .light
    public var dynamicTypeSize: DynamicTypeSize = .large
    public internal(set) var dismiss = DismissAction(action: {})
    fileprivate var models: [ObjectIdentifier: AnyObject] = [:]
}
var currentEnvironment = EnvironmentValues()

@propertyWrapper public final class Environment<Value>: DynamicState {
    private let read: (EnvironmentValues) -> Value
    private var value: Value?
    public var wrappedValue: Value { value ?? read(currentEnvironment) }
    public init(_ key: KeyPath<EnvironmentValues, Value>) {
        read = { $0[keyPath: key] }
    }
    public init(_ type: Value.Type) where Value: AnyObject & Observable {
        read = { values in
            guard let model = values.models[ObjectIdentifier(type)] as? Value else {
                fatalError("Missing environment model: \(type)")
            }
            return model
        }
    }
    func mount(_ path: String) { value = read(currentEnvironment) }
}

extension View {
    public func environment<Model: AnyObject & Observable>(_ model: Model) -> some View {
        AnyView {
            let outer = currentEnvironment
            defer { currentEnvironment = outer }
            currentEnvironment.models[ObjectIdentifier(Model.self)] = model
            self._draw()
        }
    }
}

public struct NavigationPath: Equatable {
    fileprivate var values: [AnyHashable] = []
    public init() {}
    public init<S: Sequence>(_ elements: S) where S.Element: Hashable { values = elements.map(AnyHashable.init) }
    public var count: Int { values.count }
    public var isEmpty: Bool { values.isEmpty }
    public mutating func append<V: Hashable>(_ value: V) { values.append(value) }
    public mutating func removeLast(_ k: Int = 1) { values.removeLast(k) }
}

private struct Page {
    let id = UUID()
    var value: AnyHashable?
    var content: (() -> Void)?
    var presented: Binding<Bool>?
    var destinations: [ObjectIdentifier: (Any) -> Void] = [:]

    // A typed path can be restored into a fresh heap. Keep its state keys
    // independent of the per-push UUID used to detect a transition.
    func scope(at index: Int) -> String {
        if index == 0 { return "root" }
        if let value { return "\(index):\(String(reflecting: value.base))" }
        return id.uuidString
    }
}

private final class Navigation {
    var pages = [Page()]
    var depth = 0
    var binding: Binding<[AnyHashable]>?
    var title = "", inline = false, hideBack = false
    var tools: [ToolbarItem] = []
    var values: [AnyHashable] { pages.compactMap(\.value) }

    // Keep common ancestors mounted when a bound path is replaced, including
    // replacements at the same depth. Direct links never write a path element.
    func sync() {
        if let i = pages.firstIndex(where: { $0.presented?.wrappedValue == false }) {
            pages.removeSubrange(i...)
        }
        guard let next = binding?.wrappedValue, next != values else { return }
        var count = 0
        for i in pages.indices.dropFirst() {
            guard count < next.count, next[count] == pages[i].value else {
                pages.removeSubrange(i...)
                break
            }
            count += 1
        }
        pages += next.dropFirst(count).map { Page(value: $0) }
    }
    func back() {
        guard pages.count > 1 else { return }
        let removed = pages.removeLast()
        removed.presented?.wrappedValue = false
        if removed.value != nil { binding?.wrappedValue = values }
        request(0)
    }
    func resolve(_ value: AnyHashable, before index: Int) -> (() -> Void)? {
        let key = ObjectIdentifier(type(of: value.base))
        for page in pages[..<index].reversed() {
            if let show = page.destinations[key] { return { show(value.base) } }
        }
        return nil
    }
}
private var navigation: Navigation?

public struct NavigationStack<Root: View>: View {
    @State private var stack = Navigation()
    private let root: Root
    private var binding: Binding<[AnyHashable]>?
    public init(@ViewBuilder root: () -> Root) { self.root = root() }
    public init(path: Binding<NavigationPath>, @ViewBuilder root: () -> Root) {
        self.root = root()
        binding = path.values
    }
    public init<Value: Hashable>(path: Binding<[Value]>, @ViewBuilder root: () -> Root) {
        self.root = root()
        binding = Binding(get: { path.wrappedValue.map(AnyHashable.init) }, set: { values in
            if let typed = values.map(\.base) as? [Value] { path.wrappedValue = typed }
        })
    }
    public var body: some View {
        AnyView { [stack] in
            let outer = navigation, dismiss = currentEnvironment.dismiss
            defer { navigation = outer; currentEnvironment.dismiss = dismiss; stack.tools.removeAll() }
            navigation = stack
            stack.binding = binding
            stack.sync()
            var depth = stack.pages.count - 1
            var draw = root._draw
            // A pre-filled path may arrive before a descendant has registered
            // its destinations. Mount the nearest known parent to discover them.
            while depth > 0 {
                let page = stack.pages[depth]
                if let show = page.content ?? page.value.flatMap({ stack.resolve($0, before: depth) }) {
                    draw = show
                    break
                }
                depth -= 1
            }
            let page = stack.pages[depth].id
            let previous = remember("visible", page)
            stack.depth = depth
            stack.pages[depth].destinations.removeAll()
            stack.title = ""
            stack.inline = depth > 0
            stack.hideBack = false
            let back = DismissAction { [weak stack] in stack?.back() }
            if depth > 0 { currentEnvironment.dismiss = back }
            for i in 0..<depth { scoped(stack.pages[i].scope(at: i), retainPage) }
            let changed = previous != nil && previous != page
            let parent = transaction
            if changed {
                transaction = .easeOut(duration: 0.22)
                recordTransitionScope(transaction)
            }
            scoped(stack.pages[depth].scope(at: depth)) {
                AnyView {
                    transaction = parent
                    stack.drawPage(draw, back: depth > 0 ? back : nil)
                }.transition(.asymmetric(insertion: .scale(scale: 0.94, anchor: .trailing),
                                         removal: .opacity.combined(with: .scale(scale: 0.94, anchor: .leading))))._draw()
            }
            if depth + 1 < stack.pages.count, let value = stack.pages[depth + 1].value,
               stack.resolve(value, before: depth + 1) != nil {
                request(0)
            }
        }
    }
}

public typealias NavigationView<Content: View> = NavigationStack<Content>
protocol ContextLink {
    func drawLink(hold: LongPressGesture?)
}
public struct NavigationLink<Label: View, Destination: View>: Primitive, ContextLink {
    private let destination: (() -> Page)?, label: Label
    public init(@ViewBuilder destination: @escaping () -> Destination, @ViewBuilder label: () -> Label) {
        self.destination = { Page(content: { destination()._draw() }) }; self.label = label()
    }
    public init(destination: Destination, @ViewBuilder label: () -> Label) {
        self.init(destination: { destination }, label: label)
    }
    public init(_ title: String, @ViewBuilder destination: @escaping () -> Destination) where Label == Text {
        self.init(destination: destination) { Text(title) }
    }
    public init(_ title: String, destination: Destination) where Label == Text {
        self.init(title) { destination }
    }
    public init<Value: Hashable>(value: Value?, @ViewBuilder label: () -> Label) where Destination == Never {
        destination = value.map { value in { Page(value: value) } }; self.label = label()
    }
    public init<Value: Hashable>(_ title: String, value: Value?) where Label == Text, Destination == Never {
        self.init(value: value) { Text(title) }
    }
    public func _draw() { drawLink(hold: nil) }
    func drawLink(hold: LongPressGesture?) {
        let stack = navigation, inList = listContext != .none
        node(0) {
            if let stack, let destination {
                let push = {
                    let page = destination()
                    if let value = page.value, stack.resolve(value, before: stack.pages.count) == nil { return }
                    stack.pages.append(page)
                    if page.value != nil { stack.binding?.wrappedValue = stack.values }
                    request(0)
                }
                if let hold { TapGesture().onEnded { push() }.simultaneously(with: hold)._attach() }
                else { listen("button") { _,_,_ in push() } }
            } else { numbers(18, 1, 0, 0, 0) }
            if inList {
                HStack { label; Spacer(); Image(systemName: "chevron.right").font(.footnote.bold()).foregroundStyle(.secondary) }._draw()
            } else { label.foregroundStyle(.accentColor)._draw() }
        }
    }
}

public enum NavigationBarItem { public enum TitleDisplayMode { case automatic, inline, large } }
extension View {
    public func navigationDestination<Value: Hashable, Content: View>(for type: Value.Type,
        @ViewBuilder destination: @escaping (Value) -> Content) -> some View {
        AnyView {
            if let stack = navigation {
                stack.pages[stack.depth].destinations[ObjectIdentifier(type)] = { value in
                    if let value = value as? Value { destination(value)._draw() }
                }
            }
            self._draw()
        }
    }
    public func navigationDestination<Content: View>(isPresented: Binding<Bool>,
        @ViewBuilder destination: @escaping () -> Content) -> some View {
        AnyView {
            self._draw()
            if let stack = navigation, stack.depth == stack.pages.count - 1, isPresented.wrappedValue {
                stack.pages.append(Page(content: { destination()._draw() }, presented: isPresented))
                request(0)
            }
        }
    }
    public func navigationDestination<Item: Hashable, Content: View>(item: Binding<Item?>,
        @ViewBuilder destination: @escaping (Item) -> Content) -> some View {
        let shown = Binding(get: { item.wrappedValue != nil }, set: { if !$0 { item.wrappedValue = nil } })
        return navigationDestination(isPresented: shown) {
            if let value = item.wrappedValue { destination(value) }
        }
    }
    public func navigationTitle(_ title: String) -> some View {
        AnyView { navigation?.title = title; self._draw() }
    }
    public func navigationTitle(_ title: Text) -> some View { navigationTitle(title.value) }
    public func navigationBarTitleDisplayMode(_ mode: NavigationBarItem.TitleDisplayMode) -> some View {
        AnyView {
            if mode != .automatic { navigation?.inline = mode == .inline }
            self._draw()
        }
    }
    public func navigationBarBackButtonHidden(_ hidesBackButton: Bool = true) -> some View {
        AnyView { navigation?.hideBack = hidesBackButton; self._draw() }
    }
}

public enum ToolbarItemPlacement {
    case automatic, principal, navigation, primaryAction, secondaryAction, cancellationAction
    case confirmationAction, destructiveAction, bottomBar, status, keyboard
    case navigationBarLeading, navigationBarTrailing, topBarLeading, topBarTrailing
    fileprivate var position: Alignment {
        switch self {
        case .navigation, .navigationBarLeading, .topBarLeading, .cancellationAction: return .leading
        case .bottomBar, .status, .keyboard: return .bottom
        case .principal: return .center
        default: return .trailing
        }
    }
}
public struct ToolbarItem: Primitive {
    fileprivate let placement: ToolbarItemPlacement, content: AnyView
    public init<Content: View>(placement: ToolbarItemPlacement = .automatic, @ViewBuilder content: () -> Content) {
        self.placement = placement; self.content = AnyView(content())
    }
    public func _draw() { content._draw() }
}
public typealias ToolbarItemGroup = ToolbarItem
public typealias ToolbarContent = View
public typealias ToolbarContentBuilder = ViewBuilder

private extension Navigation {
    func drawPage(_ content: () -> Void, back: DismissAction?) {
        // Draw descendants first to collect their preferences, then inset
        // the content by the final bar heights before the layout pass.
        node(3) {
            numbers(2, 0, 0, -1, 0)
            numbers(15, .infinity, .infinity, 0, 0)
            var top = false, bottom = false, large = false
            node(0) {
                numbers(15, .infinity, .infinity, 0, 0)
                content()
                bottom = tools.contains { $0.placement.position.y == 1 }
                top = (back != nil && !hideBack) || tools.contains { $0.placement.position.y == 0 }
                large = !inline && !title.isEmpty
                numbers(4, 0, large ? (top ? 104 : 64) : (top || inline ? 50 : 0), 0, bottom ? 50 : 0)
            }
            func items(_ alignment: Alignment) -> some View {
                let group = tools.filter { $0.placement.position.x == alignment.x && $0.placement.position.y == alignment.y }
                return ForEach(group.indices, id: \.self) { group[$0] }
            }
            scoped("bars") {
                VStack(spacing: 0) {
                    if top || inline {
                        ZStack {
                            if tools.contains(where: { $0.placement == .principal }) {
                                items(.center)
                            } else if inline {
                                Text(title).font(.headline).lineLimit(1).padding(.horizontal, 84)
                            }
                            HStack(spacing: 14) {
                                if let back, !hideBack {
                                    Button { back() } label: { Label("Back", systemImage: "chevron.left") }
                                }
                                items(.leading)
                                Spacer()
                                items(.trailing)
                            }.buttonStyle(.glass).padding(.horizontal)
                        }.frame(height: 50)
                    }
                    if large {
                        Text(title).font(.largeTitle.bold()).lineLimit(1).padding(.horizontal, 20)
                            .frame(maxWidth: .infinity, alignment: .leading).frame(height: top ? 54 : 64)
                    }
                    if bottom {
                        Spacer()
                        HStack(spacing: 16) { items(.bottom) }.padding(.horizontal).padding(.vertical, 9).glassEffect()
                            .frame(maxWidth: .infinity).frame(height: 50)
                    }
                }._draw()
            }
        }
    }
}

public enum SearchFieldPlacement {
    public enum DisplayMode { case automatic, always }
    case automatic, toolbar, sidebar, navigationBarDrawer(displayMode: DisplayMode)
    public static var navigationBarDrawer: Self { .navigationBarDrawer(displayMode: .automatic) }
}

extension View {
    public func toolbar<Content: View>(@ViewBuilder content: () -> Content) -> some View {
        let tools = viewChildren(content()).map { child in child.source as? ToolbarItem ?? ToolbarItem { child } }
        return AnyView {
            if let navigation {
                navigation.tools += tools
                self._draw()
            } else {
                let bar = Navigation()
                bar.tools = tools
                bar.drawPage(self._draw, back: nil)
            }
        }
    }
    public func searchable(text: Binding<String>, placement: SearchFieldPlacement = .automatic, prompt: String = "Search") -> some View {
        VStack(spacing: 0) {
            HStack {
                Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                TextField(prompt, text: text)
                if !text.wrappedValue.isEmpty {
                    Button { text.wrappedValue = "" } label: { Image(systemName: "xmark") }.accessibilityLabel("Clear search")
                }
            }.padding(.horizontal).padding(.vertical, 8)
            self
        }
    }
    public func searchable(text: Binding<String>, placement: SearchFieldPlacement = .automatic, prompt: Text) -> some View {
        searchable(text: text, placement: placement, prompt: prompt.value)
    }
}

public enum Axis { case horizontal, vertical }
public struct ScrollView<Content: View>: View {
    private let axis: Axis, indicators: Bool, content: Content
    @State private var offset: Double = 0
    public init(_ axes: Axis = .vertical, showsIndicators: Bool = true, @ViewBuilder content: () -> Content) {
        axis = axes; indicators = showsIndicators; self.content = content()
    }
    public var body: some View {
        AnyView {
            node(axis == .vertical ? 10 : 11) {
                numbers(2, offset, 0, -1, 0)
                numbers(23, indicators ? 1 : 0, 0, 0, 0)
                listen("scroll") { _, value, _ in if value != offset { offset = value } }
                if axis == .vertical { VStack { content }._draw() }
                else { HStack { content }._draw() }
            }
        }
    }
}
public typealias LazyVStack<Content: View> = VStack<Content>
public typealias LazyHStack<Content: View> = HStack<Content>

private struct Rows<Content: View>: Primitive {
    let content: Content
    func _draw() {
        node(1) {
            numbers(2, 1, -1, 0, 0)
            numbers(7, 14, 0, 0, 0)
            attribute(4, "separator")
            let previous = listContext
            listContext = .rows
            content._draw()
            listContext = previous
        }
    }
}
public struct List<Content: View>: Primitive {
    private let content: Content
    public init(@ViewBuilder content: () -> Content) { self.content = content() }
    public init<Data: RandomAccessCollection, ID: Hashable, Row: View>(_ data: Data, id: KeyPath<Data.Element, ID>, @ViewBuilder rowContent: @escaping (Data.Element) -> Row) where Content == ForEach<Data, ID, Row> {
        content = ForEach(data, id: id, content: rowContent)
    }
    public init<Data: RandomAccessCollection, Row: View>(_ data: Data, @ViewBuilder rowContent: @escaping (Data.Element) -> Row) where Data.Element: Identifiable, Content == ForEach<Data, Data.Element.ID, Row> {
        content = ForEach(data, content: rowContent)
    }
    public func _draw() {
        node(0) {
            attribute(4, "grouped")
            ScrollView { Rows(content: content).padding(16) }._draw()
        }
    }
}
public typealias Form<Content: View> = List<Content>

public struct Section<Content: View>: Primitive {
    private let header: AnyView, content: Content, footer: AnyView
    public init<Header: View, Footer: View>(@ViewBuilder content: () -> Content, @ViewBuilder header: () -> Header, @ViewBuilder footer: () -> Footer) {
        self.header = AnyView(header()); self.content = content(); self.footer = AnyView(footer())
    }
    public init<Header: View>(@ViewBuilder content: () -> Content, @ViewBuilder header: () -> Header) {
        self.init(content: content, header: header, footer: { EmptyView() })
    }
    public init<Header: View>(header: Header, @ViewBuilder content: () -> Content) {
        self.init(content: content, header: { header })
    }
    public init(_ title: String, @ViewBuilder content: () -> Content) {
        self.init(header: Text(title), content: content)
    }
    public init(@ViewBuilder content: () -> Content) { self.init(header: EmptyView(), content: content) }
    public func _draw() {
        let previous = listContext, grouped = previous == .rows
        listContext = .none
        defer { listContext = previous }
        let section = VStack(alignment: .leading, spacing: 8) {
            header.font(.subheadline.bold()).foregroundStyle(.secondary).padding(.horizontal, 12)
            if grouped { Rows(content: content) } else { content }
            footer.font(.footnote).foregroundStyle(.secondary).padding(.horizontal, 12)
        }
        if grouped { section.padding(.vertical, 6).background(Color("grouped"))._draw() }
        else { section._draw() }
    }
}
