import Foundation

public struct GridItem {
    public enum Size {
        case fixed(CGFloat)
        case flexible(minimum: CGFloat = 10, maximum: CGFloat = .infinity)
        case adaptive(minimum: CGFloat, maximum: CGFloat = .infinity)
    }
    public var size: Size, spacing: CGFloat?, alignment: Alignment?
    public init(_ size: Size = .flexible(), spacing: CGFloat? = nil, alignment: Alignment? = nil) {
        self.size = size; self.spacing = spacing; self.alignment = alignment
    }
}

private func tracks(_ items: [GridItem], span: CGFloat) -> [(CGFloat, CGFloat, Alignment)] {
    var remaining = span - items.dropLast().reduce(0) { $0 + ($1.spacing ?? 8) }
    var shares = items.count
    for item in items {
        if case .fixed(let width) = item.size { remaining -= width; shares -= 1 }
    }
    var result: [(CGFloat, CGFloat, Alignment)] = []
    for item in items {
        let spacing = item.spacing ?? 8, alignment = item.alignment ?? .center
        let share = max(0, remaining / CGFloat(max(shares, 1)))
        switch item.size {
        case .fixed(let width): result.append((width, spacing, alignment)); continue
        case .flexible(let minimum, let maximum):
            let width = min(maximum, max(minimum, share))
            result.append((width, spacing, alignment)); remaining -= width
        case .adaptive(let minimum, let maximum):
            let count = max(1, Int((share + spacing) / max(1, minimum + spacing)))
            let width = min(maximum, (share + spacing) / CGFloat(count) - spacing)
            result += Array(repeating: (width, spacing, alignment), count: count)
            remaining -= share
        }
        shares -= 1
    }
    return result
}

// Group children into ordinary Blood stacks. The last track keeps its empty
// slots, so an incomplete row cannot stretch or recenter the remaining cells.
private func drawGrid(_ cells: [AnyView], items: [GridItem], vertical: Bool, gap: CGFloat, align: Double) {
    let tracks = tracks(items, span: vertical ? proposed.width : proposed.height)
    guard !tracks.isEmpty else { return }
    node(vertical ? 1 : 2) {
        numbers(2, gap, vertical ? align : 0, vertical ? 0 : align, 0)
        for start in stride(from: 0, to: cells.count, by: tracks.count) {
            node(vertical ? 2 : 1) {
                for (i, track) in tracks.enumerated() {
                    let (size, space, alignment) = track
                    let index = start + i
                    scoped(String(index)) {
                        let cell = index < cells.count ? cells[index] : AnyView(EmptyView())
                        cell.frame(width: vertical ? size : nil, height: vertical ? nil : size, alignment: alignment)._draw()
                    }
                    if i + 1 < tracks.count { node(0) { numbers(3, vertical ? space : 0, vertical ? 0 : space, 0, 0) } }
                }
            }
        }
    }
}

public struct LazyVGrid<Content: View>: Primitive {
    let columns: [GridItem], alignment: HorizontalAlignment, spacing: CGFloat, content: Content
    public init(columns: [GridItem], alignment: HorizontalAlignment = .center, spacing: CGFloat? = nil,
                @ViewBuilder content: () -> Content) {
        self.columns = columns; self.alignment = alignment; self.spacing = spacing ?? 8; self.content = content()
    }
    public func _draw() { drawGrid(viewChildren(content), items: columns, vertical: true, gap: spacing, align: alignment.value) }
}

public struct LazyHGrid<Content: View>: Primitive {
    let rows: [GridItem], alignment: VerticalAlignment, spacing: CGFloat, content: Content
    public init(rows: [GridItem], alignment: VerticalAlignment = .center, spacing: CGFloat? = nil,
                @ViewBuilder content: () -> Content) {
        self.rows = rows; self.alignment = alignment; self.spacing = spacing ?? 8; self.content = content()
    }
    public func _draw() { drawGrid(viewChildren(content), items: rows, vertical: false, gap: spacing, align: alignment.value) }
}

private protocol GridCells { var cells: [AnyView] { get }; var alignment: VerticalAlignment? { get } }
public struct GridRow<Content: View>: View, GridCells {
    let alignment: VerticalAlignment?, content: Content
    var cells: [AnyView] { viewChildren(content) }
    public init(alignment: VerticalAlignment? = nil, @ViewBuilder content: () -> Content) {
        self.alignment = alignment; self.content = content()
    }
    public var body: some View { HStack(alignment: alignment ?? .center) { content } }
}

public struct Grid<Content: View>: Primitive {
    let alignment: Alignment, horizontal: CGFloat, vertical: CGFloat, content: Content
    public init(alignment: Alignment = .center, horizontalSpacing: CGFloat? = nil, verticalSpacing: CGFloat? = nil,
                @ViewBuilder content: () -> Content) {
        self.alignment = alignment; horizontal = horizontalSpacing ?? 8; vertical = verticalSpacing ?? 8
        self.content = content()
    }
    public func _draw() {
        node(17) {
            numbers(2, vertical, alignment.x, alignment.y, 0)
            for (i, child) in viewChildren(content).enumerated() {
                scoped(String(i)) {
                    guard let row = child.source as? GridCells else { child._draw(); return }
                    node(2) {
                        numbers(2, horizontal, -1, row.alignment?.value ?? alignment.y, 0)
                        for (j, cell) in row.cells.enumerated() {
                            scoped(String(j)) {
                                node(0) { numbers(2, 0, alignment.x, alignment.y, 0); cell._draw() }
                            }
                        }
                    }
                }
            }
        }
    }
}
