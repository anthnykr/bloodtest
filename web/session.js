// WASI clocks, Swift sleeps and animation samples share one timeline. Keep
// browser input and network deadlines on real time, even while paused.
let frozenAt = null, clockOffset = 0, epoch = performance.timeOrigin
const jobs = new Map()
function nowMS() { return frozenAt ?? performance.now() + clockOffset }

function scheduleJob(id, due) {
  const job = { due }
  jobs.set(id, job)
  if (frozenAt === null) job.timer = setTimeout(() => {
    jobs.delete(id)
    if (!failed) try { swift.preview_job(id) } catch (error) { fail(error) }
  }, Math.max(0, Math.ceil(due - nowMS())))
}

function freeze() {
  frozenAt = nowMS()
  cancelAnimationFrame(raf); raf = null
  clearTimeout(timer); timer = null
  for (const job of jobs.values()) clearTimeout(job.timer)
  frame()
}

function advance(ms) {
  if (frozenAt === null) throw Error('Freeze the clock before advancing')
  if (!Number.isFinite(ms) || ms < 0 || ms > 86400000) throw Error('Invalid time interval')
  const end = frozenAt + ms
  for (let count = 0; ; count++) {
    let next, due = end
    for (const [id, job] of jobs) {
      if (job.due <= end && (next === undefined || job.due < due)) { next = id; due = job.due }
    }
    if (next === undefined) break
    if (count === 10000) throw Error('Too many Swift jobs. Advance a smaller interval.')
    frozenAt = Math.max(frozenAt, due)
    jobs.delete(next)
    swift.preview_job(next)
    frame()
  }
  frozenAt = end
  frame()
}

function resume() {
  if (frozenAt === null) return
  clockOffset = frozenAt - performance.now()
  frozenAt = null
  for (const [id, job] of jobs) scheduleJob(id, job.due)
  frame()
}

const snapshotKey = `bloodtest:${bundle.storageID}:`
let savedValues, restoreBytes
const sessionBridge = {
  preview_enqueue(id, delay) { scheduleJob(id, nowMS() + Math.max(0, delay)) },
  preview_save(p, n) { savedValues = decoder.decode(serviceBytes(p, n)) },
  preview_read(p) { serviceBytes(p, restoreBytes.length).set(restoreBytes) },
}

// A page reload gives us a fresh heap and cancels old tasks and gestures.
// Keep snapshots tab-local; never put their data in links or agent output.
function saveSession(name) {
  const skipped = swift.preview_snapshot()
  if (skipped < 0) throw Error('Could not encode preview state')
  const key = name === undefined ? 'pending' : `named:${name}`
  sessionStorage.setItem(snapshotKey + key, JSON.stringify({
    savedValues, device, landscape, typeSize, dark, frozenAt, epoch,
    storage: name === undefined ? undefined : exportStorage(),
  }))
  return { skipped }
}

function restoreSession(name) {
  const saved = sessionStorage.getItem(snapshotKey + `named:${name}`)
  if (!saved) throw Error(`Unknown snapshot: ${name}`)
  sessionStorage.setItem(snapshotKey + 'pending', saved)
}

function loadSession() {
  let data
  try { data = sessionStorage.getItem(snapshotKey + 'pending') } catch { return }
  if (!data) return
  sessionStorage.removeItem(snapshotKey + 'pending')
  const saved = JSON.parse(data)
  if (saved.storage) importStorage(saved.storage)
  ;({ device, landscape, typeSize, dark, frozenAt } = saved)
  if (frozenAt !== null) epoch = saved.epoch
  $('theme').setAttribute('aria-pressed', dark)
  $('screen').classList.toggle('dark', dark)
  restoreBytes = serviceEncoder.encode(saved.savedValues)
  swift.preview_restore(restoreBytes.length)
  restoreBytes = undefined
}
