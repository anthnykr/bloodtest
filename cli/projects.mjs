import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

function json(tool, args) {
  const { status, stdout, stderr, error } = spawnSync(tool, args, { encoding: 'utf8', maxBuffer: 32 << 20 })
  if (error) throw error
  if (status !== 0) throw Error(`${tool}: ${stderr.trim() || stdout.trim()}`)
  return JSON.parse(stdout)
}

function select(targets, name, primary) {
  const matches = targets.filter(name ? t => t.name === name : primary)
  if (matches.length === 1) return matches[0]
  if (!name && targets.length === 1) return targets[0]
  const reason = name ? `Unknown or unsupported target: ${name}` : 'Choose a target'
  throw Error(`${reason}. Available --target names: ${targets.map(t => t.name).join(', ') || 'none'}`)
}

// A project is not permission to embed arbitrary files or follow symlinks.
function member(root, ...parts) {
  const path = resolve(root, ...parts)
  if (!(path === root || path.startsWith(root + '/')) || realpathSync(path) !== path) {
    throw Error(`Unsupported source outside project or through a symlink: ${path}`)
  }
  return path
}

// SwiftPM evaluates the actual manifest and computes membership (including
// sources, exclude, custom paths and resource rules). Neither describe nor
// dump-package resolves dependencies. Keep even their scratch files external.
let scratch
function swift(path, ...args) {
  if (!scratch) {
    scratch = mkdtempSync(join(tmpdir(), 'bloodtest-swiftpm-'))
    process.once('exit', () => rmSync(scratch, { recursive: true, force: true }))
  }
  const tool = process.env.SWIFTC ? join(dirname(process.env.SWIFTC), 'swift') : 'swift'
  return json(tool, ['package', '--package-path', path, '--scratch-path', join(scratch, 'build'), ...args])
}

function manifests(path) {
  return readdirSync(path).filter(n => /^Package(?:@swift-[\d.]+)?\.swift$/.test(n))
    .map(n => n + '\0' + readFileSync(join(path, n), 'utf8')).join('\0')
}

// A watch scan runs every 400 ms. Re-evaluate SwiftPM on manifest or file
// membership changes, not on every edit to an existing source.
const packages = new Map()
function packageAt(path) {
  const hash = createHash('sha256').update(manifests(path))
  function inventory(dir) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue
      const file = join(dir, e.name)
      hash.update(file).update(e.isDirectory() ? '/\0' : '\0')
      if (e.isDirectory()) inventory(file)
    }
  }
  inventory(path)
  const key = hash.digest('hex')
  if (packages.get(path)?.key === key) return packages.get(path)
  const pkg = swift(path, 'describe', '--type', 'json')
  const manifest = swift(path, 'dump-package')
  pkg.key = key
  pkg.path = path
  pkg.dependencies = manifest.dependencies.map(d => Object.values(d)[0][0])
  for (const target of pkg.targets) target.manifest = manifest.targets.find(t => t.name === target.name)
  packages.set(path, pkg)
  return pkg
}

function dependency(dep) {
  const quote = JSON.stringify
  if (dep.path) return `.package(path: ${quote(dep.path)})`
  const url = dep.location?.remote?.[0]?.urlString || dep.location?.local?.[0]
  if (!url) throw Error(`Unsupported package dependency: ${dep.identity}`)
  const req = dep.requirement
  const range = req.range?.[0]
  const kind = ['exact', 'revision', 'branch'].find(k => req[k])
  if (!range && !kind) throw Error(`Unsupported package requirement: ${dep.identity}`)
  const version = range ? `${quote(range.lowerBound)}..<${quote(range.upperBound)}` : `${kind}: ${quote(req[kind][0])}`
  return `.package(url: ${quote(url)}, ${version})`
}

