import Foundation

public struct Animation: Equatable {
    private enum Curve: Equatable { case linear, easeIn, easeOut, easeInOut, spring(Double) }
    private let curve: Curve, duration: Double
    private var delay = 0.0, cycles = 1.0, reverse = false
    private init(_ curve: Curve, _ duration: Double) { self.curve = curve; self.duration = duration }

    public static let linear = linear(), easeIn = easeIn(), easeOut = easeOut(), easeInOut = easeInOut()
    public static let `default` = easeInOut, spring = spring()
    public static func linear(duration: Double = 0.35) -> Self { Self(.linear, duration) }
    public static func easeIn(duration: Double = 0.35) -> Self { Self(.easeIn, duration) }
    public static func easeOut(duration: Double = 0.35) -> Self { Self(.easeOut, duration) }
    public static func easeInOut(duration: Double = 0.35) -> Self { Self(.easeInOut, duration) }
    public static func spring(response: Double = 0.55, dampingFraction: Double = 0.825) -> Self {
        Self(.spring(dampingFraction), response * 1.5)
    }
    public static let interactiveSpring = interactiveSpring()
    public static func interactiveSpring(response: Double = 0.15, dampingFraction: Double = 0.86, blendDuration: Double = 0.25) -> Self {
        Self(.spring(dampingFraction), response * 1.5 + max(0, blendDuration))
    }
    public static func spring(duration: Double, bounce: Double = 0) -> Self { Self(.spring(1 - bounce), duration) }
    public func delay(_ seconds: Double) -> Self { var copy = self; copy.delay += seconds; return copy }
    public func repeatCount(_ count: Int, autoreverses: Bool = true) -> Self {
        var copy = self; copy.cycles = Double(count); copy.reverse = autoreverses; return copy
    }
    public func repeatForever(autoreverses: Bool = true) -> Self {
        var copy = self; copy.cycles = .infinity; copy.reverse = autoreverses; return copy
    }

    // nil means the presentation has settled at the new model value.
    fileprivate func fraction(at elapsed: Double) -> Double? {
        guard duration > 0 else { return nil }
        let phase = max(0, elapsed - delay) / duration
        guard phase < cycles * (reverse ? 2 : 1) else { return nil }
        let t = reverse ? 1 - abs(1 - phase.truncatingRemainder(dividingBy: 2)) : phase - floor(phase)
        switch curve {
        case .linear: return t
        case .easeIn: return t * t
        case .easeOut: return t * (2 - t)
        case .easeInOut: return t * t * (3 - 2 * t)
        case .spring(let damping):
            let z = min(1, max(0.05, damping)), time = 10 * t
            let w = sqrt(1 - z * z)
            let wave = w == 0 ? 1 + time : cos(w * time) + z * sin(w * time) / w
            return 1 - exp(-z * time) * wave
        }
    }
}

private var pending: Animation?
var transaction: Animation?
private var now = 0.0
var animating = false

func beginAnimations(_ timestamp: Double) {
    now = timestamp
    animating = false
    transaction = pending
    pending = nil
    beginEffects()
}

public func withAnimation<Result>(_ animation: Animation? = .default, _ body: () throws -> Result) rethrows -> Result {
    let result = try body()
    pending = animation
    request(0)
    return result
}

extension View {
    public func animation<Value: Equatable>(_ animation: Animation?, value: Value) -> some View {
        AnyView {
            scoped("animation") {
                let previous: Value? = remember("value", value)
                let outer = transaction
                if let previous, previous != value {
                    transaction = animation
                    recordTransitionScope(animation)
                }
                self._draw()
                transaction = outer
            }
        }
    }
}

struct Motion<Value: Equatable> {
    var from, target: Value
    var start: Double
    var animation: Animation?

    init(_ value: Value) { from = value; target = value; start = now }

    mutating func sample(_ destination: Value, animation next: Animation?, mix: (Value, Value, Double) -> Value) -> Value {
        var current = target
        if let fraction = animation?.fraction(at: now - start) {
            current = mix(from, target, fraction)
        } else { animation = nil }
        if target != destination {
            from = current; target = destination; start = now; animation = next
        }
        if animation?.fraction(at: now - start) != nil {
            animating = true
            return current
        }
        return target
    }
}

// Compute presentation values before Blood lays out the frame. Interruptions
// start at the current position, not the previous destination.
private func interpolate<Value: Equatable>(_ key: String, _ target: Value, mix: (Value, Value, Double) -> Value) -> Value {
    var motion = remembered(key) ?? Motion(target)
    let current = motion.sample(target, animation: transaction, mix: mix)
    remember(key, motion)
    return current
}

func animated(_ value: Double, _ key: String = "x") -> Double {
    interpolate(key, value) { from, to, t in from + (to - from) * t }
}

func animated(_ color: Color) -> String {
    interpolate("color", color.css) { from, to, t in
        let percent = max(0, min(100, 100 * t))
        return "color-mix(in srgb, \(from), \(to) \(percent)%)"
    }
}
