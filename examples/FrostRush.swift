import SwiftUI

@main struct FrostRush: App {
    var body: some Scene { WindowGroup { PowderRun() } }
}

#Preview("First tracks") { PowderRun() }

private func rgb(_ hex: Int) -> Color {
    Color(red: Double(hex >> 16) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255)
}

private let navy = rgb(0x101b42), lime = rgb(0xd9ff32), flame = rgb(0xff4625), frost = rgb(0xd1efff)
private let mono = Font.system(size: 13, weight: .bold, design: .monospaced)
private let gates = [3.0, 5.65, 8.1, 10.4, 12.6, 14.55]
// Each pair is the collision interval of the red beam, in metres across the piste.
private let beams = [(-4.0,4.0), (-4,1.1), (-1.1,4), (-4,4), (-4,1.1), (-4,4)]
private func distance(_ t: Double) -> Double { 12 * t + 0.27 * t * t }

@Observable private final class Run {
    enum Phase { case start, riding, crashed, finish }
    var phase = Phase.start
    var time = 0.0
    var takeoff = -2.0
    var last = Date()
    var lane = 0.0
    var x = 0.0
    var cleared = 0
    var points = 0
    var best = 0
    var flip = false
    var bonus = ""

    func progress(_ t: Double) -> Double { min(1, max(0, (t - takeoff) / (flip ? 1.26 : 1.02))) }

    func start() {
        time = 0; cleared = 0; points = 0; takeoff = -2; bonus = ""; flip = false
        x = 0; lane = 0; last = Date(); phase = .riding
    }
    func jump(spin: Bool) {
        guard phase == .riding, progress(time) == 1 else { return }
        flip = spin; takeoff = time
    }
    func swipe(_ delta: CGSize) {
        if abs(delta.width) > abs(delta.height) {
            lane = min(2.3, max(-2.3, lane + (delta.width < 0 ? -2.3 : 2.3)))
        } else { jump(spin: delta.height < -28) }
    }
    func tick(_ now: Date) {
        guard phase == .riding else { return }
        let dt = min(0.06, max(0, now.timeIntervalSince(last)))
        last = now; time += dt
        x += (lane - x) * (1 - exp(-10 * dt))
        if cleared < gates.count, time >= gates[cleared] {
            let p = progress(gates[cleared]), (left, right) = beams[cleared]
            let jumped = 4 * p * (1 - p) >= 0.32
            if !jumped && x > left - 0.2 && x < right + 0.2 { phase = .crashed; return }
            cleared += 1
            points += jumped ? (flip ? 250 : 100) : 75
            best = max(best, points)
            bonus = jumped ? (flip ? "BACKFLIP  +250" : "OLLIE  +100") : "CARVE  +75"
        }
        if time > gates.last! + 1.2 { phase = .finish }
    }
}

private struct PowderRun: View {
    @State private var run = Run()
    @Namespace private var title

