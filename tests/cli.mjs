import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import test from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

const cli = join(import.meta.dirname, '../bloodtest')
const flags = ['--json', '--session', `cli-test-${process.pid}`]

function invoke(status, ...args) {
  const result = spawnSync(cli, [...args, ...flags], { encoding: 'utf8', timeout: 90000 })
  assert.equal(result.status, status, result.error?.message || result.stderr || result.stdout)
  return JSON.parse(result.stdout)
}

test('rejects malformed commands before looking for a session', () => {
  assert.match(invoke(1, 'drag', 'Knob', '-3', 'NaN').error, /numeric/)
  assert.match(invoke(1, 'scroll', 'Shelf', 'Infinity').error, /numeric/)
  assert.match(invoke(1, 'screenshot').error, /--output/)
  assert.match(invoke(1, 'export', 'Screen.swift', '--output', 'Screen.swift').error, /overwrite/)
  assert.match(invoke(1, 'device', 'watch').error, /phone/)
})

test('hot builds, named snapshots and simulated time survive actual Swift edits', { timeout: 180000 }, async t => {
  const manifest = invoke(0, 'capabilities')
  assert.ok(manifest.types.includes('StateObject') && manifest.functions.includes('interactiveSpring'))
  const dir = mkdtempSync(join(tmpdir(), 'preview-hot-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'Clock.swift')
  const source = String.raw`import SwiftUI
final class Model: ObservableObject { @Published var name = "" }
struct Name: View {
  @ObservedObject var model: Model
  var body: some View { TextField("Name", text: $model.name) }
}
struct ContentView: View {
  @StateObject private var model = Model()
  @State private var count = 0
  @State private var done = false
  @AppStorage("saved") private var saved = 0
  @Environment(\.dynamicTypeSize) var size
  var body: some View {
    VStack {
      Name(model: model)
      Text("\(model.name): \(count)/\(saved)")
      Text(size.isAccessibilitySize ? "Big" : "Standard")
      Button("Add") { count += 1; saved += 2 }
        .offset(x: CGFloat(count * 80)).animation(.linear(duration: 1), value: count)
      Text(done ? "Done" : "Waiting").task(id: count) {
        if count > 0 { try? await Task.sleep(for: .milliseconds(500)); done = true }
      }
    }
  }
}`
  writeFileSync(file, source)
  const server = spawn(cli, ['run', file, '--hot', ...flags], {
    env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(() => server.kill())
  const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]()
  assert.ifError(JSON.parse((await lines.next()).value).error)
  assert.match(invoke(1, 'advance', '1').error, /freeze/i)
  invoke(0, 'freeze')
  const x = result => result.controls.find(c => c.label === 'Add').x
  const start = x(invoke(0, 'fill', 'Name', 'Ada'))
  assert.equal(x(invoke(0, 'tap', 'Add')), start)
  const quarter = invoke(0, 'advance', '250')
  assert.ok(Math.abs(x(quarter) - start - 20) < 0.01)
  assert.equal(x(invoke(0, 'inspect')), x(quarter))
  assert.ok(invoke(0, 'advance', '249').texts.includes('Waiting'))
  assert.ok(invoke(0, 'advance', '2').texts.includes('Done'))
  assert.equal(invoke(0, 'advance', '500').animating, false)
  assert.ok(invoke(0, 'type-size', 'accessibility2').texts.includes('Big'))
  invoke(0, 'theme', 'dark')
  assert.equal(invoke(0, 'snapshot', 'first').skipped, 0)
  invoke(0, 'tap', 'Add')
  invoke(0, 'theme', 'light')
  invoke(0, 'resume')
  const restored = invoke(0, 'restore', 'first')
  assert.ok(restored.dark && restored.frozenAt !== null && restored.texts.includes('Ada: 1/2'), JSON.stringify(restored))
  assert.match(invoke(1, 'restore', 'missing').error, /Unknown snapshot/)
  writeFileSync(file, 'import UIKit\n' + source)
  const issue = invoke(1, 'inspect').diagnostics[0]
  assert.equal(issue.kind, 'unsupported', JSON.stringify(issue))
  assert.equal(issue.line, 1)
  writeFileSync(file, source.replace('"Add"', '"Next"'))
  assert.ok(invoke(0, 'tap', 'Next').texts.includes('Ada: 2/4'))
  invoke(0, 'stop')
})

test('a watched session persists browser state and invalidates failed builds', { timeout: 180000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'preview-cli-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, '.build'))
  writeFileSync(join(dir, '.build', 'Ignored.swift'), 'not valid Swift')
  const images = join(dir, 'Assets.xcassets', 'Badge.imageset')
  mkdirSync(images, { recursive: true })
  writeFileSync(join(images, 'Contents.json'), JSON.stringify({ images: [{ filename: 'red.png', scale: '2x' }] }))
  // 8 × 4 red PNG, intrinsic size 4 × 2 points.
  writeFileSync(join(images, 'red.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAEUlEQVQI12P8z4AdMDFQTQIAZJEBB3IAL7EAAAAASUVORK5CYII=', 'base64'))
  const file = join(dir, 'Counter.swift')
  const source = `import SwiftUI
struct Counter: View {
  @State var count = 0
  @State var name = ""
  var body: some View {
    VStack {
      Button {} label: { Image("Badge") }
      TextField("Name", text: $name)
      Text("Hello \\(name)")
      Button("Add") { count += 1 }
      Text("Swipe").gesture(DragGesture().onEnded { count = Int($0.translation.width) })
      Text("Total: \\(count)")
      TimerLabel()
    }
  }
}`
  writeFileSync(file, source)
  writeFileSync(join(dir, 'Timer.swift'), `import SwiftUI
struct TimerLabel: View {
  @State var active = false
  @State var result = "Waiting"
  @State var cancelled = false
  var body: some View {
    Button("Start") { active = true }
    Text(cancelled ? "Cancelled" : "Pending")
    Text(result).task(id: active) {
      if active {
        let start = Date()
        try? await Task.sleep(for: .milliseconds(80))
        result = Date().timeIntervalSince(start) >= 0.075 ? "Ready" : "Too soon"
      } else {
        do { try await Task.sleep(nanoseconds: 10_000_000_000) }
        catch { cancelled = true }
      }
    }
  }
}`)
  const server = spawn(cli, ['run', dir, '--root', 'Counter', '--watch', ...flags], {
    env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(() => server.kill())
  const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]()
  const start = JSON.parse((await lines.next()).value)
  assert.ifError(start.error)
  assert.match(invoke(1, 'run', file).error, /Session already running/)
  assert.equal((await fetch(start.url + 'stop')).status, 404)
  assert.equal((await fetch(start.url, { method: 'POST' })).status, 405)
  const page = await (await fetch(start.url)).text()
  assert.ok(page.length < 250_000, 'The studio must load without downloading the Swift runtime')
  const parts = page.match(/\/wasm\/[a-f0-9]+/g)
  const first = await fetch(new URL(parts[0], start.url), { headers: { 'Accept-Encoding': 'br' } })
  assert.match(first.headers.get('cache-control'), /private.*immutable/)
  assert.equal(first.headers.get('content-encoding'), 'br')
  assert.equal(Buffer.from(await first.arrayBuffer()).subarray(0, 4).toString(), '\0asm')
  const badge = invoke(0, 'inspect').controls.find(c => c.label === 'Badge')
  assert.deepEqual([badge.width, badge.height], [4, 2])
  assert.ok(invoke(0, 'fill', 'Name', 'Zoë 🛫').texts.includes('Hello Zoë 🛫'))
  let state = invoke(0, 'tap', 'Start')
  for (let i = 0; i < 10 && state.texts.includes('Waiting'); i++) {
    await wait(80)
    state = invoke(0, 'inspect')
  }
  assert.ok(state.texts.includes('Cancelled') && state.texts.includes('Ready'), JSON.stringify(state.texts))
  assert.equal(invoke(0, 'tap', 'Add').buildId, start.buildId)
  assert.ok(invoke(0, 'inspect').texts.includes('Total: 1'))
  assert.ok(invoke(1, 'tap', 'Absent').error)
  assert.ok(invoke(0, 'drag', 'Swipe', '-21', '3').texts.includes('Total: -21'))
  const tablet = invoke(0, 'device', 'tablet')
  assert.equal(tablet.device, 'tablet')
  assert.equal(invoke(0, 'device', 'rotate').height, tablet.width)
  const output = join(dir, 'preview.png')
  symlinkSync(file, output)
  invoke(0, 'screenshot', '--output', output)
  assert.equal(readFileSync(output).subarray(1, 4).toString(), 'PNG')
  assert.equal(statSync(output).mode & 0o777, 0o600)
  assert.equal(readFileSync(file, 'utf8'), source)
  const steps = join(dir, 'steps.json')
  writeFileSync(steps, JSON.stringify([['tap', 'Add'], ['tap', 'Add'], ['fill', 'Name', '</script>']]))
  const replay = invoke(0, 'replay', steps)
  assert.ok(replay.texts.includes('Total: 2') && replay.texts.includes('Hello </script>'))
  assert.equal(replay.buildId, start.buildId)
  assert.equal((await fetch(replay.url, { method: 'POST' })).status, 405)
  writeFileSync(file, source.replace('"Add"', '"Increase"'))
  const changed = invoke(0, 'tap', 'Increase')
  assert.notEqual(changed.buildId, start.buildId)
  assert.ok(changed.texts.includes('Total: 1'))
  const nextPage = await (await fetch(start.url)).text()
  const stale = parts.find(path => !nextPage.includes(path))
  assert.ok(stale, 'A changed app must have a new download URL')
  assert.equal((await fetch(new URL(stale, start.url))).status, 404)
  assert.equal((await fetch(replay.url)).status, 410)
  assert.match(invoke(1, 'replay', steps).error, /Unknown control/)
  assert.ok(invoke(0, 'inspect').texts.includes('Total: 0'))
  assert.match(invoke(1, 'tap', 'Add').error, /Unknown control/)

  rmSync(join(images, 'red.png'))
  assert.deepEqual(invoke(0, 'inspect').missingAssets, ['Badge'])
  const bad = join(dir, 'Bad.swift')
  writeFileSync(bad, 'func broken() { missingValue() }')
  const failed = invoke(1, 'inspect')
  assert.match(failed.error, /Bad\.swift:1:\d+: error: .*missingValue/)
  assert.equal(failed.diagnostics[0].kind, 'swift')
  assert.notEqual(failed.buildId, start.buildId)
  assert.equal((await fetch(start.url)).status, 500)
  invoke(1, 'screenshot', '--output', output + '.failed')
  assert.ok(!existsSync(output + '.failed'))
  rmSync(bad)
  const restored = invoke(0, 'inspect')
  assert.notEqual(restored.buildId, start.buildId)
  assert.ok(restored.texts.includes('Total: 0'))
  const exited = once(server, 'exit')
  invoke(0, 'stop')
  assert.equal((await exited)[0], 0)
  assert.match(invoke(1, 'inspect').error, /No running session/)
})

test('list navigation, sheets and replay share edits but isolate covered controls', async t => {
  const examples = join(import.meta.dirname, '../examples')
  const server = spawn(cli, ['run', join(examples, 'Library.swift'), ...flags], {
    env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(() => server.kill())
  const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]()
  assert.ifError(JSON.parse((await lines.next()).value).error)
  const shelf = state => state.controls.find(c => c.id === 'Shelf')
  const initial = invoke(0, 'inspect')
  assert.deepEqual(initial.missingSymbols, [])
  assert.ok(!initial.texts.includes('Paper Trails'))
  assert.match(invoke(1, 'tap', 'Paper Trails').error, /Unknown/)
  const bottom = invoke(0, 'scroll', 'Shelf', '10000')
  assert.ok(shelf(bottom).offset > 0)
  assert.equal(shelf(bottom).offset, shelf(bottom).maxOffset)
  assert.ok(bottom.texts.includes('Paper Trails') && !bottom.texts.includes('Night Signals'))
  invoke(0, 'tap', 'Paper Trails')
  assert.match(invoke(1, 'tap', 'Decrement Page 0').error, /Disabled/)
  const sheet = invoke(0, 'tap', 'Edit note')
  assert.ok(!sheet.texts.includes('Paper Trails'))
  assert.match(invoke(1, 'tap', 'Back').error, /Unknown/)
  assert.ok(invoke(0, 'tap', 'Close').texts.includes('Notebook'))
  const detail = invoke(0, 'replay', join(examples, 'library.json'))
  assert.ok(detail.controls.find(c => c.label === 'Favorite').checked)
  assert.ok(detail.texts.includes('Read chapter two next.'))
  const restored = invoke(0, 'tap', 'Back')
  assert.equal(shelf(restored).offset, shelf(bottom).offset)
  assert.ok(restored.controls.find(c => c.id === 'Paper Trails').label.includes('Page 1 of 240'))
  assert.ok(invoke(0, 'tap', 'Paper Trails').texts.includes('Read chapter two next.'))
  invoke(0, 'tap', 'Back')
  const top = invoke(0, 'scroll', 'Shelf', '-10000')
  assert.equal(shelf(top).offset, 0)
  assert.ok(top.texts.includes('257 pages read'))
  invoke(0, 'stop')
})

test('selects a private preview, tracks async model writes and animates hit targets', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'preview-model-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'Panel.swift')
  const source = `import SwiftUI
@Observable private class Model {
  var ready = false
  var moved = false
}
private struct Panel: View {
  @Environment(Model.self) var model
  @State var changes = 0
  var body: some View {
    @Bindable var settings = model
    VStack {
      Text(model.ready ? "Ready" : "Idle")
      Text("Changes: \\(changes)").onChange(of: model.ready) { old, new in
        changes += !old && new ? 1 : 10
      }
      Button("Fetch") {
        Task {
          try? await Task.sleep(for: .milliseconds(300))
          model.ready = true
        }
      }
      Toggle("Move", isOn: $settings.moved)
      Button("Dot") { withAnimation(.linear(duration: 0.4)) { model.moved = false } }
        .offset(x: model.moved ? 80 : -40)
        .animation(model.moved ? .linear(duration: 1) : .linear(duration: 0.4), value: model.moved)
      Button("Other") {}.offset(y: model.moved ? 50 : 0)
    }
  }
}
// #Preview("Comment") { Text("Ignored") }
#Preview { Text("First") }
#Preview("Interactive") {
  @Previewable @State var store = Model()
  Panel().environment(store)
}`
  writeFileSync(file, source)
  const server = spawn(cli, ['run', file, '--preview', 'Interactive', ...flags], {
    env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(() => server.kill())
  const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]()
  assert.ifError(JSON.parse((await lines.next()).value).error)
  const start = invoke(0, 'inspect')
  assert.deepEqual(start.previews.map(p => [p.name, p.selected]), [['', false], ['Interactive', true]])
  assert.ok(start.texts.includes('Changes: 0'))
  assert.ok(invoke(0, 'tap', 'Fetch').texts.includes('Idle'))
  await wait(450)
  assert.ok(invoke(0, 'inspect').texts.includes('Ready'))
  const dot = state => state.controls.find(c => c.label === 'Dot').x
  const other = state => state.controls.find(c => c.label === 'Other').y
  const moving = invoke(0, 'tap', 'Move')
  assert.equal(moving.animating, true)
  assert.equal(other(moving), other(start) + 50)
  await wait(180)
  const middle = invoke(0, 'inspect')
  assert.ok(dot(start) < dot(middle) && dot(middle) < dot(start) + 120)
  await wait(850)
  const end = invoke(0, 'inspect')
  assert.equal(end.animating, false)
  assert.ok(end.texts.includes('Changes: 1'))
  assert.equal(dot(end), dot(start) + 120)
  const returning = invoke(0, 'tap', 'Dot')
  assert.ok(other(returning) > other(start) && other(returning) < other(end))
  await wait(500)
  assert.equal(dot(invoke(0, 'inspect')), dot(start))
  assert.equal(readFileSync(file, 'utf8'), source)
  invoke(0, 'stop')
})

test('gestures exchange matched views and retire exiting controls before paint finishes', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'preview-effects-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'Effects.swift')
  writeFileSync(file, `import SwiftUI
struct Effects: View {
    @Namespace private var group
    @State private var open = false
    @State private var message = "Idle"
    var body: some View {
        ZStack {
            Button("Follower") {}.frame(width: 40, height: 30)
                .matchedGeometryEffect(id: 1, in: group, properties: .position, isSource: false)
            if open {
                Button("Big") {}.frame(width: 120, height: 48).background(.blue)
                    .matchedGeometryEffect(id: 1, in: group).position(x: 270, y: 220)
            } else {
                Button("Small") {}.frame(width: 80, height: 48).background(.orange)
                    .matchedGeometryEffect(id: 1, in: group).position(x: 90, y: 120)
            }
            if open {
                Button("Close") { open = false }.padding().background(.red)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
            if message == "Dragging" { Button("Cancel") { message = "Wrong target" } }
            Text(message).frame(width: 160, height: 60).background(.green)
                .gesture(DragGesture().onChanged { _ in message = "Dragging" }
                    .onEnded { v in message = "End: \\(Int(v.location.x)),\\(Int(v.location.y))" })
                .simultaneousGesture(TapGesture(count: 2).onEnded { open.toggle() })
                .accessibilityIdentifier("Pad").position(x: 180, y: 550)
            Text("Press").onLongPressGesture(minimumDuration: 0.3) { message = "Held" }
                .position(x: 180, y: 650)
        }.animation(.linear(duration: 0.8), value: open)
    }
}`)
  const server = spawn(cli, ['run', file, ...flags], { env: { ...process.env, PORT: '0' }, stdio: ['ignore','pipe','inherit'] })
  t.after(() => server.kill())
  const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]()
  assert.ifError(JSON.parse((await lines.next()).value).error)
  const center = (state, label) => {
    const c = state.controls.find(c => c.label === label)
    return c.x + c.width / 2
  }
  assert.equal(center(invoke(0, 'inspect'), 'Small'), 90)
  assert.ok(invoke(0, 'drag', 'Pad', '17', '-28').texts.includes('End: 97,2'))
  assert.ok(invoke(0, 'hold', 'Press').texts.includes('Held'))
  const entering = invoke(0, 'tap', 'Pad')
  assert.ok(entering.animating && center(entering, 'Big') > 90 && center(entering, 'Big') < 270)
  assert.ok(Math.abs(center(entering, 'Follower') - center(entering, 'Big')) < 0.01)
  await wait(850)
  const end = invoke(0, 'inspect')
  assert.equal(center(end, 'Big'), 270)
  const closeY = state => state.controls.find(c => c.label === 'Close').y
  assert.ok(closeY(entering) > closeY(end))
  const leaving = invoke(0, 'tap', 'Close')
  assert.ok(leaving.animating && !leaving.texts.includes('Close'))
  assert.match(invoke(1, 'tap', 'Close').error, /Unknown/)
  await wait(850)
  const settled = invoke(0, 'inspect')
  assert.equal(settled.animating, false)
  assert.equal(center(settled, 'Small'), 90)
  invoke(0, 'stop')
})
