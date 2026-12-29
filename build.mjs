import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'

const here = import.meta.dirname
const swift = process.env.SWIFTC || 'swiftc'
const blood = process.env.BLOOD || 'blood'
const cache = join(here, '.build')
const execute = promisify(execFile)

async function run(bin, args, cwd = here) {
  try {
    return (await execute(bin, args, { cwd, maxBuffer: 8 << 20 })).stdout
  } catch (e) {
    throw Error(e.code === 'ENOENT' ? `Missing tool: ${bin}. See README.md for setup.` : e.stderr || e.stdout || e.message)
  }
}

async function runtime() {
  const target = JSON.parse(await run(swift, ['-print-target-info']))
  const version = target.compilerVersion.match(/Swift version ([\d.]+)/i)?.[1]
  const host = join(target.paths.runtimeResourcePath, 'host')
  const macro = join(here, 'macros/PreviewMacro.swift')
  const name = `swift-${version}-RELEASE_wasm`
  const sdk = process.env.SWIFT_WASM_SDK || join(homedir(), '.swiftpm/swift-sdks', `${name}.artifactbundle`, name, 'wasm32-unknown-wasip1')
  if (!existsSync(join(sdk, 'WASI.sdk'))) throw Error(`Install the Swift ${version} Wasm SDK or set SWIFT_WASM_SDK to its wasm32-unknown-wasip1 directory`)
  const resource = join(sdk, 'swift.xctoolchain/usr/lib/swift_static')
  const flags = ['-target', 'wasm32-unknown-wasip1', '-sdk', join(sdk, 'WASI.sdk'), '-resource-dir', resource,
    '-static-stdlib', '-parse-as-library', '-whole-module-optimization', '-Osize']
  const sources = (await readdir(join(here, 'SwiftUI'))).filter(f => f.endsWith('.swift')).sort().map(f => join(here, 'SwiftUI', f))
  const hash = createHash('sha256').update(await run(blood, ['--version'])).update(JSON.stringify(flags))
  const imports = [], exports = []
  for (const file of sources) {
    const code = await readFile(file, 'utf8')
    hash.update(code)
    for (const [, linkage, symbol] of code.matchAll(/@_(silgen_name|cdecl)\("(preview_\w+)"\)/g)) {
      (linkage === 'cdecl' ? exports : imports).push(symbol)
    }
  }
  for (const file of [macro, import.meta.filename]) hash.update(await readFile(file))
  const engine = join(here, 'engine')
  for (const file of (await readdir(engine)).filter(f => f.endsWith('.blood')).sort()) {
    hash.update(file).update(await readFile(join(engine, file)))
  }
  const dir = join(cache, hash.digest('hex'))
  const plugin = path => ['-load-plugin-library', join(path, 'libPreviewMacros.so')]
  if (!existsSync(dir)) {
    const tmp = await mkdtemp(join(cache, 'runtime-'))
    try {
      await run(swift, ['-I', host, '-L', host, '-Xlinker', '-rpath', '-Xlinker', host,
        '-emit-library', '-module-name', 'PreviewMacros', macro, '-o', join(tmp, 'libPreviewMacros.so')])
      await run(blood, ['build', 'surface', '--target', 'wasm32-unknown', '--emit', 'cdylib', '-o', join(tmp, 'engine.wasm')], engine)
      await writeFile(join(tmp, 'imports'), imports.join('\n') + '\n')
      await run(swift, [...flags, ...plugin(tmp), '-module-name', 'SwiftUI', '-emit-module', '-emit-module-path', join(tmp, 'SwiftUI.swiftmodule'),
        '-emit-object', ...sources, '-o', join(tmp, 'SwiftUI.o')])
      try { await rename(tmp, dir) } catch (e) { if (!existsSync(dir)) throw e }
    } finally { await rm(tmp, { recursive: true, force: true }) }
  }
  return { dir, flags: [...flags, ...plugin(dir)], resource, exports }
}

