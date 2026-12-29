import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from '../build.mjs'
import { chrome } from '../cli/chrome.mjs'

// Probe pixels relative to actual control bounds, not absolute positions in
// the studio. Each modifier must survive the Swift -> Blood -> Canvas path.
test('SwiftUI layers, effects and typography in WebAssembly', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'rendering-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'Layers.swift')
  writeFileSync(file, `import SwiftUI
struct TypeLabel: View {
  @Environment(\\.dynamicTypeSize) var size
  var body: some View { Text(size.isAccessibilitySize ? "Accessible" : "Standard").font(.caption2) }
}
struct Layers: View {
  func tile<V: View>(_ key: String, @ViewBuilder _ content: () -> V) -> some View {
    Button(action: {}, label: content).accessibilityLabel(key)
  }
  var body: some View {
    VStack(spacing: 24) {
      HStack(spacing: 20) {
        tile("layers") {
          Color.clear.frame(width: 60, height: 50)
            .background(alignment: .bottomLeading) { Color.blue.frame(width: 25, height: 25) }
            .overlay(alignment: .topTrailing) { Color.red.frame(width: 20, height: 20) }
            .overlay(Color.green.frame(width: 8, height: 60))
        }
        tile("clip") { Color.black.frame(width: 60, height: 50).clipShape(.circle) }
        tile("mask") {
          Color.black.frame(width: 60, height: 50).mask(alignment: .leading) {
            LinearGradient(colors: [.black, .clear], startPoint: .leading, endPoint: .trailing)
              .frame(width: 40, height: 50)
          }
        }
        tile("blur") { Color.black.frame(width: 40, height: 40).blur(radius: 4) }
      }
      HStack(spacing: 42) {
        tile("fit") { Color.black.aspectRatio(2, contentMode: .fit).frame(width: 40, height: 40) }
        tile("fill") { Color.black.aspectRatio(CGSize(width: 2, height: 1), contentMode: .fill).frame(width: 40, height: 40) }
        HStack(spacing: -20) {
          tile("front") { Color.red.frame(width: 40, height: 40) }.zIndex(2).opacity(1)
          tile("back") { Color.blue.frame(width: 40, height: 40) }
        }
        tile("badge") {
          Image(systemName: "plus.circle.fill").resizable().scaledToFit()
            .frame(width: 72, height: 40).background(Color.red)
        }
      }
      HStack {
        tile("frost") {
          HStack(spacing: 0) { Color.black; Color.white }.frame(width: 80, height: 40)
            .background(Color.black.frame(width: 120, height: 80))
            .overlay { Rectangle().fill(.thinMaterial) }
        }
        tile("glass") { Color.clear.frame(width: 80, height: 40).glassEffect(.regular.tint(.blue).interactive(), in: .capsule) }
        tile("plain") { Color.clear.frame(width: 80, height: 40).glassEffect(.clear, in: .rect(cornerRadius: 10)) }
      }
      Button("Large") {}.font(.body.bold())
      Button("Accessibility") {}.font(.system(.body, weight: .bold)).dynamicTypeSize(.accessibility3)
      Button("Fixed") {}.font(.system(size: 17)).dynamicTypeSize(.accessibility5)
      TypeLabel().dynamicTypeSize(.accessibility1)
      TypeLabel()
      HStack {
        ForEach(["sun.max.fill", "bolt", "gearshape", "checkmark.circle.fill", "envelope", "camera", "wifi", "not.a.symbol"], id: \\.self) {
          Image(systemName: $0)
        }
      }
    }.buttonStyle(.plain)
  }
}`)
  const buildId = crypto.randomUUID()
  const { html } = await build({ files: [file], images: [], root: 'Layers', device: 'phone', buildId, command: 'export' })
  const page = join(dir, 'layers.html')
  writeFileSync(page, html)
  const browser = chrome()
  t.after(() => browser.close())
  await browser.load(pathToFileURL(page).href, buildId)
  const state = await browser.act('inspect', [])
  const bounds = Object.fromEntries(state.controls.map(c => [c.label, c]))
  assert.deepEqual([bounds.layers.width, bounds.layers.height], [60, 50])
  assert.equal(bounds.back.x - bounds.front.x, 20, 'zIndex must not change placement')
  assert.ok(state.controls.indexOf(bounds.back) < state.controls.indexOf(bounds.front))
  assert.equal(bounds.Large.height, bounds.Fixed.height)
  assert.ok(bounds.Accessibility.height > 2 * bounds.Large.height)
  const samples = await browser.evaluate((bounds, points) => {
    const ctx = document.getElementById('canvas').getContext('2d')
    return points.map(([key,x,y]) => {
      const b = bounds[key]
      return [...ctx.getImageData((b.x+x)*2, (b.y+y)*2, 1, 1).data].slice(0,3)
    })
  }, bounds, [
    ['layers',5,45], ['layers',55,5], ['layers',30,-2], ['layers',5,5],
    ['clip',5,5], ['clip',30,25], ['mask',2,25], ['mask',20,25], ['mask',50,25],
    ['blur',-2,20], ['blur',20,20], ['fit',20,5], ['fit',20,15], ['fill',-10,20],
    ['back',5,10], ['frost',5,20], ['frost',38,20], ['glass',40,20], ['plain',40,20],
    ['badge',10,20], ['badge',36,20], ['badge',44,12],
  ])
  const white = [255,255,255], black = [0,0,0], red = [255,59,48]
  assert.deepEqual(samples.slice(0,6), [[0,136,255],red,[52,199,89],white,white,black])
  assert.ok(samples[6][0] < 30 && Math.abs(samples[7][0] - 128) < 10 && samples[8][0] === 255, 'alpha mask')
  assert.ok(samples[9][0] > 100 && samples[9][0] < 250, 'blur outside original bounds')
  assert.deepEqual(samples.slice(10,15), [black,white,black,black,red])
  assert.ok(samples[15][0] > 0 && samples[16][0] > samples[15][0] + 30, `material diffuses the backdrop: ${samples.slice(15,17)}`)
  assert.ok(samples[17][0] + 80 < samples[18][0] && samples[17][2] > 200, 'glass uses its blue tint')
  assert.deepEqual(samples.slice(19), [red,red,black], 'aspect-fitted symbol with a transparent cutout')
  assert.deepEqual(state.missingSymbols, ['not.a.symbol'])
  assert.ok(state.texts.includes('Accessible') && state.texts.includes('Standard'))
  const scaled = await browser.evaluate(() => {
    window.preview['type-size']('accessibility3')
    return window.preview.inspect()
  })
  assert.ok(!scaled.texts.includes('Standard'))
  assert.equal(scaled.controls.find(c => c.label === 'Large').height, bounds.Accessibility.height)
  assert.equal(scaled.controls.find(c => c.label === 'Fixed').height, bounds.Fixed.height)
})