    var body: some View {
        GeometryReader { screen in
            let w = screen.size.width, h = screen.size.height
            let wide = w > h, home = run.phase == .start, riding = run.phase == .riding
            let size = min(w, h * 0.66)
            ZStack {
                LinearGradient(colors: [navy, rgb(0x6154b4), rgb(0xf0809d), rgb(0xffc783)], startPoint: .top, endPoint: UnitPoint(x: 0.5, y: home ? 0.51 : 0.36))
                TimelineView(.animation(paused: !riding)) { tick in
                    let scene = Descent(size: screen.size, run: run)
                    Canvas { context, _ in scene.paint(&context) }
                        .onChange(of: tick.date) { _, now in run.tick(now) }
                }
                if riding {
                    Rectangle().fill(.white.opacity(0.001))
                        .gesture(DragGesture(minimumDistance: 14).onEnded { run.swipe($0.translation) })
                        .simultaneousGesture(TapGesture().onEnded { run.jump(spin: false) })
                        .accessibilityLabel("Jump")
                    if run.cleared > 0 && run.time - gates[run.cleared-1] < 0.85 {
                        Text(run.bonus).font(.system(size: 20, weight: .black, design: .monospaced))
                            .foregroundColor(navy).padding(10).background(lime).rotationEffect(.degrees(-6))
                            .position(x: w * 0.5, y: h * 0.23)
                    }
                }
                if home {
                    Wordmark(width: size * 0.79).matchedGeometryEffect(id: "logo", in: title)
                        .position(x: w * (wide ? 0.27 : 0.5), y: h * (wide ? 0.34 : 0.21))
                } else {
                    Wordmark(width: 94).matchedGeometryEffect(id: "logo", in: title)
                        .position(x: wide ? 106 : 72, y: wide ? 48 : 84)
                }
                if riding {
                    VStack(alignment: .trailing, spacing: 1) {
                        Text("\(run.points) PT").font(.system(size: 29, weight: .heavy, design: .rounded))
                        Text("GATES  \(run.cleared) / 6").font(mono).foregroundColor(lime)
                    }.foregroundColor(.white).position(x: w - (wide ? 123 : 88), y: wide ? 48 : 84)
                    .transition(.move(edge: .trailing).combined(with: .opacity))
                }
                if !home && !riding {
                    VStack(spacing: 9) {
                        Text(run.phase == .finish ? "CLEAN RUN!" : "WIPEOUT!")
                            .font(.system(size: 36, weight: .black, design: .rounded)).foregroundColor(lime)
                        Text("\(run.points) PT   /   BEST \(run.best)").font(mono).foregroundColor(.white)
                        Text("\(run.cleared) OF 6 GATES").font(mono).foregroundColor(frost)
                    }.frame(width: 278, height: 144).background(navy).cornerRadius(18)
                        .transition(.scale(scale: 0.6).combined(with: .opacity))
                        .position(x: w * (wide ? 0.3 : 0.5), y: h * (wide ? 0.4 : 0.31))
                }
                if !riding {
                    Button { run.start() } label: {
                        Text(home ? "DROP IN   ↗" : "RIDE AGAIN   ↗")
                            .font(.system(size: 21, weight: .black, design: .rounded))
                            .foregroundColor(lime).frame(width: 245, height: 59).background(navy).cornerRadius(16)
                    }.buttonStyle(.plain).accessibilityLabel(home ? "Drop in" : "Ride again")
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                        .position(x: w * (wide ? 0.27 : 0.5), y: h * (wide ? 0.69 : 0.827))
                }
                let next = min(run.cleared, gates.count - 1)
                let cue = gates[next] - run.time
                let (left, right) = beams[next]
                let clear = run.x < left - 0.2 || run.x > right + 0.2
                let hint = right - left > 6 ? "JUMP THE RED BEAM" : left > -4 ? "← CARVE LEFT OR JUMP" : "CARVE RIGHT → OR JUMP"
                let action = clear ? "HOLD YOUR LINE" : cue < 0.84 ? "JUMP!" : hint
                Text(riding ? (cue < 0 ? "FINISH" : action) : "TAP TO JUMP  /  ↑ FLIP  /  ↔ CARVE")
                    .font(mono).foregroundColor(navy).padding(9)
                    .background(riding && cue < 0.84 ? lime : Color.white.opacity(0.84)).cornerRadius(12)
                    .position(x: w * (wide && !riding ? 0.27 : 0.5), y: h * (wide ? 0.85 : 0.904))
            }.animation(.easeInOut(duration: 0.4), value: run.phase)
        }
        .ignoresSafeArea()
    }
}

// Slanted, hand-lettered arcade type. Each row is a five-bit mask.
private struct Wordmark: View {
    let width: CGFloat
    private static let letters = [
        [31,16,30,16,16], [30,17,30,20,18], [14,17,17,17,14], [15,16,14,1,30], [31,4,4,4,4],
        [30,17,30,20,18], [17,17,17,17,14], [15,16,14,1,30], [17,17,31,17,17]
    ]
    private static let upper = line(false), lower = line(true)
    private static func line(_ bottom: Bool) -> Path {
        let unit = 10.0, step = bottom ? unit * 1.24 : unit
        return Path { path in
            for i in 0..<(bottom ? 4 : 5) {
                for r in 0..<5 {
                    for col in 0..<5 where letters[i + (bottom ? 5 : 0)][r] & (16 >> col) != 0 {
                        let y = CGFloat(r + (bottom ? 6 : 0)) * unit * 1.25
                        let x = CGFloat(i*6 + col)*step + unit * 4 - y * 0.25
                        let a = step * 1.34, b = unit * 1.53
                        path.move(to: CGPoint(x: x, y: y)); path.addLine(to: CGPoint(x: x+a, y: y))
                        path.addLine(to: CGPoint(x: x+a-b/4, y: y+b)); path.addLine(to: CGPoint(x: x-b/4, y: y+b))
                        path.closeSubpath()
                    }
                }
            }
        }
    }
    var body: some View {
        let top = Self.upper, bottom = Self.lower
        ZStack {
            top.fill(navy).offset(x: 0, y: 6)
            bottom.fill(navy).offset(x: 0, y: 6)
            top.fill(.white); bottom.fill(lime)
        }.frame(width: 340, height: 143).scaleEffect(width / 340)
            .frame(width: width, height: width * 0.42).rotationEffect(.degrees(-5))
    }
}

