// One localStorage entry per project. Snapshot data contains only the current
// project's values, never a storage key, origin, or other project's records.
const serviceStorageKey = `bloodtest:${bundle.storageID}`
const serviceEncoder = new TextEncoder()
const serviceRequests = new Map()
// Foundation.URLError.Code raw values passed to the Swift continuation.
const serviceError = {
  cancelled: -999, badURL: -1000, timedOut: -1001, unsupportedURL: -1002, cannotConnectToHost: -1004,
  badServerResponse: -1011, cannotDecodeContentData: -1016, dataLengthExceedsMaximum: -1103,
}
let serviceBuffers = []

function exportStorage() {
  return JSON.parse(localStorage.getItem(serviceStorageKey) ?? '{}')
}

function importStorage(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data) || Object.entries(data).some(([key, value]) =>
    (key !== 'defaults' && !key.startsWith('table:')) || typeof value !== 'string')) {
    throw Error('Invalid preview storage')
  }
  localStorage.setItem(serviceStorageKey, JSON.stringify(data))
  if (swift) request(0)
}

window.addEventListener('storage', event => {
  if (swift && (event.key === serviceStorageKey || event.key === null)) request(0)
})

function serviceBytes(p, n) { return new Uint8Array(swift.memory.buffer, p >>> 0, n) }

// Enforce the limit on decoded bytes, including compressed or chunked bodies.
async function serviceResponseBytes(response) {
  if (!response.body) return new Uint8Array()
  const reader = response.body.getReader(), chunks = []
  let count = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    count += value.length
    if (count > (32 << 20)) {
      await reader.cancel()
      throw new RangeError('Response exceeds 32 MiB')
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(count)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length }
  return bytes
}

async function serviceFetch(id, { url, method, headers }, body, timeout, scale) {
  const controller = new AbortController(), { signal } = controller
  serviceRequests.set(id, controller)
  const timer = setTimeout(() => controller.abort(serviceError.timedOut), Math.min(2147483647, timeout * 1000))
  let error = 0, metadata, bytes, image
  try {
    // Even validation failures must resume the continuation asynchronously.
    await Promise.resolve()
    const target = URL.canParse(url) ? new URL(url) : null
    if (!target || target.username || target.password) error = serviceError.badURL
    else if (!['http:', 'https:'].includes(target.protocol)) error = serviceError.unsupportedURL
    else {
      const response = await fetch(target, { method, headers, body, signal, credentials: 'omit', referrerPolicy: 'no-referrer' })
      metadata = serviceEncoder.encode(JSON.stringify({ url: response.url, status: response.status,
        headers: Object.fromEntries(response.headers) }))
      bytes = await serviceResponseBytes(response)
      // Only AsyncImage treats non-2xx as a failure. URLSession returns the status and body.
      if (scale && !response.ok) error = serviceError.badServerResponse
      else if (scale) {
        const src = URL.createObjectURL(new Blob([bytes], { type: response.headers.get('content-type') ?? '' }))
        image = new Image()
        image.src = src
        signal.addEventListener('abort', () => image.removeAttribute('src'), { once: true })
        try { await image.decode() } finally { URL.revokeObjectURL(src) }
        bytes = new Uint8Array()
      }
    }
  } catch (e) {
    // Fetch deliberately doesn't distinguish CORS, DNS and other connection errors.
    error = image ? serviceError.cannotDecodeContentData :
      e instanceof RangeError ? serviceError.dataLengthExceedsMaximum : serviceError.cannotConnectToHost
  } finally {
    clearTimeout(timer)
    serviceRequests.delete(id)
  }
  if (signal.aborted) error = signal.reason
  if (!error && image) assets.set(`\0remote:${id}`, { image, scale })
  serviceBuffers = [metadata, bytes]
  try { swift.preview_service_complete(id, error, metadata?.length ?? 0, bytes?.length ?? 0, Number(!error && !!image)) }
  catch (e) { fail(e) }
  finally { serviceBuffers = [] }
}

const serviceBridge = {
  preview_fetch(id, p, n, body, count, timeout, scale) {
    const info = JSON.parse(decoder.decode(serviceBytes(p, n)))
    // A pending request must never retain a view into growable Wasm memory.
    serviceFetch(id, info, count ? serviceBytes(body, count).slice() : undefined, timeout, scale)
  },
  preview_cancel_fetch(id) { serviceRequests.get(id)?.abort(serviceError.cancelled) },
  preview_release_image(id) { assets.delete(`\0remote:${id}`) },
  preview_service_read(field, p, n) {
    serviceBytes(p, n).set(serviceBuffers[field])
    serviceBuffers[field] = null
  },
  preview_storage_get(p, n) {
    try {
      const value = exportStorage()[decoder.decode(serviceBytes(p, n))]
      if (value === undefined) return 0
      serviceBuffers[0] = serviceEncoder.encode(value)
      return serviceBuffers[0].length
    } catch { return -1 }
  },
  preview_storage_set(p, n, value, count) {
    try {
      const data = exportStorage(), key = decoder.decode(serviceBytes(p, n))
      data[key] = decoder.decode(serviceBytes(value, count))
      importStorage(data)
      return 1
    } catch {
      console.warn('Cannot save preview data. Check browser storage permissions and quota.')
      return 0
    }
  },
}
