import Foundation

public struct AnyTransition {
    fileprivate struct Effect: Equatable {
        var dx = 0.0, dy = 0.0, scale = 1.0, alpha = 1.0
        var anchor = UnitPoint.center
        func combined(_ other: Self) -> Self {
            Self(dx: dx + other.dx, dy: dy + other.dy, scale: scale * other.scale,
                 alpha: alpha * other.alpha, anchor: other.scale == 1 ? anchor : other.anchor)
        }
        func send(_ visibility: Double) {
            let t = 1 - visibility
            numbers(29, dx * t, dy * t, max(0, 1 + (scale - 1) * t), min(1, max(0, 1 + (alpha - 1) * t)))
            numbers(30, anchor.x, anchor.y, 0, 0)
        }
    }
    fileprivate let enter, exit: Effect
    private init(_ enter: Effect, _ exit: Effect? = nil) { self.enter = enter; self.exit = exit ?? enter }
    public static let identity = Self(Effect()), opacity = Self(Effect(alpha: 0)), scale = scale(scale: 0)
    public static let slide = asymmetric(insertion: .move(edge: .leading), removal: .move(edge: .trailing))
    public static func move(edge: Edge) -> Self {
        switch edge {
        case .leading: return Self(Effect(dx: -1))
        case .trailing: return Self(Effect(dx: 1))
        case .top: return Self(Effect(dy: -1))
        case .bottom: return Self(Effect(dy: 1))
        }
    }
    public static func scale(scale: CGFloat, anchor: UnitPoint = .center) -> Self { Self(Effect(scale: scale, anchor: anchor)) }
    public static func asymmetric(insertion: Self, removal: Self) -> Self { Self(insertion.enter, removal.exit) }
    public func combined(with other: Self) -> Self { Self(enter.combined(other.enter), exit.combined(other.exit)) }
}

private struct Presence {
    var visibility = Motion(0.0)
    var exit: AnyTransition.Effect
    var scope: String
    var seen = false

    mutating func update(_ visible: Bool, animation: Animation?) -> Double {
        visibility.sample(visible ? 1 : 0, animation: animation) { $0 + ($1 - $0) * $2 }
    }
}
private var transitions: [String: Presence] = [:]
private var scopes: [(String, Animation?)] = []
private var matches: [(String, Animation?)] = []

func beginEffects() {
    matches.removeAll(keepingCapacity: true)
    scopes.removeAll(keepingCapacity: true)
    for key in transitions.keys { transitions[key]?.seen = false }
}

func recordTransitionScope(_ animation: Animation?) { scopes.append((path, animation)) }

// Removed views have no handlers, tasks or layout slots. Only their last
// display commands survive while the removal animation runs.
func finishTransitions() {
    for (key, var state) in transitions where !state.seen {
        var animation = transaction
        if let scope = scopes.last(where: { state.scope.hasPrefix($0.0 + "/") }) { animation = scope.1 }
        let value = state.update(false, animation: animation)
        if value == 0 || state.exit == .init() { transitions[key] = nil; continue }
        attribute(13, key)
        state.exit.send(value)
        transitions[key] = state
    }
}

@propertyWrapper public final class Namespace: DynamicState {
    public struct ID: Hashable { fileprivate let key: String }
    public private(set) var wrappedValue = ID(key: "")
    public init() {}
    func mount(_ key: String) { wrappedValue = ID(key: key) }
}

public struct MatchedGeometryProperties: OptionSet {
    public let rawValue: Int
    public init(rawValue: Int) { self.rawValue = rawValue }
    public static let position = Self(rawValue: 1), size = Self(rawValue: 2), frame: Self = [.position, .size]
}

public struct GlassEffectTransition: Sendable {
    fileprivate let mode: Int
    public static let matchedGeometry = Self(mode: 0), materialize = Self(mode: 1), identity = Self(mode: 2)
}

private var glassTransition: GlassEffectTransition?

extension View {
    public func glassEffectUnion<ID: Hashable>(id: ID?, namespace: Namespace.ID) -> some View {
        layer { if let id { attribute(52, "\(namespace.key):\(String(reflecting: id))") } }
    }

    public func glassEffectID<ID: Hashable>(_ id: ID?, in namespace: Namespace.ID) -> some View {
        AnyView {
            guard let id else { self._draw(); return }
            if let glassTransition, glassTransition.mode != 0 { self._draw(); return }
            let key = "glass:\(namespace.key):\(String(reflecting: id))"
            // A lens moving between branches is still present. Only a new or
            // retiring ID should grow or shrink while its frame interpolates.
            self.matchedGeometryEffect(id: key, in: namespace)
                .transition(.scale, identity: key)._draw()
        }
    }

    public func glassEffectTransition(_ effect: GlassEffectTransition) -> some View {
        AnyView {
            let previous = glassTransition
            defer { glassTransition = previous }
            glassTransition = effect
            if effect.mode == 1 {
                self.transition(.opacity.combined(with: .scale(scale: 0.8)))._draw()
            } else { self._draw() }
        }
    }
}

extension View {
    public func id<ID: Hashable>(_ id: ID) -> some View {
        AnyView { scoped("id:\(String(reflecting: id))", self._draw) }
    }

    public func transition(_ transition: AnyTransition) -> some View {
        self.transition(transition, identity: nil)
    }

    private func transition(_ transition: AnyTransition, identity: String?) -> some View {
        AnyView {
            scoped("transition") {
                let key = identity ?? path
                var state = transitions[key] ?? Presence(exit: transition.exit, scope: path)
                state.exit = transition.exit
                state.scope = path
                state.seen = true
                let value = state.update(true, animation: transaction)
                transitions[key] = state
                node(0) {
                    attribute(12, key)
                    if identity != nil { numbers(52, 1, 0, 0, 0) }
                    transition.enter.send(value)
                    self._draw()
                }
            }
        }
    }

    public func matchedGeometryEffect<ID: Hashable>(id: ID, in namespace: Namespace.ID,
        properties: MatchedGeometryProperties = .frame, anchor: UnitPoint = .center, isSource: Bool = true) -> some View {
        AnyView {
            let key = "match:\(namespace.key):\(String(reflecting: id))"
            node(0) {
                attribute(14, key)
                numbers(31, isSource ? Double(matches.count) : -1, Double(properties.rawValue), anchor.x, anchor.y)
                if isSource { matches.append((key, transaction)) }
                self._draw()
            }
        }
    }
}

// The identity spans separate branches, independent of either view's path.
@_cdecl("preview_match")
public func matchFrame(_ index: Int, _ x: Double, _ y: Double, _ w: Double, _ h: Double) {
    let (key, animation) = matches[index]
    let outer = transaction
    transaction = animation
    scoped(key) { numbers(32, animated(x), animated(y, "y"), animated(w, "w"), animated(h, "h")) }
    transaction = outer
}
