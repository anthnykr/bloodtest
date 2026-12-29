import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'

const probe = mkdtempSync(join(tmpdir(), 'bloodtest-discover-'))
test.after(() => rmSync(probe, { recursive: true, force: true }))
test.before(() => {
  writeFileSync(join(probe, 'package.blood'), 'Package { name: "bt", src: ".", entry: "bt.main" }\n')
  for (const name of ['io', 'projects', 'swiftpm', 'xcode']) {
    copyFileSync(join(import.meta.dirname, `../cli/${name}.blood`), join(probe, `${name}.blood`))
  }
  copyFileSync(join(import.meta.dirname, 'support/discover.blood'), join(probe, 'discover.blood'))
  execFileSync(process.env.BLOOD || 'blood', ['build', 'bt.main', '-o', 'discover'], { cwd: probe })
})

function sources(input, watch = false, target = '') {
  const args = [input, String(watch), target, probe]
  const result = JSON.parse(execFileSync(join(probe, 'discover'), args, { encoding: 'utf8', stdio: 'pipe' }))
  result.images = new Map(result.images.map(({name, file, scale}) => [name, {file, scale}]))
  return result
}

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'bloodtest-project-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  function write(name, text = '') {
    const path = join(dir, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
    return path
  }
  return { dir, write }
}

const header = `// swift-tools-version: 6.0
import PackageDescription
let package = Package`

test('SwiftPM selects only the requested target, transitive library modules and declared assets', t => {
  const { dir, write } = fixture(t)
  write('Widgets/Package.swift', `${header}(name: "DisplayKit",
    products: [.library(name: "Panels", targets: ["Panel-View"])],
    targets: [.target(name: "Panel-View", dependencies: ["Base"]), .target(name: "Base"), .target(name: "Other")])`)
  const base = write('Widgets/Sources/Base/Text.swift', 'public let title = "Preview"')
  const panel = write('Widgets/Sources/Panel-View/Panel.swift', 'import Base\npublic let panel = title')
  write('Widgets/Sources/Other/Bad.swift', 'not valid Swift')
  const manifest = write('Demo/Package.swift', `${header}(name: "Demo",
    dependencies: [.package(path: "../Widgets")],
    targets: [
      .executableTarget(name: "Phone", dependencies: ["Model"], path: "App", exclude: ["Ignored.swift"],
                        sources: ["Screen.swift"], resources: [.process("Art.xcassets")]),
      .target(name: "Model", dependencies: [.product(name: "Panels", package: "Widgets")]),
      .testTarget(name: "PhoneTests", dependencies: ["Model"]),
    ])`)
  const model = write('Demo/Sources/Model/Model.swift', 'import Panel_View\npublic let label = panel')
  const screen = write('Demo/App/Screen.swift', 'import Model\nimport SwiftUI\n#Preview { Text(label) }')
  const ignored = write('Demo/App/Ignored.swift', 'not valid Swift')
  write('Demo/App/Unused.swift', 'not valid Swift')
  write('Demo/Tests/PhoneTests/Bad.swift', 'not valid Swift')
  write('Demo/App/Art.xcassets/Hero.imageset/Contents.json', '{"images":[{"filename":"photo.png","scale":"2x"}]}')
  const photo = write('Demo/App/Art.xcassets/Hero.imageset/photo.png')
  const root = join(dir, 'Demo')
  const before = readdirSync(dir, { recursive: true })
  const app = sources(root, true)
  assert.deepEqual(app.files, [screen])
  assert.deepEqual(app.images.get('Hero'), { file: photo, scale: 2 })
  assert.deepEqual(app.modules, [
    { name: 'Base', files: [base] }, { name: 'Panel_View', files: [panel] }, { name: 'Model', files: [model] },
  ])
  const cli = join(import.meta.dirname, '../bloodtest')
  const built = JSON.parse(execFileSync(cli, ['check', root, '--target', 'Phone', '--json'], { encoding: 'utf8', timeout: 90000 }))
  assert.deepEqual(built.modules, ['Base', 'Panel_View', 'Model'])
  assert.equal(built.previews[0].file, 'Screen.swift')
  assert.deepEqual(readdirSync(dir, { recursive: true }), before)
  assert.deepEqual(sources(manifest, false, 'Model').files, [model])
  assert.throws(() => sources(root, false, 'PhoneTests'), /--target/)
  assert.throws(() => sources(join(dir, 'Widgets')), /--target/)
  writeFileSync(ignored, 'changed but excluded')
  assert.equal(sources(root, true).key, app.key)
  writeFileSync(base, 'public let title = "Changed"')
  assert.notEqual(sources(root, true).key, app.key)
  const added = write('Widgets/Sources/Base/Second.swift')
  assert.deepEqual(sources(root, true).modules[0].files, [added, base])
})

test('ambiguous apps require a target; unsupported dependencies fail only when selected', t => {
  const { dir, write } = fixture(t)
  write('Package.swift', `${header}(name: "Demo", targets: [
    .executableTarget(name: "Phone"),
    .executableTarget(name: "Desktop", dependencies: ["Native"]),
    .target(name: "Native"),
    .target(name: "Configured", swiftSettings: [.define("FLAG")]),
  ])`)
  const phone = write('Sources/Phone/App.swift')
  write('Sources/Desktop/App.swift')
  write('Sources/Native/include/Native.h')
  write('Sources/Native/Native.c')
  write('Sources/Configured/View.swift')
  assert.throws(() => sources(dir), /--target/)
  assert.deepEqual(sources(dir, false, 'Phone').files, [phone])
  assert.throws(() => sources(dir, false, 'Desktop'), /pure Swift/)
  assert.throws(() => sources(dir, false, 'Configured'), /build settings/)
})