private typealias Point = SIMD3<Double>

private extension GraphicsContext {
    func polygon(_ color: Color, _ vertices: [CGPoint]) {
        var path = Path()
        path.move(to: vertices[0])
        for point in vertices.dropFirst() { path.addLine(to: point) }
        path.closeSubpath()
        fill(path, with: .color(color))
    }
}

// Local coordinates are metres. +z follows the run and +y is above the snow.
// Order course sections from far to near, then depth-sort the articulated rider.
private struct Descent {
    let w, h, t, travel, x, lean, air, spin, horizon, focal, altitude, heading: Double
    let home, crashed: Bool

    init(size: CGSize, run: Run) {
        w = size.width; h = size.height; t = run.time; travel = distance(t)
        x = run.x; lean = (run.lane - x) * 0.25 + sin(t * 3) * 0.12
        home = run.phase == .start; crashed = run.phase == .crashed
        let p = run.progress(t)
        air = 4 * p * (1 - p)
        spin = run.flip ? p * 2 * .pi : 0
        horizon = h * (home ? 0.48 : run.phase == .riding ? 0.335 : 0.28)
        focal = h * 0.64
        altitude = (home ? 2.65 : 3.9) + air * 0.44
        heading = (Self.bend(travel + 10) - Self.bend(travel)) / 10
    }

    static func bend(_ z: Double) -> Double { 4.5 * sin(z * 0.052) + 1.8 * sin(z * 0.09) }

    func project(_ v: Point) -> CGPoint {
        let s = focal / max(0.5, v.z + 6.2)
        let curve = Self.bend(travel + v.z) - Self.bend(travel) - heading * v.z
        return CGPoint(x: w/2 + (v.x - x * 0.61 + curve) * s, y: horizon + (altitude - v.y) * s)
    }

    func paint(_ ctx: inout GraphicsContext) {
        sky(ctx)
        let base = Int(floor(travel / 3))
        for i in stride(from: base + 27, through: base - 2, by: -1) {
            let z = Double(i) * 3 - travel
            let near = max(-4.5, z), far = z + 3
            if far <= near { continue }
            func strip(_ a: Double, _ b: Double, _ ink: Color) {
                ctx.polygon(ink, [project(Point(a,0,near)), project(Point(b,0,near)),
                                  project(Point(b,0,far)), project(Point(a,0,far))])
            }
            strip(-4, 4, i.isMultiple(of: 2) ? rgb(0xe9f6ff) : rgb(0xe3f2ff))
            for side in [-1.0, 1.0] {
                strip(side * 3.98, side * 4.3, .white)
                strip(side * 4.3, side * 4.52, i.isMultiple(of: 2) ? rgb(0x5356bc) : rgb(0x9fb7ed))
                strip(side * 1.24, side * 1.28, rgb(0xc9ddfc))
                let v = side * (0.5 + 3 * abs(sin(Double(i) * 7.5 + side)))
                ctx.polygon(.white, [project(Point(v,0,near)), project(Point(v+0.13,0,far)), project(Point(v-0.13,0,far))])
                let seed = sin(Double(i) * 78.23 + side)
                let tree = Point(side * (6.9 + seed), 0, z + 1.5)
                if tree.z > -3 {
                    pine(ctx, tree, 5.1 + seed * 1.55)
                    if i.isMultiple(of: 3) { pine(ctx, tree + Point(4 * side,0,0), 8 - seed) }
                }
                if i.isMultiple(of: 2), z > -3 {
                    let post = side * 4.12
                    func stake(_ lo: Double, _ hi: Double, _ color: Color) {
                        ctx.polygon(color, [project(Point(post-0.07,lo,z)), project(Point(post+0.07,lo,z)),
                                            project(Point(post+0.07,hi,z)), project(Point(post-0.07,hi,z))])
                    }
                    stake(0, 1.4, navy); stake(0.77, 1.34, lime)
                }
            }
            if !home {
                for j in gates.indices {
                    let d = distance(gates[j]) - travel
                    if d >= near && d < far { barrier(ctx, d, j) }
                }
                let finish = distance(gates.last! + 0.94) - travel
                if finish >= near && finish < far {
                    for col in 0..<16 {
                        let x = Double(col) * 0.5 - 4
                        for row in 0..<3 {
                            let z = finish + Double(row) * 0.5
                            ctx.polygon((col + row) % 2 == 0 ? navy : lime, [project(Point(x,0,z)),project(Point(x+0.5,0,z)),
                                project(Point(x+0.5,0,z+0.5)),project(Point(x,0,z+0.5))])
                        }
                    }
                }
            }
        }
        var shadow = [CGPoint]()
        for i in 0..<16 {
            let a = Double(i) * .pi / 8
            shadow.append(project(Point(x + 0.65 * cos(a) - 0.23, 0, 1.12 * sin(a))))
        }
        ctx.polygon(rgb(0x8291d2).opacity(0.54), shadow)
        if air == 0 && !crashed {
            var powder = Path()
            for i in 0..<52 {
                let u = (t * 1.9 + Double(i) * 0.63).truncatingRemainder(dividingBy: 1)
                let side = Double(i % 2 * 2 - 1)
                let px = x + side * u * (0.4 + Double(i % 7) * 0.21)
                let p = project(Point(px, sin(u * .pi) * Double(i % 9) * 0.07, -u * 2.65))
                let r = (1 - u) * 10 + 1
                powder.addRect(CGRect(x: p.x, y: p.y, width: r, height: r))
            }
            ctx.fill(powder, with: .color(.white))
        }
        rider(ctx)
    }

