import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import test from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

const source = String.raw`import SwiftUI

struct ContentView: View {
    @State private var tab = "books"
    var body: some View {
        TabView(selection: $tab) {
            Books().tabItem { Label("Library", systemImage: "book") }.tag("books")
            Actions(tab: $tab).tag("options").tabItem { Text("Options") }
        }
    }
}

struct Books: View {
    @State private var path: [String] = []
    @State private var search = ""
    @State private var section = 10
    @State private var order = "Recent"
    var body: some View {
        NavigationStack(path: $path) {
            List {
                Picker("Section", selection: $section) {
                    Text("All").tag(10)
                    Text("Read").tag(20)
                }.pickerStyle(.segmented)
                Picker("Order", selection: $order) {
                    ForEach(["Recent", "Title"], id: \.self) { Text($0) }
                }
                Text("Filter: \(section), \(order)")
                ForEach(["North", "South"].filter { search.isEmpty || $0.contains(search) }, id: \.self) { title in
                    NavigationLink(value: title) { Text(title) }
                }
            }
            .navigationTitle("Catalog")
            .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: "Find")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) { Button("Jump") { path = ["One", "Two"] } }
                ToolbarItemGroup(placement: .bottomBar) { Button("Reset") { section = 10 } }
            }
            .navigationDestination(for: String.self) { title in
                VStack {
                    Text("Depth: \(path.count), \(title)")
                    NavigationLink("Next", value: "Next page")
                    Button("Replace") { path[path.count - 1] = "New" }
                    Button("Root") { path.removeAll() }
                }.navigationTitle(title)
            }
        }
    }
}

struct Record: Identifiable { let id: Int }
struct Editor: View {
    @Environment(\.dismiss) var dismiss
    var body: some View { Button("Save") { dismiss() } }
}

struct Actions: View {
    @Binding var tab: String
    @State private var path = NavigationPath()
    @State private var status = "Idle"
    @State private var alert = false
    @State private var confirm = false
    @State private var popover = false
    @State private var edit: Record?
    @State private var notice: Record?
    @State private var detail: Int?
    @State private var size = PresentationDetent.medium
    var body: some View {
        NavigationStack(path: $path) {
            VStack {
                Text("Tab: \(tab)")
                Text(status)
                Button("Library tab") { tab = "books" }
                Menu("More") {
                    Button("Rename") { alert = true }
                    Button("Delete", role: .destructive) { confirm = true }
                }
                Text("Hold here").contextMenu { Button("Copy") { status = "Copied" } }
                Button("Edit") { edit = Record(id: 3) }
                Button("Info") { popover = true }.popover(isPresented: $popover) { Text("About this app") }
                NavigationLink("Number", value: 7)
                    .contextMenu { Button("Inspect") { notice = Record(id: 7) } }
                Button("Select") { detail = 4 }
            }
            .navigationDestination(item: $detail) { n in Button("Clear \(n)") { detail = nil } }
            .navigationDestination(for: Int.self) { n in NavigationLink("String for \(n)", value: "end") }
            .navigationDestination(for: String.self) { word in Text("\(word): \(path.count)") }
            .sheet(item: $edit, onDismiss: { status = "Saved" }) { record in
                VStack { Text("Record \(record.id)"); Editor() }
                    .presentationDetents([.medium, .large], selection: $size).presentationDragIndicator(.visible)
            }
            .alert("Rename?", isPresented: $alert) {
                Button("Accept") { status = "Renamed" }
                Button("Cancel", role: .cancel) {}
            } message: { Text("Change title") }
            .alert(item: $notice) { record in
                Alert(title: Text("Notice \(record.id)"), dismissButton: .default(Text("Acknowledge")) { status = "Seen" })
            }
            .confirmationDialog("Delete?", isPresented: $confirm, titleVisibility: .visible) {
                Button(role: .destructive) { status = "Deleted" } label: { Text("Remove") }
            }
        }
    }
}`

test('tabs preserve stack state and presentations isolate controls and update bindings', { timeout: 180000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'preview-navigation-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'ContentView.swift')
  writeFileSync(file, source)
  const cli = join(import.meta.dirname, '../bloodtest')
  const flags = ['--json', '--session', `navigation-${process.pid}`]
  const server = spawn(cli, ['run', file, ...flags], {
    env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(() => server.kill())
  const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]()
  assert.ifError(JSON.parse((await lines.next()).value).error)
  function invoke(...args) {
    const result = spawnSync(cli, [...args, ...flags], { encoding: 'utf8', timeout: 90000 })
    assert.equal(result.status, 0, result.error?.message || result.stderr || result.stdout)
    return JSON.parse(result.stdout)
  }
  const tap = label => invoke('tap', label)
  const has = (state, text) => assert.ok(state.texts.includes(text), JSON.stringify(state.texts))
  const control = (state, label) => state.controls.find(c => c.label === label)
  const filtered = invoke('fill', 'Find', 'Sou')
  assert.ok(control(filtered, 'South') && !control(filtered, 'North'))
  assert.ok(control(tap('Read'), 'Read').checked)
  tap('Order')
  has(tap('Title'), 'Filter: 20, Title')
  const detail = tap('South')
  assert.ok(detail.animating && !control(detail, 'Jump'))
  has(detail, 'Depth: 1, South')
  has(tap('Next'), 'Depth: 2, Next page')
  invoke('snapshot', 'reading')
  tap('Root')
  tap('Clear search')
  has(invoke('restore', 'reading'), 'Depth: 2, Next page')
  has(tap('Options'), 'Tab: options')
  has(tap('Library tab'), 'Depth: 2, Next page')
  has(tap('Back'), 'Depth: 1, South')
  has(tap('Replace'), 'Depth: 1, New')
  assert.equal(control(tap('Root'), 'Find').value, 'Sou')
  assert.ok(control(tap('Clear search'), 'North'))
  has(tap('Reset'), 'Filter: 10, Title')
  has(tap('Jump'), 'Depth: 2, Two')
  has(tap('Back'), 'Depth: 1, One')
  tap('Options')
  invoke('hold', 'Number')
  has(tap('Inspect'), 'Notice 7')
  has(tap('Acknowledge'), 'Seen')
  has(tap('Select'), 'Clear 4')
  has(tap('Clear 4'), 'Seen')
  tap('Number')
  has(tap('String for 7'), 'end: 2')
  tap('Back')
  tap('Back')
  tap('More')
  const alert = tap('Rename')
  has(alert, 'Change title')
  assert.ok(!control(alert, 'Library'))
  has(tap('Accept'), 'Renamed')
  tap('More')
  has(tap('Delete'), 'Delete?')
  has(tap('Cancel'), 'Renamed')
  tap('More')
  tap('Delete')
  has(tap('Remove'), 'Deleted')
  invoke('hold', 'Hold here')
  has(tap('Copy'), 'Copied')
  has(tap('Info'), 'About this app')
  tap('Close')
  const sheet = tap('Edit')
  has(sheet, 'Record 3')
  assert.ok(sheet.animating && !control(sheet, 'More'))
  assert.ok(control(sheet, 'Sheet handle').y > sheet.height * 0.45)
  invoke('drag', 'Sheet handle', '0', '-100')
  await wait(320)
  assert.ok(control(invoke('inspect'), 'Sheet handle').y < 120)
  has(tap('Save'), 'Saved')
  invoke('stop')
})