test('glass spacing, interaction and animated identities with and without WebGL', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'glass-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'Lenses.swift')
  writeFileSync(file, `import SwiftUI
struct Lenses: View {
  @Namespace var lenses
  @State var wide = false
  @State var joined = false
  @State var expanded = true
  var body: some View {
    VStack(spacing: 32) {
      GlassEffectContainer(spacing: 30) {
        HStack(spacing: wide ? 36 : 20) {
          if expanded {
            Button("A") {}.frame(width: 64, height: 64).glassEffect(.regular.interactive())
              .glassEffectID(1, in: lenses).glassEffectUnion(id: joined ? 1 : nil, namespace: lenses)
          } else {
            Button("A") {}.frame(width: 64, height: 64).glassEffect().glassEffectID(1, in: lenses)
          }
          if expanded {
            Button("B") {}.frame(width: 64, height: 64).glassEffect()
              .glassEffectID(2, in: lenses).glassEffectUnion(id: joined ? 1 : nil, namespace: lenses)
              .glassEffectTransition(.matchedGeometry)
          }
        }.buttonStyle(.plain)
      }
      Button("Space") { wide.toggle() }.buttonStyle(.glass(.clear))
      Button("Join") { joined.toggle() }.buttonStyle(GlassProminentButtonStyle())
      Button("Toggle") { withAnimation(.linear(duration: 1)) { expanded.toggle() } }
      if expanded {
        Text("Fade").padding().glassEffect().glassEffectTransition(.materialize)
        Text("Instant").padding().glassEffect().glassEffectTransition(.identity)
      }
    }.frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.black)
  }
}`)
  const buildId = crypto.randomUUID(), page = join(dir, 'glass.html')
  const { html } = await build({ files: [file], images: [], root: 'Lenses', device: 'phone', buildId, command: 'export' })
  writeFileSync(page, html)
  for (const backend of ['webgl2', 'canvas2d']) await t.test(backend, async t => {
    const browser = chrome(backend === 'webgl2' ? ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] : ['--disable-webgl'])
    t.after(() => browser.close())
    await browser.load(pathToFileURL(page).href, buildId)
    const state = await browser.act('freeze', [])
    assert.equal(state.glassBackend, backend)
    const a = state.controls.find(c => c.label === 'A')
    const red = (x, y) => browser.evaluate((x,y) => document.querySelector('#canvas').getContext('2d').getImageData(2*x,2*y,1,1).data[0], x,y)
    const y = a.y+a.height/2, x = a.x+a.width/2
    assert.ok(await red(state.width/2,y) > 100, 'neighboring lenses fuse across a 20 pt gap')
    const rest = await red(x+16,y)
    await browser.evaluate(() => {
      const el = document.querySelector('[aria-label="A"]'), box = el.getBoundingClientRect()
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles:true, isPrimary:true, buttons:1,
        clientX:box.left+box.width/2, clientY:box.top+box.height/2 }))
      window.preview.advance(120)
    })
    assert.ok(await red(x+16,y) > rest+6, 'press brightens interactive glass')
    await browser.evaluate(() => {
      document.querySelector('#screen').dispatchEvent(new PointerEvent('pointercancel', { isPrimary:true }))
      window.preview.advance(250)
    })
    assert.equal(await red(x+16,y), rest)
    await browser.act('tap',['Space'])
    assert.ok(await red(state.width/2,y) < 10, '36 pt exceeds the container spacing')
    await browser.act('tap',['Join'])
    assert.ok(await red(state.width/2,y) > 100, 'union spans even a wide gap')
    await browser.act('tap',['Join']); await browser.act('tap',['Space'])
    const start = await browser.act('tap',['Toggle'])
    assert.ok(start.animating && !start.controls.some(c => c.label === 'B'))
    const mid = await browser.act('advance',[500]), end = await browser.act('advance',[550])
    const left = s => s.controls.find(c => c.label === 'A').x
    assert.equal(mid.controls.find(c => c.label === 'A').width, a.width, 'same ID moves between branches without shrinking')
    assert.ok(Math.abs(left(mid)-(left(state)+left(end))/2) < 1 && left(end)>left(state)+35)
    assert.equal(end.animating, false)
    await browser.act('tap',['Toggle'])
    assert.equal((await browser.act('advance',[1050])).controls.filter(c => c.label === 'B').length, 1)
  })
})