test('SwiftPM checks out a tagged source-control dependency outside the project, offline', t => {
  const { dir, write } = fixture(t)
  const repo = join(dir, 'Library')
  write('Library/Package.swift', `${header}(name: "Library", products: [.library(name: "Library", targets: ["API"])], targets: [.target(name: "API")])`)
  const file = write('Library/Sources/API/API.swift', 'public let version = 1')
  // Disposable fixture repository only. No server, network or global git settings.
  const git = (...args) => execFileSync('git', args, { cwd: repo })
  git('init', '-q')
  git('add', '.')
  git('-c', 'user.email=test@example.invalid', '-c', 'user.name=Test', 'commit', '-qm', 'Fixture', '--no-gpg-sign')
  git('tag', '1.0.0')
  writeFileSync(file, 'not part of the release')
  write('Consumer/Package.swift', `${header}(name: "Demo", dependencies: [.package(url: "file://${repo}", from: "1.0.0")],
    targets: [.target(name: "Consumer", dependencies: ["Library"])])`)
  write('Consumer/Sources/Consumer/View.swift', 'import API')
  const root = join(dir, 'Consumer')
  const app = sources(root, true)
  assert.equal(app.modules[0].name, 'API')
  assert.equal(readFileSync(app.modules[0].files[0], 'utf8'), 'public let version = 1')
  assert.equal(sources(root, true).key, app.key)
  assert.deepEqual(readdirSync(root), ['Package.swift', 'Sources'])
})

test('Xcode respects synchronized target membership, exceptions, build phases and local products', t => {
  const { dir, write } = fixture(t)
  const pbx = write('Demo.xcodeproj/project.pbxproj', `// !$*UTF8*$!
  { rootObject = Project; objects = {
    Project = { isa = PBXProject; targets = (Phone, Tests, Kit, ); packageReferences = (Local,); };
    Phone /* App */ = { isa = PBXNativeTarget; name = "Demo App"; productType = "com.apple.product-type.application";
      fileSystemSynchronizedGroups = (Folder,); packageProductDependencies = (Product,); };
    Tests = { isa = PBXNativeTarget; name = Tests; productType = "com.apple.product-type.bundle.unit-test"; };
    Folder = { isa = PBXFileSystemSynchronizedRootGroup; path = Phone; sourceTree = "<group>"; exceptions = (Rules,); };
    Rules = { isa = PBXFileSystemSynchronizedBuildFileExceptionSet; target = Phone; membershipExceptions = (Ignore.swift,); };
    Local = { isa = XCLocalSwiftPackageReference; relativePath = Lib; };
    Product = { isa = XCSwiftPackageProductDependency; productName = Extras; };
    Kit = { isa = PBXNativeTarget; name = Kit; productType = "com.apple.product-type.framework"; buildPhases = (Sources,); };
    Sources = { isa = PBXSourcesBuildPhase; files = (Build,); };
    Build = { isa = PBXBuildFile; fileRef = Ref; };
    Group = { isa = PBXGroup; children = (Ref,); path = Shared; sourceTree = SOURCE_ROOT; };
    Ref = { isa = PBXFileReference; path = "Kit View.swift"; sourceTree = "<group>"; };
  }; }`)
  const main = write('Phone/Nested/App.swift')
  write('Phone/Ignore.swift')
  write('Phone/Assets.xcassets/Icon.imageset/Contents.json', '{"images":[{"filename":"icon.png"}]}')
  write('Phone/Assets.xcassets/Icon.imageset/icon.png')
  write('Tests/Tests.swift')
  const kit = write('Shared/Kit View.swift')
  write('Shared/NotIncluded.swift')
  write('Lib/Package.swift', `${header}(name: "Lib", products: [.library(name: "Extras", targets: ["Extras"])], targets: [.target(name: "Extras")])`)
  const extras = write('Lib/Sources/Extras/Menu.swift')
  const app = sources(dir)
  assert.deepEqual(app.files, [main])
  assert.deepEqual([...app.images.keys()], ['Icon'])
  assert.deepEqual(app.modules, [{ name: 'Extras', files: [extras] }])
  assert.deepEqual(sources(dirname(pbx), false, 'Kit').files, [kit])
  assert.throws(() => sources(pbx, false, 'Tests'), /--target/)
  write('Other.xcodeproj/project.pbxproj')
  assert.throws(() => sources(dir), /Multiple projects/)
  rmSync(kit)
  symlinkSync(main, kit)
  assert.throws(() => sources(pbx, false, 'Kit'), /symlink/)
})

test('a source directory preserves regular file traversal and rejects project-only options', t => {
  const { dir, write } = fixture(t)
  const file = write('UI/Main.swift')
  write('.hidden/Hidden.swift')
  symlinkSync(file, join(dir, 'Link.swift'))
  assert.deepEqual(sources(dir).files, [file])
  assert.deepEqual(sources(file).modules, [])
  assert.throws(() => sources(dir, false, 'UI'), /--target/)
  write('Sibling/Package.swift')
  assert.throws(() => sources(dir), /Nested project/)
})
