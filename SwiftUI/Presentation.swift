import Foundation

public enum Visibility { case automatic, visible, hidden }
public enum ButtonRole { case cancel, destructive, confirm, close }

private struct RoleLabel: Primitive {
    let role: ButtonRole?, content: AnyView
    func _draw() {
        switch role {
        case .destructive: content.foregroundStyle(.red)._draw()
        case .cancel, .confirm: content.fontWeight(.semibold)._draw()
        default: content._draw()
        }
    }
}

extension Button where Label == AnyView {
    public init<Content: View>(role: ButtonRole?, action: @escaping () -> Void, @ViewBuilder label: () -> Content) {
        self.init(action: action) { AnyView(RoleLabel(role: role, content: AnyView(label()))) }
    }
    public init(_ title: String, role: ButtonRole?, action: @escaping () -> Void) {
        self.init(role: role, action: action) { Text(title) }
    }
    public init(_ title: String, systemImage: String, role: ButtonRole? = nil, action: @escaping () -> Void) {
        self.init(role: role, action: action) { SwiftUI.Label(title, systemImage: systemImage) }
    }
}

// Dialog actions dismiss before running the user's closure, so that closure
// can immediately request another presentation.
private protocol ActionButton {
    var role: ButtonRole? { get }
    var action: () -> Void { get }
    var caption: AnyView { get }
}
extension Button: ActionButton {
    fileprivate var role: ButtonRole? { (viewChildren(label).first?.source as? RoleLabel)?.role }
    fileprivate var caption: AnyView { AnyView(label) }
}

private enum Panel { case alert, confirmation, menu, popover, sheet, cover }

private extension View {
    func panel<Content: View>(_ kind: Panel, shown: Binding<Bool>, onDismiss: (() -> Void)? = nil,
                              @ViewBuilder content: @escaping () -> Content) -> some View {
        AnyView {
            scoped("panel:\(kind)") {
                self.onChange(of: shown.wrappedValue) { _, active in if !active { onDismiss?() } }._draw()
                guard shown.wrappedValue else { return }
                present { [inherited = currentEnvironment] in
                    let outer = currentEnvironment, parent = transaction
                    defer { currentEnvironment = outer; transaction = parent }
                    currentEnvironment = inherited
                    currentEnvironment.dismiss = DismissAction {
                        withAnimation(.easeOut(duration: 0.18)) { shown.wrappedValue = false }
                    }
                    let bottom = kind == .sheet || kind == .confirmation
                    let effect = AnyTransition.scale(scale: bottom ? 0.92 : 0.96, anchor: bottom ? .bottom : .center)
                    ZStack(alignment: bottom ? .bottom : .center) {
                        Color.clear
                        AnyView {
                            transaction = .easeOut(duration: 0.21)
                            AnyView {
                                transaction = parent
                                content()._draw()
                            }.transition(.asymmetric(insertion: effect, removal: bottom ? .move(edge: .bottom) : .opacity))._draw()
                        }
                    }._draw()
                }
            }
        }
    }

    func dialog<Actions: View, Message: View>(_ kind: Panel, _ title: String, shown: Binding<Bool>,
        @ViewBuilder actions: @escaping () -> Actions, @ViewBuilder message: @escaping () -> Message) -> some View {
        panel(kind, shown: shown) {
            let dismiss = currentEnvironment.dismiss
            let children = viewChildren(actions())
            let buttons = children.compactMap { $0.source as? any ActionButton }
            let needsCancel = !buttons.contains { $0.role == .cancel } &&
                (kind != .alert || buttons.contains { $0.role == .destructive })
            VStack(spacing: 0) {
                if !title.isEmpty { Text(title).font(.headline).padding(.horizontal).padding(.vertical, 12) }
                message().font(.subheadline).multilineTextAlignment(.center).padding(.horizontal)
                ForEach(children.indices, id: \.self) { i in
                    if let button = children[i].source as? any ActionButton {
                        Divider()
                        Button { dismiss(); button.action() } label: {
                            button.caption.frame(maxWidth: .infinity, alignment: kind == .menu ? .leading : .center)
                                .padding(.horizontal).frame(height: 46)
                        }
                    } else { children[i].padding(8) }
                }
                if needsCancel || buttons.isEmpty {
                    Divider()
                    Button { dismiss() } label: {
                        Text(needsCancel ? "Cancel" : "OK").font(.headline).frame(maxWidth: .infinity).frame(height: 46)
                    }
                }
            }.background(Color("row")).cornerRadius(18)
                .frame(maxWidth: kind == .confirmation ? 480 : 310).padding(12)
        }
    }
}

