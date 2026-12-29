import { once } from 'node:events'
import { lstatSync, mkdirSync, unlinkSync } from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { chrome } from './chrome.mjs'

// Actions go only over a per-user Unix socket. HTTP clients get their own
// independent preview, never access to the agent's browser or filesystem.
function socketPath(session) {
  const dir = join(homedir(), '.bloodtest')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const stat = lstatSync(dir)
  if (!stat.isDirectory() || stat.uid !== process.getuid() || stat.mode & 0o077) {
    throw Error(`Expected private directory (mode 700): ${dir}`)
  }
  return join(dir, session + '.sock')
}

export async function request(session, message) {
  const socket = net.connect(socketPath(session))
  socket.end(JSON.stringify(message))
  let reply = ''
  try {
    for await (const chunk of socket.setEncoding('utf8')) reply += chunk
  } catch (error) {
    if (['ENOENT', 'ECONNREFUSED'].includes(error.code)) throw Error(`No running session: ${session}`)
    throw error
  }
  if (!reply) throw Error(`Session closed: ${session}`)
  return JSON.parse(reply)
}

async function bind(server, session) {
  const path = socketPath(session)
  try {
    await once(server.listen(path), 'listening')
  } catch (error) {
    if (error.code !== 'EADDRINUSE' || !lstatSync(path).isSocket()) throw error
    const probe = net.connect(path)
    try {
      await once(probe, 'connect')
      probe.destroy()
      throw Error(`Session already running: ${session}`)
    } catch (e) {
      if (e.code !== 'ECONNREFUSED') throw e
      unlinkSync(path) // A previous process died without closing its socket.
      await once(server.listen(path), 'listening')
    }
  }
}

function diagnostic(error) {
  const text = error.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  return `<!doctype html><meta charset="utf-8"><title>Preview failed</title><pre id="error">${text}</pre>`
}

function reload(buildId, hot) {
  return `<script>setInterval(async () => {
    try {
      const response = await fetch('/revision')
      if (response.ok && await response.text() !== '${buildId}') {
        try { if (${!!hot}) window.preview?.snapshot() } finally { location.reload() }
      }
    } catch {}
  }, 500)</script>`
}

export async function serve({ session, watch, hot, scan, compile, print }) {
  let browser, url, key, buildId, html, parts, error, timer, replay, stopped = false
  // Serialize input and rebuilds: a tap must never run halfway through a reload.
  let queue = Promise.resolve()
  function enqueue(task) {
    const result = queue.then(task)
    queue = result.catch(() => {})
    return result
  }

  async function refresh() {
    if (stopped || (buildId && !watch)) return
    let source
    try { source = scan() } catch (e) { source = { key: e.message, error: e } }
    if (buildId && key === source.key) return
    key = source.key
    buildId = crypto.randomUUID()
    html = parts = error = replay = undefined
    try {
      if (source.error) throw source.error
      ;({ html, parts } = await compile(source, buildId))
      if (stopped) return
      if (hot && browser) await browser.evaluate(() => window.preview?.snapshot())
      browser ??= chrome()
      await browser.load(`${url}?build=${buildId}`, buildId)
    } catch (e) {
      parts = undefined
      error = e.message
      html = diagnostic(error)
      if (!watch) throw e
      if (!hot) {
        await browser?.close()
        browser = undefined
      }
    }
    if (!stopped) print({ session, url, buildId, error })
  }

  const web = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    if (req.method !== 'GET') return res.writeHead(405).end()
    const part = parts?.get(req.url)
    if (part) {
      const compressed = req.headers['accept-encoding']?.split(/,\s*/).includes('br')
      if (compressed) res.setHeader('Content-Encoding', 'br')
      const body = compressed ? part.br : part.raw
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length,
        'Cache-Control': 'private, max-age=31536000, immutable', Vary: 'Accept-Encoding' })
      return res.end(body)
    }
    if (req.url.startsWith('/?replay=')) {
      if (req.url !== replay?.path) return res.writeHead(410).end('Replay expired. Run the sequence again.')
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      // Module scripts run after parsing, so the steps are ready before startup.
      return res.end(html + `<script>window.replaySteps=${JSON.stringify(replay.steps).replaceAll('<', '\\u003c')}</script>`)
    }
    const agent = req.url === `/?build=${buildId}`
    if (!agent && req.url !== '/' && !(watch && req.url === '/revision')) return res.writeHead(404).end()
    if (watch && !agent) await enqueue(refresh)
    else if (!agent) await queue
    if (req.url === '/revision') return res.end(buildId)
    res.writeHead(error ? 500 : 200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(watch && !agent ? html + reload(buildId, hot) : html)
  })

  const controls = net.createServer({ allowHalfOpen: true }, async socket => {
    socket.on('error', () => socket.destroy())
    try {
      let body = ''
      socket.setEncoding('utf8').on('data', chunk => { body += chunk })
      await once(socket, 'end')
      if (!body) return socket.end()
      const { command, args } = JSON.parse(body)
      if (command === 'stop') {
        await stop()
        return socket.end(JSON.stringify({ stopped: session }))
      }
      const result = await enqueue(async () => {
        await refresh()
        if (error) return { error, buildId }
        if (command === 'snapshot') {
          const info = await browser.evaluate(name => window.preview.snapshot(name), args[0])
          return { buildId, snapshot: args[0], ...info }
        }
        if (command === 'restore') {
          await browser.evaluate(name => window.preview.restore(name), args[0])
          await browser.load(`${url}?build=${buildId}`, buildId)
          return browser.act('inspect', [])
        }
        if (command === 'replay') {
          replay = { path: `/?replay=${crypto.randomUUID()}`, steps: args[0] }
          try {
            const link = new URL(replay.path, url).href
            await browser.load(link, buildId)
            return { ...await browser.act('inspect', []), url: link }
          } catch (e) {
            replay = undefined
            await browser.load(`${url}?build=${buildId}`, buildId)
            throw e
          }
        }
        const state = await browser.act(command, args)
        if (state.buildId !== buildId) throw Error('Preview build changed during action')
        return state
      })
      socket.end(JSON.stringify(result))
    } catch (e) { socket.end(JSON.stringify({ error: e.message, buildId })) }
  })

  async function stop() {
    stopped = true
    clearTimeout(timer)
    if (controls.listening) controls.close()
    if (web.listening) web.close()
    await browser?.close()
  }
  await bind(controls, session)
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  async function poll() {
    await enqueue(refresh)
    if (watch && !stopped) timer = setTimeout(poll, 400)
  }
  try {
    await once(web.listen(Number(process.env.PORT || 0), '127.0.0.1'), 'listening')
    url = `http://127.0.0.1:${web.address().port}/`
    await poll()
  } catch (e) {
    await stop()
    throw e
  }
}
