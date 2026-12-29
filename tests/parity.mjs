import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from '../build.mjs'
import { chrome } from '../cli/chrome.mjs'

const repo = join(import.meta.dirname, '..')
const ios = join(repo, 'tests/parity/ios')
const output = join(repo, '.build/parity')
const sources = ['examples/Counter.swift', 'examples/Solstice.swift', 'tests/parity/Fixtures.swift']

// Regression ceilings, not claims of visual equivalence. Ratchet these down
// after reviewing the native, browser and difference images together.
const limits = {
  Stacks: 0.005,
  Drawing: 0.005,
  ContentView: 0.0095,
  Daylight: 0.007,
  Nightfall: 0.007,
}

// Compare the canvas backing store, never the scaled device frame or studio.
// Average 4 pt tiles before comparing so a font's hinting doesn't dominate.
async function compare(png, crop) {
  const native = new Image()
  native.src = `data:image/png;base64,${png}`
  await native.decode()
  let canvas = document.getElementById('canvas')
  if (crop) {
    const screen = canvas
    canvas = document.createElement('canvas')
    canvas.width = 640; canvas.height = 480
    canvas.getContext('2d').drawImage(screen, (640-screen.width)/2, (480-screen.height)/2)
  }
  const { width, height } = canvas
  if (native.width !== width || native.height !== height) {
    throw Error(`iOS ${native.width}×${native.height}, browser ${width}×${height}`)
  }
  const diff = document.createElement('canvas')
  diff.width = width
  diff.height = height
  const ctx = diff.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(native, 0, 0)
  const expected = ctx.getImageData(0, 0, width, height).data
  const actual = canvas.getContext('2d').getImageData(0, 0, width, height).data
  // Normalize by the combined ink in both images. Empty margins contribute
  // nothing, a missing screen scores 100%, and excess ink also counts.
  let delta = 0, nativeInk = 0, browserInk = 0
  for (let y = 0; y < height; y += 8) for (let x = 0; x < width; x += 8) {
    const channels = [0, 0, 0]
    for (let j = y; j < Math.min(y + 8, height); j++) for (let i = x; i < Math.min(x + 8, width); i++) {
      const p = 4 * (j * width + i)
      for (let c = 0; c < 3; c++) {
        nativeInk += 255 - expected[p + c]
        browserInk += 255 - actual[p + c]
        channels[c] += expected[p + c] - actual[p + c]
      }
    }
    delta += Math.abs(channels[0]) + Math.abs(channels[1]) + Math.abs(channels[2])
  }
  if (!nativeInk) throw Error('Blank native reference')
  ctx.globalCompositeOperation = 'difference'
  ctx.drawImage(canvas, 0, 0)
  return { error: delta / (nativeInk + browserInk), browser: canvas.toDataURL(), diff: diff.toDataURL() }
}

function setup(t, dir, inputs, flag) {
  const hashes = inputs.map(file => {
    const hash = createHash('sha256').update(readFileSync(join(repo, file))).digest('hex')
    return `${hash}  ${file}`
  })
  assert.equal(readFileSync(join(dir, 'sources.sha256'), 'utf8').trim(), hashes.join('\n'),
    `Stale native captures. Run bash tests/simulator.sh ${flag} on a Mac and review the new images.`)
  t.diagnostic(readFileSync(join(dir, 'runtime.txt'), 'utf8').trim().replaceAll('\n', ', '))
  mkdirSync(output, { recursive: true })
  const temp = mkdtempSync(join(output, 'run-'))
  t.after(() => rmSync(temp, { recursive: true, force: true }))
  const glass = flag === '--record-glass'
  const browser = chrome(glass ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [])
  t.after(() => browser.close())
  async function check(t, root, limit) {
    const state = await browser.act('inspect', [])
    assert.deepEqual(state.missingAssets, [])
    assert.deepEqual(state.missingSymbols, [])
    assert.equal(state.animating, false, 'Parity scenes must be static')
    if (glass) assert.equal(state.glassBackend, root === 'GlassIdentity' ? null : 'webgl2')
    const result = await browser.evaluate(compare, readFileSync(join(dir, `${root}.png`), 'base64'), glass)
    for (const kind of ['browser', 'diff']) {
      writeFileSync(join(output, `${root}.${kind}.png`), Buffer.from(result[kind].split(',')[1], 'base64'))
    }
    const summary = `${root}: ${(result.error * 100).toFixed(2)}% normalized RGB error (regression limit ${(limit * 100).toFixed(2)}%)`
    t.diagnostic(summary)
    assert.ok(result.error <= limit, `${summary}. Inspect ${output}/${root}.diff.png`)
  }
  return { browser, temp, check }
}