    func sky(_ ctx: GraphicsContext) {
        let sun = CGPoint(x: w * 0.73 - heading * w * 0.2, y: horizon - h * 0.105)
        let radius = min(w * 0.16, h * 0.086)
        for scale in [1.55, 1.24, 1.0] {
            let circle = (0..<48).map { i -> CGPoint in
                let a = Double(i) * .pi / 24
                return CGPoint(x: sun.x + cos(a) * radius * scale, y: sun.y + sin(a) * radius * scale)
            }
            ctx.polygon(scale == 1 ? rgb(0xffebac) : rgb(0xffad79).opacity(0.28), circle)
        }
        var stars = Path()
        for i in 0..<85 {
            let r = Double(1 + i % 2)
            stars.addRect(CGRect(x: w * Double(i*71%89)/89, y: horizon * Double(i*43%97)/97, width: r, height: r))
        }
        ctx.fill(stars, with: .color(.white.opacity(0.66)))
        for i in -2...6 {
            let px = (Double(i) * 0.29 - heading * 0.31) * w
            let peak = horizon - h * (0.082 + 0.06 * cos(Double(i) * 2.54))
            let span = w * 0.38, base = horizon + h * 0.045
            func m(_ dx: Double, _ dy: Double) -> CGPoint { CGPoint(x: px + dx * span, y: peak + dy * (base - peak)) }
            ctx.polygon(rgb(0x8585d9), [m(-1,1),m(0,0),m(1,1)])
            ctx.polygon(rgb(0x444a9b), [m(0,0),m(1,1),m(0.23,1),m(-0.06,0.51)])
            ctx.polygon(rgb(0xffebde), [m(-0.51,0.51),m(0,0),m(0.42,0.42),m(0.08,0.25),m(-0.05,0.48),m(-0.18,0.27)])
        }
        let y = horizon + h * 0.026
        ctx.polygon(rgb(0xb0c9f3), [CGPoint(x:0,y:y),CGPoint(x:w,y:y),CGPoint(x:w,y:h),CGPoint(x:0,y:h)])
    }