public struct Alert {
    public struct Button: Primitive, ActionButton {
        fileprivate let role: ButtonRole?, caption: AnyView, action: () -> Void
        public static func `default`(_ label: Text, action: (() -> Void)? = nil) -> Self {
            Self(role: nil, caption: AnyView(label), action: action ?? {})
        }
        public static func cancel(_ label: Text = Text("Cancel"), action: (() -> Void)? = nil) -> Self {
            Self(role: .cancel, caption: AnyView(label.bold()), action: action ?? {})
        }
        public static func destructive(_ label: Text, action: (() -> Void)? = nil) -> Self {
            Self(role: .destructive, caption: AnyView(label.foregroundStyle(.red)), action: action ?? {})
        }
        public func _draw() { SwiftUI.Button(action: action) { caption }._draw() }
    }
    fileprivate let title: Text, message: Text?, buttons: [Button]
    public init(title: Text, message: Text? = nil, dismissButton: Button? = nil) {
        self.title = title; self.message = message; buttons = [dismissButton ?? .default(Text("OK"))]
    }
    public init(title: Text, message: Text? = nil, primaryButton: Button, secondaryButton: Button) {
        self.title = title; self.message = message; buttons = [primaryButton, secondaryButton]
    }
}

extension View {
    private func legacyAlert(_ shown: Binding<Bool>, _ content: @escaping () -> Alert?) -> some View {
        AnyView {
            let alert = shown.wrappedValue ? content() : nil
            self.dialog(.alert, alert?.title.value ?? "", shown: shown) {
                if let alert { ForEach(alert.buttons.indices, id: \.self) { alert.buttons[$0] } }
            } message: {
                if let message = alert?.message { message }
            }._draw()
        }
    }
    public func alert(isPresented: Binding<Bool>, content: @escaping () -> Alert) -> some View {
        legacyAlert(isPresented, content)
    }
    public func alert<Item: Identifiable>(item: Binding<Item?>, content: @escaping (Item) -> Alert) -> some View {
        legacyAlert(presented(item)) { item.wrappedValue.map(content) }
    }
    public func alert<Actions: View, Message: View>(_ title: String, isPresented: Binding<Bool>,
        @ViewBuilder actions: @escaping () -> Actions, @ViewBuilder message: @escaping () -> Message = { EmptyView() }) -> some View {
        dialog(.alert, title, shown: isPresented, actions: actions, message: message)
    }
    public func alert<Data, Actions: View>(_ title: String, isPresented: Binding<Bool>, presenting data: Data?,
        @ViewBuilder actions: @escaping (Data) -> Actions) -> some View {
        alert(title, isPresented: isPresented, presenting: data, actions: actions) { _ in EmptyView() }
    }
    public func alert<Data, Actions: View, Message: View>(_ title: String, isPresented: Binding<Bool>, presenting data: Data?,
        @ViewBuilder actions: @escaping (Data) -> Actions, @ViewBuilder message: @escaping (Data) -> Message) -> some View {
        dialog(.alert, title, shown: data == nil ? .constant(false) : isPresented) {
            if let data { actions(data) }
        } message: { if let data { message(data) } }
    }
    public func confirmationDialog<Actions: View, Message: View>(_ title: String, isPresented: Binding<Bool>,
        titleVisibility: Visibility = .automatic, @ViewBuilder actions: @escaping () -> Actions,
        @ViewBuilder message: @escaping () -> Message = { EmptyView() }) -> some View {
        dialog(.confirmation, titleVisibility == .hidden ? "" : title, shown: isPresented, actions: actions, message: message)
    }
    public func confirmationDialog<Data, Actions: View>(_ title: String, isPresented: Binding<Bool>,
        titleVisibility: Visibility = .automatic, presenting data: Data?, @ViewBuilder actions: @escaping (Data) -> Actions) -> some View {
        confirmationDialog(title, isPresented: isPresented, titleVisibility: titleVisibility, presenting: data, actions: actions) { _ in EmptyView() }
    }
    public func confirmationDialog<Data, Actions: View, Message: View>(_ title: String, isPresented: Binding<Bool>,
        titleVisibility: Visibility = .automatic, presenting data: Data?, @ViewBuilder actions: @escaping (Data) -> Actions,
        @ViewBuilder message: @escaping (Data) -> Message) -> some View {
        confirmationDialog(title, isPresented: data == nil ? .constant(false) : isPresented, titleVisibility: titleVisibility) {
            if let data { actions(data) }
        } message: { if let data { message(data) } }
    }
    public func contextMenu<Items: View>(@ViewBuilder menuItems: @escaping () -> Items) -> some View {
        ContextMenu(source: self, items: menuItems)
    }
}