test('Liquid Glass against the iOS compositor', async t => {
  const inputs = ['tests/parity/GlassScenes.swift', 'tests/parity/GlassCapture.swift', 'tests/parity/CropGlass.swift']
  const { browser, temp, check } = setup(t, join(repo, 'tests/parity/glass'), inputs, '--record-glass')
  const limits = { Regular: .0095, Clear: .008, Dark: .007, Tint: .0075, Identity: .005, Merge: .009, Union: .0075, Buttons: .007 }
  const names = Object.keys(limits)
  const entry = join(temp, 'Previews.swift')
  writeFileSync(entry, 'import SwiftUI\n' + names.map(name =>
    `#Preview("${name}") { GlassScene(name: "${name}") }`).join('\n'))
  const buildId = crypto.randomUUID()
  const { html, previews } = await build({ files: [join(repo, inputs[0]), entry], images: [], device: 'phone', buildId, command: 'export' })
  assert.deepEqual(previews.map(p => p.name), names)
  const page = join(temp, 'glass.html')
  writeFileSync(page, html)
  for (const { index, name } of previews) {
    await t.test(name, async t => {
      await browser.load(`${pathToFileURL(page).href}?case=${index}#preview=${index}`, buildId)
      if (name === 'Dark') await browser.act('theme', ['dark'])
      await check(t, `Glass${name}`, limits[name])
      if (name === 'Clear') {
        // The vertical stripe at x=90 appears again inside the right rim
        // of the circle. A translucent fill or blur alone cannot do this.
        const [inside, rim] = await browser.evaluate(() => {
          const canvas = document.getElementById('canvas')
          const ctx = canvas.getContext('2d')
          return [110,120].map(x => ctx.getImageData(canvas.width/2-320+x*2, canvas.height/2+86, 1, 1).data[0])
        })
        assert.ok(inside < 90 && rim > 190, `Expected a refracted stripe: ${inside}, ${rim}`)
      }
    })
  }
})

test('SwiftUI visual regressions against iOS', async t => {
  const { browser, temp, check } = setup(t, ios, [...sources, 'tests/parity/Capture.swift'], '--record-parity')
  const files = sources.map(file => join(repo, file))
  for (const [root, limit] of Object.entries(limits)) {
    await t.test(root, async t => {
      const buildId = crypto.randomUUID()
      const { html } = await build({ files, images: [], root, device: 'phone', buildId, command: 'export' })
      const page = join(temp, `${root}.html`)
      writeFileSync(page, html)
      await browser.load(pathToFileURL(page).href, buildId)
      await check(t, root, limit)
    })
  }
})

test('SwiftUI device matrix against iOS', async t => {
  const dir = join(repo, 'tests/parity/matrix')
  const files = ['Scenes', 'ComponentScene', 'ScreenScene', 'LayoutScene', 'LayerScene', 'DrawingScene']
    .map(name => `tests/parity/${name}.swift`)
  const { browser, temp, check } = setup(t, dir, [...files, 'tests/parity/Matrix.swift'], '--record-matrix')
  const profiles = [['phone'], ['landscape','rotate'], ['wide','tablet'], ['tablet','rotate']]
  const devices = name => name.startsWith('ScreenScene.') ? profiles.slice(0, 1) : profiles
  // Native CaseIterable enumeration is the manifest. Check completeness before
  // compiling, including partial or stale sets left after a capture.
  const images = readdirSync(dir).filter(f => f.endsWith('.png')).sort()
  const names = images.filter(f => f.endsWith('.phone.png')).map(f => f.slice(0, -'.phone.png'.length))
  assert.equal(images.length, 487)
  assert.deepEqual(images, names.flatMap(name => devices(name).map(([profile]) => `${name}.${profile}.png`)).sort())
  // Compile all scenes once, selecting them with the same picker as the studio.
  const entry = join(temp, 'Previews.swift')
  writeFileSync(entry, 'import SwiftUI\n' + names.map(name => {
    assert.match(name, /^\w+(?:\.\w+)?$/)
    const view = name.includes('.') ? name : `ReferenceScene(scene: .${name})`
    return `#Preview("${name}") { ${view} }`
  }).join('\n'))
  const buildId = crypto.randomUUID()
  const { html, previews } = await build({ files: [...files.map(f => join(repo, f)), entry], images: [], device: 'phone', buildId, command: 'export' })
  assert.deepEqual(previews.map(p => p.name), names)
  const page = join(temp, 'matrix.html')
  writeFileSync(page, html)
  for (const { index, name } of previews) {
    await browser.load(`${pathToFileURL(page).href}?case=${index}#preview=${index}`, buildId)
    const state = await browser.act('inspect', [])
    assert.equal(state.previews.find(p => p.selected)?.name, name)
    // A misplaced edge is a small fraction of a wide, solid surface. These
    // geometric fixtures have no text rasterization noise to allow for.
    const limit = name.startsWith('LayoutScene.') || name.startsWith('LayerScene.') ? 0.006 : 0.0095
    for (const [profile, change] of devices(name)) {
      if (change) await browser.act('device', [change])
      const id = `${name}.${profile}`
      await t.test(id, t => check(t, id, limit))
    }
  }
})