// A normal resolve writes Package.resolved beside the user's manifest, even
// with --scratch-path. Instead resolve just the selected products together in
// a private consumer package. SwiftPM owns version selection and checkouts.
let resolved
function resolveProducts(products, lock) {
  if (!products.length) return []
  const deps = [...new Set(products.map(p => dependency(p.dep)))]
  const uses = [...new Set(products.map(p => `.product(name: ${JSON.stringify(p.name)}, package: ${JSON.stringify(p.dep.identity)})`))]
  const manifest = `// swift-tools-version: 6.0
import PackageDescription
let package = Package(name: "BloodTestConsumer", dependencies: [${deps}],
  targets: [.target(name: "Consumer", dependencies: [${uses}])])
`
  const pins = existsSync(lock) ? readFileSync(lock, 'utf8') : ''
  const key = manifest + pins
  if (resolved?.key === key && resolved.inputs.every(([dir, text]) => manifests(dir) === text)) return resolved.graph
  const dir = mkdtempSync(join(tmpdir(), 'bloodtest-consumer-'))
  try {
    mkdirSync(join(dir, 'Sources/Consumer'), { recursive: true })
    writeFileSync(join(dir, 'Sources/Consumer/Empty.swift'), '')
    writeFileSync(join(dir, 'Package.swift'), manifest)
    if (pins) writeFileSync(join(dir, 'Package.resolved'), pins)
    const graph = swift(dir, 'show-dependencies', '--format', 'json').dependencies
    const inputs = new Map()
    function record(dep) {
      if (inputs.has(dep.path)) return
      inputs.set(dep.path, manifests(dep.path))
      dep.dependencies.forEach(record)
    }
    graph.forEach(record)
    resolved = { key, inputs: [...inputs], graph }
    return graph
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

function product(pkg, name, owner) {
  const dep = pkg.dependencies.find(d => (d.nameForTargetDependencyResolutionOnly || d.identity).toLowerCase() === (owner || name).toLowerCase())
  if (!dep) throw Error(`Cannot identify package for product ${name} in ${pkg.name}`)
  if (dep.traits?.some(t => t.name !== 'default')) throw Error(`Unsupported package traits for ${name}`)
  return { name, dep }
}

function swiftTargets(pkg, names, scan, graph) {
  const targets = [], products = []
  function visit(name) {
    const target = pkg.targets.find(t => t.name === name)
    if (!target || target.module_type !== 'SwiftTarget' || !(target.type === 'library' || target === scan.main)) {
      throw Error(`Unsupported SwiftPM target ${name} in ${pkg.name}: expected a pure Swift library or app`)
    }
    if (scan.seen.has(target)) {
      if (!scan.seen.get(target)) throw Error(`Cyclic SwiftPM target dependency: ${name}`)
      return
    }
    scan.seen.set(target, false)
    const info = target.manifest
    if (info.settings.length || info.pluginUsages?.length) throw Error(`Unsupported SwiftPM build settings or plugins in ${name}`)
    for (const d of info.dependencies) {
      if (d.product?.[2] || Object.values(d)[0].at(-1)) throw Error(`Unsupported module alias or conditional dependency in ${name}`)
      if (d.product) products.push(product(pkg, ...d.product))
      else if (d.byName && !pkg.targets.some(t => t.name === d.byName[0])) products.push(product(pkg, d.byName[0]))
      else visit((d.target || d.byName)[0])
    }
    scan.seen.set(target, true)
    targets.push(target)
  }
  names.forEach(visit)
  graph ??= resolveProducts(products, join(pkg.path, 'Package.resolved'))
  libraries(products, graph, scan)
  for (const t of targets) {
    const files = t.sources.map(file => member(pkg.path, t.path, file)).sort()
    if (!files.length || files.some(f => !f.endsWith('.swift'))) throw Error(`Expected Swift sources for ${t.name}`)
    if (t === scan.main) scan.files.push(...files)
    else {
      if (scan.modules.some(m => m.name === t.c99name)) throw Error(`Duplicate Swift module: ${t.c99name}`)
      scan.modules.push({ name: t.c99name, files })
    }
    for (const r of t.resources || []) {
      const path = member(pkg.path, r.path)
      if (statSync(path).isDirectory()) scan.visit(path, null)
    }
  }
}

function libraries(products, graph, scan) {
  for (const { name, dep } of products) {
    const node = graph.find(d => d.identity === dep.identity)
    if (!node) throw Error(`SwiftPM did not resolve ${dep.identity} for ${name}`)
    const pkg = packageAt(node.path)
    const lib = pkg.products.find(p => p.name === name && p.type.library)
    if (!lib) throw Error(`Expected a Swift library product: ${name} in ${pkg.name}`)
    swiftTargets(pkg, lib.targets, scan, node.dependencies)
  }
}

function xcodeDependency(ref, root) {
  if (ref?.relativePath) {
    const path = resolve(root, ref.relativePath)
    return { path, identity: basename(path).toLowerCase() }
  }
  const url = ref?.repositoryURL, req = ref?.requirement
  if (!url || !req) throw Error('Unsupported Xcode package reference')
  const identity = basename(url, '.git').toLowerCase()
  const requirement = {}
  if (req.kind === 'exactVersion') requirement.exact = [req.version]
  else if (['branch', 'revision'].includes(req.kind)) requirement[req.kind] = [req[req.kind]]
  else if (req.kind === 'versionRange') requirement.range = [req]
  else if (['upToNextMajorVersion', 'upToNextMinorVersion'].includes(req.kind)) {
    const [major, minor] = req.minimumVersion.split('.').map(Number)
    const upperBound = req.kind === 'upToNextMajorVersion' ? `${major + 1}.0.0` : `${major}.${minor + 1}.0`
    requirement.range = [{ lowerBound: req.minimumVersion, upperBound }]
  } else throw Error(`Unsupported Xcode package requirement: ${req.kind}`)
  return { identity, location: { remote: [{ urlString: url }] }, requirement }
}

function xcode(project, name, scan) {
  const root = dirname(project)
  const { objects, rootObject } = json('plutil', ['-convert', 'json', '-o', '-', '--', join(project, 'project.pbxproj')])
  const config = objects?.[rootObject]
  if (!config?.targets) throw Error(`Invalid Xcode project: ${project}`)
  const app = t => t.productType === 'com.apple.product-type.application'
  const targets = config.targets.map(id => objects[id]).filter(t => t?.isa === 'PBXNativeTarget' &&
    (app(t) || /^com\.apple\.product-type\.(framework|library\.(static|dynamic))$/.test(t.productType)))
  const target = select(targets, name, app)
  for (const owner of [config, target]) {
    for (const id of objects[owner.buildConfigurationList]?.buildConfigurations || []) {
      const settings = objects[id].buildSettings || {}
      if (Object.keys(settings).some(k => /^(EXCLUDED|INCLUDED)_SOURCE_FILE_NAMES/.test(k))) {
        throw Error(`Unsupported Xcode source membership settings in ${target.name}`)
      }
    }
  }
  const parents = new Map()
  for (const [id, group] of Object.entries(objects)) {
    for (const child of group.children || []) parents.set(child, id)
  }
  function pathOf(id) {
    const item = objects[id]
    if (!item || !['SOURCE_ROOT', '<group>', undefined].includes(item.sourceTree)) throw Error(`Unsupported Xcode file reference: ${id}`)
    const parent = parents.get(id)
    const base = parent && item.sourceTree !== 'SOURCE_ROOT' ? pathOf(parent) : root
    return resolve(base, item.path || '')
  }
  for (const id of target.fileSystemSynchronizedGroups || []) {
    const group = objects[id]
    if (group?.isa !== 'PBXFileSystemSynchronizedRootGroup' || !group.path || group.explicitFolders?.length || Object.keys(group.explicitFileTypes || {}).length) {
      throw Error(`Unsupported Xcode synchronized group: ${id}`)
    }
    const dir = member(root, pathOf(id))
    const excluded = new Set()
    for (const exception of group.exceptions || []) {
      const rule = objects[exception]
      if (rule?.isa !== 'PBXFileSystemSynchronizedBuildFileExceptionSet') throw Error(`Unsupported Xcode membership rule: ${exception}`)
      if (objects[rule.target] === target) for (const file of rule.membershipExceptions || []) excluded.add(join(dir, file))
    }
    scan.visit(dir, scan.files, excluded)
  }
  for (const id of target.buildPhases || []) {
    const phase = objects[id]
    const source = phase.isa === 'PBXSourcesBuildPhase'
    if (!source && phase.isa !== 'PBXResourcesBuildPhase') continue
    for (const entry of phase.files) {
      const build = objects[entry]
      const ref = objects[build.fileRef]
      if (source && (!ref?.path?.endsWith('.swift') || build.platformFilter || build.platformFilters)) {
        throw Error(`Unsupported Xcode source in ${target.name}: ${ref?.path || entry}`)
      }
      if (source) scan.files.push(member(root, pathOf(build.fileRef)))
      else if (ref?.path?.endsWith('.xcassets')) scan.visit(member(root, pathOf(build.fileRef)), null)
    }
  }
  for (const id of target.dependencies || []) {
    const dep = objects[objects[id]?.target]
    if (!dep?.productType?.includes('extension')) throw Error(`Unsupported Xcode target dependency: ${dep?.name || id}`)
  }
  const products = (target.packageProductDependencies || []).map(id => {
    const p = objects[id]
    const locals = (config.packageReferences || []).filter(id => objects[id].relativePath)
    const ref = p.package || (locals.length === 1 && locals[0])
    if (!ref) throw Error(`Cannot identify Xcode package for ${p.productName}`)
    return { name: p.productName, dep: xcodeDependency(objects[ref], root) }
  })
  libraries(products, resolveProducts(products, join(project, 'project.xcworkspace/xcshareddata/swiftpm/Package.resolved')), scan)
}

export function sources(input, watch, target) {
  let path = resolve(input)
  const files = [], images = new Map(), modules = []
  const project = e => (e.isFile() && e.name === 'Package.swift') ||
    (e.isDirectory() && !e.name.startsWith('.') && e.name.endsWith('.xcodeproj'))
  function visit(dir, sources = files, excluded) {
    const entries = readdirSync(dir, { withFileTypes: true })
    if (sources && entries.some(project)) {
      throw Error(`Nested project in ${dir}; choose a project or source directory directly`)
    }
    if (dir.endsWith('.imageset')) {
      // Match only regular files in this directory. A catalog filename must
      // never be able to read a symlink or an arbitrary path into the export.
      const names = new Set(entries.filter(e => e.isFile() && !e.name.startsWith('.')).map(e => e.name))
      if (!names.has('Contents.json')) return
      const catalog = JSON.parse(readFileSync(join(dir, 'Contents.json'), 'utf8'))
      const image = catalog.images?.filter(i => names.has(i.filename) && /\.(png|jpe?g)$/i.test(i.filename) &&
        !i.appearances?.length && (!i.idiom || i.idiom === 'universal'))
        .sort((a, b) => (parseInt(b.scale) || 1) - (parseInt(a.scale) || 1))[0]
      if (!image) return
      const name = basename(dir, '.imageset')
      if (images.has(name)) throw Error(`Duplicate image set: ${name}`)
      images.set(name, { file: join(dir, image.filename), scale: parseInt(image.scale) || 1 })
      return
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'Package.swift') continue
      const file = join(dir, entry.name)
      if (excluded?.has(file)) continue
      if (entry.isDirectory()) visit(file, excluded && file.endsWith('.xcassets') ? null : sources, excluded)
      else if (entry.isFile() && file.endsWith('.swift')) sources?.push(file)
      else if (sources && excluded && /\.(c|cc|cpp|m|mm)$/i.test(file)) throw Error(`Unsupported Xcode source: ${file}`)
    }
  }
  const scan = { files, visit, modules, seen: new Map() }
  const stat = statSync(path)
  if (stat.isDirectory() && !path.endsWith('.xcodeproj')) {
    const projects = readdirSync(path, { withFileTypes: true }).filter(project).map(e => e.name)
    if (projects.length > 1) throw Error(`Multiple projects; specify one directly: ${projects.join(', ')}`)
    if (projects.length) path = join(path, projects[0])
  }
  if (basename(path) === 'Package.swift') {
    const pkg = packageAt(realpathSync(dirname(path)))
    scan.main = select(pkg.targets.filter(t => ['library', 'executable'].includes(t.type)), target, t => t.type === 'executable')
    swiftTargets(pkg, [scan.main.name], scan)
  } else if (path.endsWith('.xcodeproj') || basename(path) === 'project.pbxproj') {
    xcode(realpathSync(path.endsWith('.xcodeproj') ? path : dirname(path)), target, scan)
  } else if (path.endsWith('.xcworkspace')) throw Error('Unsupported Xcode workspace; choose a .xcodeproj')
  else if (target) throw Error('--target requires a Swift package or Xcode project')
  else if (stat.isDirectory()) visit(path)
  else if (path.endsWith('.swift') && stat.isFile()) files.push(path)
  if (!files.length) throw Error(`No Swift sources found: ${path}`)
  files.sort()
  if (!watch) return { files, images, modules }
  // Hash contents, not mtimes: editors can replace files or preserve timestamps.
  const hash = createHash('sha256')
  for (const group of [...modules, { name: 'PreviewApp', files }]) {
    hash.update(group.name).update('\0')
    for (const file of group.files) hash.update(file).update('\0').update(readFileSync(file)).update('\0')
  }
  for (const { file, scale } of images.values()) hash.update(`${file}\0${scale}\0`).update(readFileSync(file))
  return { files, images, modules, key: hash.digest('hex') }
}