    func pine(_ ctx: GraphicsContext, _ root: Point, _ height: Double) {
        let foot = project(root), span = height * focal * 0.32 / (root.z + 6.2)
        guard foot.x > -span && foot.x < w + span else { return }
        let far = root.z > 32
        let deep = far ? rgb(0x535da4) : rgb(0x202962)
        let light = far ? rgb(0x8188ce) : rgb(0x4651a1)
        func p(_ x: Double, _ y: Double, _ z: Double) -> CGPoint { project(root + Point(x,y,z) * height) }
        ctx.polygon(rgb(0xa5bfea), [p(-0.1,0,0),p(0.14,0,0),p(-0.7,0,-0.25)])
        for j in 0..<(far ? 1 : 3) {
            let a = Double(j) * 0.24, r = 0.28 - Double(j) * 0.05
            let tip = p(0, far ? 1 : a + 0.55, 0), l = p(-r,a,0), mid = p(0,a,-r), right = p(r,a,0)
            ctx.polygon(deep, [l,tip,right,mid]); ctx.polygon(light, [tip,mid,right])
            if !far {
                ctx.polygon(frost, [p(-r*0.66,a+0.19,0),tip,p(r*0.69,a+0.18,0),p(0,a+0.14,-r*0.72)])
                ctx.polygon(rgb(0x9eafef), [p(-r*0.66,a+0.19,0),tip,p(0,a+0.14,-r*0.72)])
            }
        }
    }

    func barrier(_ ctx: GraphicsContext, _ z: Double, _ i: Int) {
        let (l,r) = beams[i]
        func p(_ x: Double, _ y: Double, _ dz: Double = 0) -> CGPoint { project(Point(x,y,z+dz)) }
        ctx.polygon(rgb(0x9baada), [p(l,0),p(r,0),p(r-0.36,0,-0.48),p(l-0.36,0,-0.48)])
        for a in [l+0.09,r-0.09] { ctx.polygon(navy, [p(a-0.08,0),p(a+0.08,0),p(a+0.08,1.05),p(a-0.08,1.05)]) }
        ctx.polygon(rgb(0xff9e55), [p(l,0.88),p(r,0.88),p(r,0.88,0.28),p(l,0.88,0.28)])
        ctx.polygon(flame, [p(l,0.21),p(r,0.21),p(r,0.88),p(l,0.88)])
        for j in 0..<Int(r-l) {
            let a = l + Double(j)
            ctx.polygon(.white, [p(a+0.08,0.25),p(a+0.38,0.25),p(a+0.83,0.84),p(a+0.53,0.84)])
        }
    }