// The generated entry point is a separate file. User sources go straight to swiftc.
export async function build({ files, images, modules = [], root, preview, device, buildId, command, storageID }) {
  await mkdir(cache, { recursive: true })
  const { dir, flags, resource, exports } = await runtime()
  const tmp = await mkdtemp(join(cache, 'app-'))
  try {
    const sources = await Promise.all(files.map(async file => ({ name: basename(file), code: await readFile(file, 'utf8') })))
    const app = join(tmp, 'app.wasm')
    const inputs = [...files]
    for (const { name, files } of modules) {
      if (!/^[A-Za-z_]\w*$/.test(name) || ['SwiftUI','PreviewApp'].includes(name)) throw Error(`Invalid dependency module name: ${name}`)
      const object = join(tmp, `${name}.o`)
      await run(swift, [...flags, '-module-name', name, '-I', dir, '-I', tmp,
        '-emit-module', '-emit-module-path', join(tmp, `${name}.swiftmodule`), '-emit-object', ...files, '-o', object])
      inputs.push(object)
    }
    const main = sources.some(s => /^\s*@main\b/m.test(s.code))
    if (main && root) throw Error('Choose either a file containing @main or view-only sources with --root')
    async function addEntry() {
      const views = sources.flatMap(s => [...s.code.matchAll(/\bstruct\s+(\w+)\s*:\s*(?:SwiftUI\.)?View\b/g)].map(m => m[1]))
      root ??= views.includes('ContentView') ? 'ContentView' : views[0]
      if (!root || !/^[A-Za-z_]\w*(\.\w+)*$/.test(root)) throw Error('Specify a Swift view type with --root or supply an @main App')
      const entry = join(tmp, 'GeneratedPreviewApp.swift')
      await writeFile(entry, `import SwiftUI\n@main struct GeneratedPreviewApp: App { var body: some Scene { WindowGroup { ${root}() } } }\n`)
      inputs.push(entry)
    }
    const link = () => run(swift, [...flags, '-module-name', 'PreviewApp', '-I', dir, '-I', tmp, ...inputs, join(dir, 'SwiftUI.o'), '-o', app,
      '-Xclang-linker', '-mexec-model=reactor', '-Xclang-linker', `-resource-dir=${resource}/clang`,
      ...[`--allow-undefined-file=${join(dir, 'imports')}`, '--export-if-defined=__main_argc_argv', '--strip-all', '-z', 'stack-size=4194304', ...exports.map(k => `--export=${k}`)].flatMap(v => ['-Xlinker', v])])
    const mayHavePreview = sources.some(s => s.code.includes('#Preview'))
    if (!main && (root || !mayHavePreview)) await addEntry()
    await link()
    const previews = []
    if (mayHavePreview) {
      const module = await WebAssembly.compile(await readFile(app))
      for (const { name: key } of WebAssembly.Module.exports(module)) {
        const match = /^preview:PreviewApp\/(.+?\.swift):(\d+):(\d+):([\s\S]*)$/.exec(key)
        if (match) previews.push({ key, file: match[1], line: +match[2], column: +match[3], name: match[4] })
      }
      previews.sort((a,b) => a.file.localeCompare(b.file) || a.line-b.line || a.column-b.column)
      // A comment or an inactive #if branch can contain the same spelling.
      if (!previews.length && !main && !root && !preview) { await addEntry(); await link() }
    }
    let selected = main || root ? null : 0
    if (preview) {
      const matches = previews.filter((p,i) => /^\d+$/.test(preview) ? i+1 === +preview : p.name === preview)
      if (matches.length !== 1) throw Error(`${matches.length ? 'Ambiguous' : 'Unknown'} preview: ${preview}. Use check --json for names and 1-based indices.`)
      selected = previews.indexOf(matches[0])
    }
    for (const [index, file] of files.entries()) {
      if (await readFile(file, 'utf8') !== sources[index].code) throw Error(`${file}: source changed during build; retry`)
    }
    const result = { previews: previews.map(({ file, line, name }, i) => ({ index: i+1, file, line, name, selected: selected === i })) }
    if (command === 'check') return result
    const assets = []
    for (const [name, { file, scale }] of images) {
      const type = /\.png$/i.test(file) ? 'png' : 'jpeg'
      assets.push({ name, scale, url: `data:image/${type};base64,${await readFile(file, 'base64')}` })
    }
    const parts = new Map()
    async function pack(file) {
      const bytes = await readFile(file)
      if (command === 'export') return gzipSync(bytes, { level: 1 }).toString('base64')
      // Bound individual responses so a slow or interrupted transfer can resume
      // from cached parts. Only the current build's URLs are served.
      const urls = []
      const size = 4 << 20
      for (let i = 0; i < bytes.length; i += size) {
        const raw = bytes.subarray(i, i + size)
        const url = '/wasm/' + createHash('sha256').update(raw).digest('hex')
        const br = brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } })
        parts.set(url, { raw, br })
        urls.push(url)
      }
      return { urls, size: bytes.length }
    }
    storageID ??= createHash('sha256').update(files.join('\0')).digest('hex')
    const payload = { sources, assets, device, buildId, storageID, previews, selected, app: await pack(app), engine: await pack(join(dir, 'engine.wasm')) }
    const web = (file, encoding = 'utf8') => readFile(join(here, 'web', file), encoding)
    const studio = (await web('index.html')).replace('bloodtest.png', `data:image/png;base64,${await web('bloodtest.png', 'base64')}`)
    const html = studio + `<script type="module">\nconst bundle = ${JSON.stringify(payload).replaceAll('<', '\\u003c')};\n` +
      await web('services.js') + '\n' + await web('session.js') + '\n' +
      await web('glass.js') + '\n' + await web('type.js') + '\n' +
      await web('host.js') + '\n' + await web('studio.js') + '\n</script>\n'
    return { ...result, html, parts }
  } finally { await rm(tmp, { recursive: true, force: true }) }
}
