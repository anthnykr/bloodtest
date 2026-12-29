import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

function executable() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  const candidates = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium']
  for (const dir of process.env.PATH.split(':')) {
    for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome']) {
      candidates.push(join(dir, name))
    }
  }
  const cache = join(homedir(), '.agent-browser/browsers')
  if (existsSync(cache)) for (const dir of readdirSync(cache).sort().reverse()) candidates.push(join(cache, dir, 'chrome'))
  const path = candidates.find(existsSync)
  if (!path) throw Error('Chrome or Chromium not found. Set CHROME_PATH to its executable.')
  return path
}

// Chrome's private CDP pipe uses NUL-delimited JSON on file descriptors 3 and 4.
// There is no debugging port, shared profile or external automation library.
export function chrome(flags = []) {
  const path = executable()
  const profile = mkdtempSync(join(tmpdir(), 'bloodtest-'))
  const child = spawn(path, ['--headless', '--remote-debugging-pipe', '--no-first-run',
    '--disable-background-networking', '--disable-dev-shm-usage', `--user-data-dir=${profile}`, ...flags, 'about:blank'],
    { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] })
  const pending = new Map()
  let next = 0, buffer = '', log = '', failure, sessionId
  function fail(error) {
    failure = error
    for (const { reject } of pending.values()) reject(error)
    pending.clear()
  }
  child.stderr.setEncoding('utf8').on('data', text => { log = (log + text).slice(-2000) })
  child.on('error', fail)
  child.stdio[3].on('error', fail)
  child.stdio[4].on('error', fail)
  child.stdio[4].setEncoding('utf8').on('data', text => {
    const messages = (buffer + text).split('\0')
    buffer = messages.pop()
    for (const message of messages) {
      const { id, result, error } = JSON.parse(message)
      const request = pending.get(id)
      if (!request) continue
      pending.delete(id)
      if (error) request.reject(Error(error.message))
      else request.resolve(result)
    }
  })
  const closed = new Promise(resolve => child.once('close', () => {
    fail(Error(`Chrome exited. ${log.trim()}`))
    rmSync(profile, { force: true, recursive: true, maxRetries: 3 })
    resolve()
  }))

  async function send(method, params, sessionId) {
    if (failure) throw failure
    const id = ++next
    const { promise, resolve, reject } = Promise.withResolvers()
    pending.set(id, { resolve, reject })
    const timer = setTimeout(() => reject(Error(`Chrome timed out: ${method}`)), 30000)
    child.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0')
    try { return await promise } finally { clearTimeout(timer); pending.delete(id) }
  }

  async function evaluate(fn, ...args) {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true,
    }, sessionId)
    if (exceptionDetails) {
      const message = exceptionDetails.exception?.description || exceptionDetails.text
      throw Error(message.split('\n    at ')[0])
    }
    return result.value
  }

  async function load(url, buildId) {
    if (!sessionId) {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
      sessionId = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId
      await send('Emulation.setDeviceMetricsOverride', {
        width: 1440, height: 1200, deviceScaleFactor: 1, mobile: false,
      }, sessionId)
    }
    const { errorText } = await send('Page.navigate', { url }, sessionId)
    if (errorText) throw Error(errorText)
    const deadline = Date.now() + 30000
    while (Date.now() < deadline) {
      const ready = await evaluate(async (url, buildId) => {
        if (location.href !== url) return false
        const error = document.getElementById('error')?.textContent.trim()
        if (error) throw Error(error)
        return !!window.preview && (await window.preview.inspect()).buildId === buildId
      }, url, buildId)
      if (ready) return
      await delay(50)
    }
    throw Error(`Preview did not initialize for build ${buildId}`)
  }

  async function act(command, args) {
    const state = await evaluate(async (command, args) => {
      if (command !== 'inspect' && command !== 'screenshot') await window.preview[command](...args)
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
      const error = document.getElementById('error')?.textContent.trim()
      if (error) throw Error(error)
      return await window.preview.inspect()
    }, command, args)
    if (command !== 'screenshot') return state
    const { data } = await send('Page.captureScreenshot', { format: 'png' }, sessionId)
    return { buildId: state.buildId, png: data }
  }

  async function close() {
    const timer = setTimeout(() => child.kill('SIGKILL'), 3000)
    send('Browser.close').catch(() => child.kill())
    await closed
    clearTimeout(timer)
  }
  return { load, act, evaluate, close }
}