    func rider(_ ctx: GraphicsContext) {
        let yaw = home ? -0.44 : 2.39 + lean - air * 0.39
        let roll = home ? 0.23 : crashed ? -1.36 : -lean * 0.44 + air * 0.23
        let pitch = home ? 0.12 : -spin + air * 0.31
        let cy = cos(yaw), sy = sin(yaw), cr = cos(roll), sr = sin(roll), cp = cos(pitch), sp = sin(pitch)
        let origin = Point(x, (crashed ? 0.65 : 0.83) + air * 2.12, 0)
        var faces: [(depth: Double, ink: Color, points: [CGPoint])] = []
        faces.reserveCapacity(300)
        func face(_ ink: Color, _ vertices: [Point]) {
            var depth = 0.0
            let points = vertices.map { p -> CGPoint in
                let a = p.x * cy - p.z * sy, b = p.x * sy + p.z * cy
                let c = p.y - 0.83, y = a * sr + c * cr
                let v = Point(a * cr - c * sr, y * cp - b * sp, y * sp + b * cp)
                depth += v.z - v.y * (home ? 0.14 : (altitude - origin.y) / 6.2)
                if home {
                    let scale = min(w * 0.39, h * 0.28) * 4 / (4 + v.z)
                    return CGPoint(x: w * (w > h ? 0.73 : 0.445) + v.x * scale,
                                   y: h * 0.53 + (0.07 - v.y) * scale)
                }
                return project(origin + v)
            }
            faces.append((depth / Double(points.count), ink, points))
        }
        // Join two elliptical rings with flat-shaded faces. The ring centres
        // follow the knees, elbows and spine as the rider compresses on takeoff.
        func sleeve(_ low: Point, _ high: Point, _ r: Double, _ end: Double, _ ratio: Double, _ palette: [Color]) {
            var bottom = [Point](), top = [Point]()
            let tilt = atan2(low.x - high.x, high.y - low.y)
            for i in 0..<8 {
                let theta = (Double(i) + 0.5) * .pi / 4
                let u = Point(cos(theta) * cos(tilt), cos(theta) * sin(tilt), sin(theta) * ratio)
                bottom.append(low + r * u); top.append(high + end * u)
            }
            face(palette[0], bottom); face(palette[2], top)
            for i in 0..<8 {
                let j = (i + 1) % 8
                let shade = cos(Double(j) * .pi / 4 + yaw + 0.46)
                face(palette[shade > 0.42 ? 2 : shade < -0.42 ? 0 : 1], [bottom[i],bottom[j],top[j],top[i]])
            }
        }
        let dark = [rgb(0x090e28),navy,rgb(0x313a82)], pants = [navy,rgb(0x373489),rgb(0x5e61d2)]
        let jacket = [rgb(0xcd2342),flame,rgb(0xff942a)], neon = [rgb(0x8cb928),lime,rgb(0xfaff91)]
        let tuck = home ? 0.74 : air + sin(t * 9) * 0.09
        let hip = Point(-0.09, 0.77 - tuck * 0.15, 0.09)
        let neck = Point(0.14 + lean * 0.2, hip.y + 0.56, -0.14 - tuck * 0.08)
        let deck = [(-1.05,0.18,0.1),(-0.96,0.09,0.19),(-0.73,0.05,0.2),(-0.57,0.05,0.19),
                    (0.57,0.05,0.19),(0.73,0.05,0.2),(0.96,0.09,0.19),(1.05,0.18,0.1)]
        for i in 1..<deck.count {
            let (a,b,c) = deck[i-1], (d,e,f) = deck[i]
            face(i == 3 || i == 5 ? navy : lime, [Point(a,b,c),Point(d,e,f),Point(d,e,-f),Point(a,b,-c)])
            for s in [-1.0,1.0] {
                face(navy, [Point(a,b,c*s),Point(d,e,f*s),Point(d,e-0.055,f*s),Point(a,b-0.055,c*s)])
            }
        }
        for s in [-1.0,1.0] {
            let foot = Point(s * 0.38,0.06,-0.04)
            let knee = Point(s * 0.41 + 0.05,0.46 - tuck * 0.065,-0.23)
            sleeve(foot, foot + Point(0,0.15,0), 0.14,0.13,1.52,dark)
            sleeve(foot + Point(0,0.14,0), knee, 0.135,0.16,1,pants)
            sleeve(knee, hip + Point(s * 0.13,0,0), 0.16,0.19,1.14,dark)
            sleeve(foot + Point(0,0.12,0), foot + Point(0,0.17,0), 0.15,0.15,1.32,neon)
            let shoulder = neck + Point(s * 0.23,-0.09,0)
            let elbow = shoulder + Point(s * 0.26,-0.2 + 0.15 * s,-0.02)
            let hand = elbow + Point(s * 0.17,0.15 * s + 0.1 * air,-0.18)
            sleeve(elbow, shoulder, 0.13,0.17,1.1,jacket)
            sleeve(hand, elbow, 0.105,0.14,1.15,jacket)
            sleeve(hand - Point(0,0.09,0), hand + Point(0,0.09,0), 0.095,0.11,1.1,dark)
        }
        sleeve(hip - Point(0,0.1,0), neck, 0.32,0.35,0.84,jacket)
        sleeve(hip + Point(0,0.02,0.19), neck + Point(0,-0.05,0.25), 0.19,0.21,0.65,dark)
        let tail = neck + Point(-0.92,0.21 + 0.09 * cos(t * 14),0.29)
        let fold = neck + Point(-0.52,0.11 + 0.08 * sin(t * 14),0.22)
        face(lime, [neck,fold,fold + Point(0,0.12,0),neck + Point(0,0.12,0)])
        face(neon[0], [fold,tail,tail + Point(0,0.09,0),fold + Point(0,0.12,0)])
        sleeve(neck, neck + Point(0,0.12,0), 0.29,0.22,1,neon)
        let head = neck + Point(0.05,0.25,-0.05)
        sleeve(head - Point(0,0.18,0),head + Point(0,0.12,0),0.22,0.27,1,dark)
        sleeve(head + Point(0,0.1,0),head + Point(0,0.22,0),0.29,0.23,1.03,neon)
        sleeve(head + Point(0,0.22,0),head + Point(0,0.27,0),0.23,0.13,1,neon)
        let lens = head + Point(0.025,0.01,-0.2)
        sleeve(lens - Point(0,0.08,0),lens + Point(0,0.08,0),0.22,0.26,0.55,[rgb(0x2673dc),rgb(0x32dafa),frost])
        face(.white, [lens + Point(-0.12,0.05,-0.15),lens + Point(0.02,0.05,-0.15),lens + Point(-0.11,-0.04,-0.15)])
        for f in faces.sorted(by: { $0.depth > $1.depth }) { ctx.polygon(f.ink, f.points) }
    }
}
