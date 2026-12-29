import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from '../build.mjs'
import { chrome } from '../cli/chrome.mjs'

test('Swift bindings, focus, gestures and scrolling in an exported preview', { timeout: 120000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'bloodtest-input-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'InputView.swift'), page = join(dir, 'index.html')
  writeFileSync(file, String.raw`import SwiftUI
struct InputView: View {
    enum Field: Hashable { case name, password }
    @FocusState var field: Field?
    @FocusState var editing: Bool
    @State var name = ""
    @State var password = ""
    @State var notes = ""
    @State var result = ""
    @State var level = 2.0
    @State var date = Date(timeIntervalSince1970: 0)
    @State var scale = 100
    @State var angle = 0
    @State var ends = 0
    var body: some View {
        VStack {
            TextField("Name", text: $name).focused($field, equals: .name)
                .onSubmit { field = .password }
            SecureField("Passcode", text: $password).focused($field, equals: .password)
                .onSubmit { result = "Saved \(name): \(password.count)"; field = nil }
            TextEditor(text: $notes).focused($editing).frame(height: 72).accessibilityLabel("Notes")
            Button("Edit name") { field = .name }
            Text(editing ? "Writing" : result)
            Slider(value: $level, in: 0...10, step: 2) { Text("Level") }
            Text("Level: \(Int(level))")
            DatePicker("Day", selection: $date, in: Date(timeIntervalSince1970: 0)..., displayedComponents: .date)
            DatePicker("Time", selection: $date, displayedComponents: .hourAndMinute)
            DatePicker("Both", selection: $date)
            Text("Scale: \(scale) Angle: \(angle) Ends: \(ends)").frame(width: 320, height: 80)
                .gesture(MagnificationGesture().onChanged { scale = Int(($0 * 100).rounded()) }.onEnded { _ in ends += 1 })
                .simultaneousGesture(RotateGesture().onChanged { angle = Int($0.rotation.degrees.rounded()) }.onEnded { _ in ends += 1 })
                .accessibilityLabel("Pad")
            ScrollView { ForEach(0..<50) { i in Text("Row \(i)") } }.frame(height: 100)
        }.padding()
    }
}`)
  const buildId = crypto.randomUUID()
  const { html } = await build({ files: [file], images: [], device: 'phone', buildId, command: 'export' })
  writeFileSync(page, html)
  const browser = chrome()
  t.after(() => browser.close())
  await browser.load(pathToFileURL(page).href, buildId)
  const fill = (key, value) => browser.act('fill', [key, value])
  const control = (state, label) => state.controls.find(c => c.label === label)
  const active = () => browser.evaluate(() => document.activeElement.getAttribute('aria-label'))

  await t.test('programmatic and user focus, Return, multiline text and secure redaction', async () => {
    await browser.act('tap', ['Edit name'])
    assert.equal(await active(), 'Name')
    await fill('Name', 'Zoë')
    await browser.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })))
    assert.equal(await active(), 'Passcode')
    const state = await fill('Passcode', 'p🐈ss\n')
    assert.ok(state.texts.includes('Saved Zoë: 4'))
    assert.ok(!JSON.stringify(state).includes('p🐈ss'))
    assert.equal(control(state, 'Passcode').focused, false)
    assert.equal(await active(), null)
    const multi = await fill('Notes', 'one\ntwo\n')
    assert.ok(multi.texts.includes('Writing'))
    assert.equal(control(multi, 'Notes').value, 'one\ntwo\n')
    assert.equal(control(multi, 'Notes').height, 72)
    assert.ok(!(await fill('Name', 'Ada')).texts.includes('Writing'))
  })

  await t.test('range snapping, date validation, bounds and hidden components', async () => {
    const native = await browser.evaluate(() => {
      const slider = document.querySelector('#targets input[type=range]')
      slider.value = '8'
      slider.dispatchEvent(new Event('input'))
      const day = document.querySelector('#targets input[type=date]')
      day.focus()
      day.value = '2024-03-05'
      day.dispatchEvent(new Event('input'))
      day.value = ''
      day.dispatchEvent(new Event('input'))
      day.blur()
      // Both controls send a numeric range. Only a slider paints a track;
      // the date field keeps its filled background above the center line.
      const { texts, controls } = preview.inspect()
      const ctx = document.querySelector('#canvas').getContext('2d')
      const field = role => {
        const c = controls.find(c => c.role === role)
        return [...ctx.getImageData((c.x + c.width/2)*2, (c.y + 5)*2, 1, 1).data]
      }
      return { texts, day: day.value, dateBackground: field('date'), sliderBackground: field('slider') }
    })
    assert.notDeepEqual(native.dateBackground, native.sliderBackground)
    assert.ok(native.texts.includes('Level: 8'))
    assert.equal(native.day, '2024-03-05')
    assert.ok((await fill('Level', '5.7')).texts.includes('Level: 6'))
    assert.ok((await fill('Level', '40')).texts.includes('Level: 10'))
    await assert.rejects(fill('Level', 'bad'), /numeric/)
    await assert.rejects(fill('Day', '2023-02-29'), /ISO/)
    await fill('Day', '2024-02-29')
    assert.equal(control(await fill('Time', '17:42'), 'Both').value, '2024-02-29T17:42')
    assert.equal(control(await fill('Day', '2000-01-01'), 'Both').value, '2000-01-01T17:42')
    assert.equal(control(await fill('Day', '1969-12-31'), 'Both').value, '1970-01-01T00:00')
    assert.equal(control(await fill('Both', '2026-06-15T08:00'), 'Time').value, '08:00')
  })

  await t.test('pinch and rotation share a pointer pair; release starts and a new input stops inertia', async () => {
    const state = await browser.evaluate(() => {
      preview.pinch('Pad', 1.25)
      preview.rotate('Pad', Math.PI / 4)
      return preview.inspect()
    })
    assert.ok(state.texts.includes('Scale: 125 Angle: 45 Ends: 2'))
    const [texts, before, after, stopped] = await browser.evaluate(async () => {
      const targets = document.getElementById('targets')
      // Synthetic pointers cannot acquire native capture. Route their captured
      // moves and releases to the same persistent container as a real touch.
      targets.setPointerCapture = () => {}
      const pointer = (el, type, id, x, y) => el.dispatchEvent(new PointerEvent('pointer' + type, {
        bubbles: true, pointerId: id, isPrimary: id === 1, pointerType: 'touch', clientX: x, clientY: y,
      }))
      const pad = targets.querySelector('[aria-label=Pad]')
      const { left, top } = pad.getBoundingClientRect()
      pointer(pad, 'down', 1, left+30, top+10)
      pointer(pad, 'down', 2, left+60, top+10)
      pointer(targets, 'move', 2, left+30, top+70)
      pointer(targets, 'up', 2, left+30, top+70)
      pointer(targets, 'up', 1, left+30, top+10)
      const texts = preview.inspect().texts
      const scroll = targets.querySelector('[data-role=scroll]')
      const { x, y } = scroll.getBoundingClientRect()
      const offset = () => preview.inspect().controls.find(c => c.role === 'scroll').offset
      pointer(scroll, 'down', 1, x+15, y+75)
      pointer(targets, 'move', 1, x+15, y+35)
      pointer(targets, 'up', 1, x+15, y+35)
      const before = offset()
      // Under CPU contention the first RAF timestamps can precede release.
      const deadline = performance.now() + 500
      while (offset() === before && performance.now() < deadline) await new Promise(requestAnimationFrame)
      const after = offset()
      preview.scroll('Scroll', -10000)
      await new Promise(requestAnimationFrame)
      return [texts, before, after, offset()]
    })
    assert.ok(texts.includes('Scale: 200 Angle: 90 Ends: 4'))
    assert.ok(after > before && before > 0, JSON.stringify({ before, after, stopped }))
    assert.equal(stopped, 0)
  })
})