private struct ContextMenu<Source: View, Items: View>: View {
    let source: Source, items: () -> Items
    @State private var open = false
    var body: some View {
        let hold = LongPressGesture().onEnded { _ in open = true }
        Group {
            if let button = source as? any ActionButton {
                button.caption.gesture(TapGesture().onEnded { button.action() }.simultaneously(with: hold))
            } else if let link = source as? ContextLink {
                AnyView { link.drawLink(hold: hold) }
            } else { source.gesture(hold) }
        }.dialog(.menu, "", shown: $open, actions: items, message: { EmptyView() })
    }
}

public struct Menu<Label: View, Content: View>: View {
    private let label: Label, content: () -> Content
    @State private var open = false
    public init(@ViewBuilder content: @escaping () -> Content, @ViewBuilder label: () -> Label) {
        self.content = content; self.label = label()
    }
    public init(_ title: String, @ViewBuilder content: @escaping () -> Content) where Label == Text {
        self.init(content: content) { Text(title) }
    }
    public init(_ title: String, systemImage: String, @ViewBuilder content: @escaping () -> Content) where Label == SwiftUI.Label {
        self.init(content: content) { SwiftUI.Label(title, systemImage: systemImage) }
    }
    public var body: some View {
        Button { open = true } label: { label }
            .dialog(.menu, "", shown: $open, actions: content, message: { EmptyView() })
    }
}

public enum PresentationDetent: Hashable {
    case medium, large, height(CGFloat), fraction(CGFloat)
    fileprivate func height(in maximum: CGFloat) -> CGFloat {
        switch self {
        case .medium: return maximum * 0.5
        case .large: return maximum
        case .height(let points): return min(maximum, max(44, points))
        case .fraction(let fraction): return min(maximum, max(44, maximum * fraction))
        }
    }
}
private final class SheetPreferences {
    var detents: Set<PresentationDetent> = [.large]
    var selection: Binding<PresentationDetent>?
    var indicator = Visibility.automatic, locked = false
}
private var sheetPreferences: SheetPreferences?

private struct Sheet<Content: View>: View {
    let content: Content
    @State private var selected: PresentationDetent?
    var body: some View {
        AnyView {
            let preferences = SheetPreferences(), parent = sheetPreferences
            let dismiss = currentEnvironment.dismiss, maximum = proposed.height
            sheetPreferences = preferences
            defer { sheetPreferences = parent }
            node(3) {
                numbers(2, 0, 0, -1, 0)
                numbers(7, 22, 0, 0, 0)
                attribute(4, "row")
                content.frame(maxWidth: .infinity, maxHeight: .infinity).padding(.top, 44)._draw()
                let detents = preferences.detents.sorted { $0.height(in: maximum) < $1.height(in: maximum) }
                let current = preferences.selection?.wrappedValue ?? selected ?? detents.first ?? .large
                let index = detents.firstIndex(of: current) ?? 0
                let height = detents.isEmpty ? maximum : detents[index].height(in: maximum)
                numbers(3, -1, animated(height, "height"), 0, 0)
                ZStack {
                    if preferences.indicator != .hidden {
                        Capsule().fill(Color("separator")).frame(width: 38, height: 5).padding(12)
                            .gesture(DragGesture().onEnded { gesture in
                                let dy = gesture.translation.height
                                guard abs(dy) > 24 else { return }
                                let next = index + (dy > 0 ? -1 : 1)
                                if next < 0 && !preferences.locked { dismiss() }
                                else if detents.indices.contains(next) {
                                    withAnimation(.easeOut(duration: 0.24)) {
                                        selected = detents[next]
                                        preferences.selection?.wrappedValue = detents[next]
                                    }
                                }
                            }).accessibilityLabel("Sheet handle")
                    }
                    if !preferences.locked {
                        HStack {
                            Spacer()
                            Button { dismiss() } label: {
                                Image(systemName: "xmark").font(.footnote.bold()).foregroundStyle(.secondary)
                                    .frame(width: 30, height: 30).background(Color("field")).cornerRadius(15)
                            }.accessibilityLabel("Close")
                        }.padding(.horizontal)
                    }
                }.frame(height: 44)._draw()
            }
        }
    }
}

