import { createHash } from 'node:crypto'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from '../build.mjs'
import { sources } from './projects.mjs'
import { compatibility, diagnostics } from './compatibility.mjs'
import { request, serve } from './session.mjs'

const usage = `Usage: bloodtest COMMAND [--json] [--session NAME]
  run INPUT [--target NAME] [--root View | --preview NAME_OR_INDEX] [--device phone|tablet] [--watch | --hot]
  check INPUT [--target NAME] [--root View | --preview NAME_OR_INDEX] [--device phone|tablet]
  export INPUT --output FILE [--target NAME] [--root View | --preview NAME_OR_INDEX] [--device phone|tablet]
  capabilities
  inspect
  tap LABEL_OR_ID
  hold LABEL_OR_ID
  fill LABEL_OR_ID TEXT
  drag LABEL_OR_ID DX DY
  pinch LABEL_OR_ID SCALE
  rotate LABEL_OR_ID RADIANS
  scroll LABEL_OR_ID POINTS
  freeze | advance MILLISECONDS | resume
  snapshot NAME | restore NAME
  type-size CATEGORY
  theme light|dark
  replay STEPS.json
  device phone|tablet|rotate
  screenshot --output FILE
  stop`

function parse(argv) {
  const options = { session: 'default' }
  const args = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--') { args.push(...argv.slice(i + 1)); break }
    if (!arg.startsWith('--')) { args.push(arg); continue }
    const name = arg.slice(2)
    if (['watch', 'json', 'hot'].includes(name)) options[name] = true
    else if (['root', 'preview', 'device', 'session', 'output', 'target'].includes(name)) {
      const value = argv[++i]
      if (!value || value.startsWith('--')) throw Error(`Expected a value for ${arg}`)
      options[name] = value
    } else throw Error(`Unknown option: ${arg}`)
  }
  const command = args.shift()
  const counts = { run: 1, check: 1, export: 1, tap: 1, hold: 1, fill: 2, drag: 3, scroll: 2, replay: 1, inspect: 0,
    capabilities: 0, pinch: 2, rotate: 2, snapshot: 1, restore: 1, freeze: 0, advance: 1, resume: 0,
    'type-size': 1, theme: 1, device: 1, screenshot: 0, stop: 0 }
  if (counts[command] !== args.length) throw Error(usage)
  if (!/^[\w-]{1,32}$/.test(options.session)) throw Error('Invalid session name')
  if (options.device || options.root || options.preview || options.target) {
    if (!['run', 'export', 'check'].includes(command)) throw Error('--device, --root, --target and --preview are build options')
    if (options.preview && options.root) throw Error('Choose either --preview or --root')
    if (options.device && !['phone', 'tablet'].includes(options.device)) throw Error('Expected --device phone|tablet')
  }
  if (command === 'device' && !['phone', 'tablet', 'rotate'].includes(args[0])) throw Error('Expected device phone|tablet|rotate')
  if (command === 'theme' && !['light','dark'].includes(args[0])) throw Error('Expected light or dark')
  if (['drag', 'scroll', 'pinch', 'rotate', 'advance'].includes(command)) {
    for (let i = command === 'advance' ? 0 : 1; i < args.length; i++) {
      if (!args[i].trim() || !Number.isFinite(Number(args[i]))) throw Error('Expected numeric value')
      args[i] = Number(args[i])
    }
    if (command === 'pinch' && args[1] <= 0) throw Error('Expected a positive scale')
    if (command === 'advance' && (args[0] < 0 || args[0] > 86400000)) throw Error('Advance by 0 to 86400000 milliseconds')
  }
  if (options.hot) options.watch = true
  if (options.watch && command !== 'run') throw Error('--watch requires run')
  if (['screenshot', 'export'].includes(command)) {
    if (!options.output) throw Error('Expected --output FILE')
    if (/\.swift$/i.test(resolve(options.output))) throw Error('Cannot overwrite Swift source')
  } else if (options.output) throw Error('--output requires screenshot or export')
  return { command, args, ...options }
}

// Replace the destination atomically rather than writing through a symlink
// or a hard link to a source file.
function save(output, data) {
  const temp = `${output}.${crypto.randomUUID()}.tmp`
  try {
    writeFileSync(temp, data, { flag: 'wx', mode: 0o600 })
    renameSync(temp, output)
  } finally { rmSync(temp, { force: true }) }
}

async function main() {
  const argv = process.argv.slice(2)
  if (!argv.length || ['--help', '-h'].includes(argv[0])) return console.log(usage)
  const { command, args, session, device = 'phone', root, preview, target, output, watch, hot, json } = parse(argv)
  function print(result) {
    if (result.error) result.diagnostics = diagnostics(result.error)
    if (json) return console.log(JSON.stringify(result))
    if (result.url) console.log(`${result.url}  build ${result.buildId}  session ${session}`)
    if (result.error) console.error(result.error)
    else if (!result.url) console.log(JSON.stringify(result, null, 2))
  }

  if (command === 'capabilities') return print(compatibility())
  if (['run', 'export', 'check'].includes(command)) {
    const scan = () => sources(args[0], watch, target)
    const storageID = createHash('sha256').update(`${resolve(args[0])}\0${target ?? ''}`).digest('hex')
    const compile = (source, buildId) => build({ ...source, storageID, device, root, preview, buildId, command })
    if (command === 'run') return serve({ session, watch, hot, scan, compile, print })
    const source = scan()
    const buildId = crypto.randomUUID()
    const { html, previews } = await compile(source, buildId)
    if (command === 'export') save(output, html)
    return print({ ok: true, buildId, files: source.files, modules: source.modules.map(m => m.name), previews, output })
  }

  if (command === 'replay') {
    const steps = JSON.parse(readFileSync(args[0], 'utf8'))
    if (!Array.isArray(steps)) throw Error('Expected an array of actions')
    args[0] = steps.map(step => {
      if (!Array.isArray(step) || !['tap', 'hold', 'drag', 'fill', 'scroll', 'device', 'theme', 'type-size', 'pinch', 'rotate', 'freeze', 'advance', 'resume'].includes(step[0]) ||
          !step.every(value => typeof value === 'string' || typeof value === 'number')) throw Error('Invalid replay action')
      const action = parse([step[0], '--', ...step.slice(1).map(String)])
      return [action.command, ...action.args]
    })
  }
  const result = await request(session, { command, args })
  if (result.error) process.exitCode = 1
  else if (command === 'screenshot') {
    save(output, Buffer.from(result.png, 'base64'))
    delete result.png
    result.output = output
  }
  print(result)
}

main().catch(error => {
  process.exitCode = 1
  if (process.argv.includes('--json')) console.log(JSON.stringify({ error: error.message, diagnostics: diagnostics(error.message) }))
  else console.error(error.message)
})
