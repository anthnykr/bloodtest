import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { build } from '../build.mjs'
import { chrome } from '../cli/chrome.mjs'

async function serve(t, handle) {
  const server = createServer(handle).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.closeAllConnections(); server.close() })
  return `http://127.0.0.1:${server.address().port}`
}

test('browser services in a compiled Swift app', { timeout: 180000 }, async t => {
  const requests = [], closed = new Set()
  const api = await serve(t, async (req, res) => {
    if (req.url !== '/blocked') res.setHeader('Access-Control-Allow-Origin', '*')
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Headers', 'X-Test')
      res.setHeader('Access-Control-Allow-Methods', 'PATCH')
      return res.end()
    }
    requests.push(req)
    if (req.url === '/slow' || req.url === '/timeout') {
      res.on('close', () => closed.add(req.url))
      return
    }
    if (req.url === '/image') {
      res.setHeader('Content-Type', 'image/png')
      return res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAEUlEQVQI12P8z4AdMDFQTQIAZJEBB3IAL7EAAAAASUVORK5CYII=', 'base64'))
    }
    if (req.url === '/echo') {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      res.writeHead(201, { 'X-Reply': req.headers['x-test'] ?? '', 'Access-Control-Expose-Headers': 'X-Reply' })
      return res.end(Buffer.concat(chunks))
    }
    res.writeHead(req.url === '/missing' ? 404 : 200, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ title: 'café' }))
  })
  const dir = mkdtempSync(join(tmpdir(), 'services-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'ContentView.swift')
  writeFileSync(file, String.raw`import SwiftUI
import Foundation
struct Note: Identifiable, Codable { let id: Int, title: String }
struct Reply: Decodable { let title: String }
struct ContentView: View {
  let notes = RecordStore<Note>("notes")
  let defaults: UserDefaults = .standard
  @AppStorage("name") var name = "new"
  @AppStorage("count") var count = 0
  @AppStorage("flag") var flag = false
  @AppStorage("link") var link: URL?
  @State var reply = "Waiting"
  @State var cancel = false
  @State var cancelled = false
  @State var image = ""
  func url(_ path: String) -> URL { URL(string: "${api}/" + path)! }
  var body: some View {
    VStack {
      TextField("Name", text: $name)
      Toggle("Flag", isOn: $flag)
      Text("\(name):\(count):\(defaults.bool(forKey: "flag"))")
      Text(link?.lastPathComponent ?? "no link")
      Text(defaults.data(forKey: "bytes") == Data([255, 0]) ? "bytes" : "none")
      Text((try? notes.query(where: { $0.id > 0 }, sortedBy: { $0.id > $1.id }, limit: 2).map(\.title).joined(separator: ",")) ?? "read error")
      Button("Save") {
        UserDefaults.standard.set(count + 1, forKey: "count")
        defaults.set(Data([255, 0]), forKey: "bytes")
        link = url("saved")
        try? notes.upsert(Note(id: 0, title: "hidden"))
        try? notes.upsert(Note(id: 1, title: "one"))
        try? notes.upsert(Note(id: 2, title: "two"))
        try? notes.upsert(Note(id: 3, title: "three"))
        try? notes.upsert(Note(id: 2, title: "updated"))
      }
      Button("Remove") {
        defaults.removeObject(forKey: "name")
        link = nil
        if (try? notes.record(id: 2))?.title == "updated" { _ = try? notes.delete(id: 2) }
      }
      Text(reply).task {
        do {
          let (data, response) = try await URLSession.shared.data(from: url("missing"))
          let decoded = try JSONDecoder().decode(Reply.self, from: data)
          guard (response as? HTTPURLResponse)?.statusCode == 404, response.mimeType == "application/json",
                decoded.title == "café" else { reply = "wrong GET"; return }
          var req = URLRequest(url: url("echo"))
          req.httpMethod = "PATCH"
          req.setValue("one", forHTTPHeaderField: "X-Test")
          req.addValue("two", forHTTPHeaderField: "x-test")
          req.httpBody = Data([0, 1, 255])
          let (body, result) = try await URLSession.shared.data(for: req)
          guard let http = result as? HTTPURLResponse, http.statusCode == 201,
                http.value(forHTTPHeaderField: "X-REPLY") == "one,two", body == req.httpBody
          else { reply = "wrong PATCH"; return }
          do { _ = try await URLSession.shared.data(from: url("blocked")); reply = "bypassed CORS"; return }
          catch is URLError {}
          do { _ = try await URLSession.shared.data(for: URLRequest(url: url("timeout"), timeoutInterval: 0.2)) }
          catch let error as URLError where error.code == .timedOut { reply = "loaded" }
        } catch { reply = "error: \(error)" }
      }
      Button("Cancel") { cancel = true }.task(id: cancel) {
        if !cancel {
          do { _ = try await URLSession.shared.data(from: url("slow")) }
          catch { cancelled = (error as? URLError)?.code == .cancelled }
        }
      }
      Text(cancelled ? "cancelled" : "pending")
      Button("Load") { image = "image" }
      Button("Break") { image = "invalid" }
      AsyncImage(url: image.isEmpty ? nil : url(image), scale: 2) { phase in
        switch phase {
        case .empty: Text("empty")
        case .success(let image): Button {} label: { image }.accessibilityLabel("remote")
        case .failure: Text("failure")
        }
      }
    }
  }
}`)
  const buildId = crypto.randomUUID()
  const { html, parts } = await build({ files: [file], images: [], device: 'phone', command: 'run', buildId })
  const origin = await serve(t, (req, res) => {
    if (parts.has(req.url)) return res.end(parts.get(req.url).raw)
    res.writeHead(200, { 'Content-Type': 'text/html', 'Set-Cookie': 'preview=private; Path=/' })
    // Expose the module-private snapshot hooks to this test page only.
    res.end(html.replace(/<\/script>\s*$/, 'window.testStorage = { exportStorage, importStorage }\n</script>'))
  })
  const browser = chrome()
  t.after(() => browser.close())
  const tap = key => browser.act('tap', [key])
  async function until(predicate) {
    let state
    for (let i = 0; i < 60; i++) {
      state = await browser.act('inspect', [])
      if (predicate(state)) return state
      await wait(50)
    }
    assert.fail(`Unexpected app state: ${JSON.stringify(state.texts)}`)
  }
  await browser.load(origin + '/', buildId)
  await until(s => s.texts.includes('loaded') && requests.some(r => r.url === '/slow'))
  assert.equal(requests.find(r => r.url === '/echo').method, 'PATCH')
  assert.ok(requests.every(r => !r.headers.cookie && !r.headers.referer))
  await tap('Cancel')
  await until(s => s.texts.includes('cancelled') && closed.has('/slow') && closed.has('/timeout'))
  await tap('Load')
  const ready = await until(s => s.controls.some(c => c.label === 'remote'))
  const photo = ready.controls.find(c => c.label === 'remote')
  assert.deepEqual([photo.width, photo.height], [4, 2])
  assert.deepEqual(ready.missingAssets, [])
  await tap('Break')
  await until(s => s.texts.includes('failure'))
  await browser.act('fill', ['Name', 'Zoë'])
  await tap('Flag')
  const saved = await tap('Save')
  for (const text of ['Zoë:1:true', 'saved', 'bytes', 'three,updated']) assert.ok(saved.texts.includes(text), JSON.stringify(saved.texts))
  await browser.load(origin + '/?reload', buildId)
  const restored = await browser.act('inspect', [])
  for (const text of ['Zoë:1:true', 'saved', 'bytes', 'three,updated', 'empty']) assert.ok(restored.texts.includes(text), JSON.stringify(restored.texts))
  const removed = await tap('Remove')
  assert.ok(removed.texts.includes('new:1:true') && removed.texts.includes('three,one') && removed.texts.includes('no link'))
  const snapshot = await browser.evaluate(() => {
    localStorage.setItem('bloodtest:other', 'untouched')
    const data = window.testStorage.exportStorage()
    window.testStorage.importStorage({})
    return data
  })
  assert.deepEqual(Object.keys(snapshot).sort(), ['defaults', 'table:notes'])
  await until(s => s.texts.includes('new:0:false') && !s.texts.includes('three,one'))
  await browser.evaluate(data => window.testStorage.importStorage(data), snapshot)
  await until(s => s.texts.includes('new:1:true') && s.texts.includes('three,one'))
  assert.equal(await browser.evaluate(() => localStorage.getItem('bloodtest:other')), 'untouched')
})