public enum PopoverAttachmentAnchor {
    public enum Source { case bounds }
    case rect(Source), point(UnitPoint)
}

private func presented<Item>(_ item: Binding<Item?>) -> Binding<Bool> {
    Binding(get: { item.wrappedValue != nil }, set: { if !$0 { item.wrappedValue = nil } })
}
extension View {
    public func sheet<Content: View>(isPresented: Binding<Bool>, onDismiss: (() -> Void)? = nil,
        @ViewBuilder content: @escaping () -> Content) -> some View {
        panel(.sheet, shown: isPresented, onDismiss: onDismiss) { Sheet(content: content()) }
    }
    public func sheet<Item: Identifiable, Content: View>(item: Binding<Item?>, onDismiss: (() -> Void)? = nil,
        @ViewBuilder content: @escaping (Item) -> Content) -> some View {
        sheet(isPresented: presented(item), onDismiss: onDismiss) {
            if let value = item.wrappedValue { content(value).id(value.id) }
        }
    }
    public func fullScreenCover<Content: View>(isPresented: Binding<Bool>, onDismiss: (() -> Void)? = nil,
        @ViewBuilder content: @escaping () -> Content) -> some View {
        panel(.cover, shown: isPresented, onDismiss: onDismiss) {
            content().frame(maxWidth: .infinity, maxHeight: .infinity).background(Color("row"))
        }
    }
    public func fullScreenCover<Item: Identifiable, Content: View>(item: Binding<Item?>, onDismiss: (() -> Void)? = nil,
        @ViewBuilder content: @escaping (Item) -> Content) -> some View {
        fullScreenCover(isPresented: presented(item), onDismiss: onDismiss) {
            if let value = item.wrappedValue { content(value).id(value.id) }
        }
    }
    public func popover<Content: View>(isPresented: Binding<Bool>, attachmentAnchor: PopoverAttachmentAnchor = .rect(.bounds),
        arrowEdge: Edge = .top, @ViewBuilder content: @escaping () -> Content) -> some View {
        panel(.popover, shown: isPresented) {
            let dismiss = currentEnvironment.dismiss
            VStack(spacing: 14) {
                content()
                Button("Close") { dismiss() }
            }.padding().background(Color("row")).cornerRadius(18).frame(maxWidth: 340).padding()
        }
    }
    public func popover<Item: Identifiable, Content: View>(item: Binding<Item?>, attachmentAnchor: PopoverAttachmentAnchor = .rect(.bounds),
        arrowEdge: Edge = .top, @ViewBuilder content: @escaping (Item) -> Content) -> some View {
        popover(isPresented: presented(item), attachmentAnchor: attachmentAnchor, arrowEdge: arrowEdge) {
            if let value = item.wrappedValue { content(value).id(value.id) }
        }
    }
    public func presentationDetents(_ detents: Set<PresentationDetent>, selection: Binding<PresentationDetent>? = nil) -> some View {
        AnyView {
            sheetPreferences?.detents = detents
            sheetPreferences?.selection = selection
            self._draw()
        }
    }
    public func presentationDragIndicator(_ visibility: Visibility) -> some View {
        AnyView { sheetPreferences?.indicator = visibility; self._draw() }
    }
    public func interactiveDismissDisabled(_ isDisabled: Bool = true) -> some View {
        AnyView { sheetPreferences?.locked = isDisabled; self._draw() }
    }
}
