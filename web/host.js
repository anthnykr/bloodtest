// A Wasm reactor gets a clock, entropy and console output, never a host filesystem.
function wasi(memory) {
  const view = () => new DataView(memory().buffer)
  const bytes = (p, n) => new Uint8Array(memory().buffer, p, n)
  const empty = (n, size) => { view().setUint32(n, 0, true); view().setUint32(size, 0, true); return 0 }
  return new Proxy({
    args_sizes_get: empty, environ_sizes_get: empty, args_get: () => 0, environ_get: () => 0,
    clock_time_get(id, precision, p) {
      const ms = nowMS() + (id === 0 ? epoch : 0)
      view().setBigUint64(p, BigInt(Math.floor(ms * 1e6)), true)
      return 0
    },
    clock_res_get(id, p) { view().setBigUint64(p, 1000000n, true); return 0 },
    random_get(p, n) {
      for (let i = 0; i < n; i += 65536) crypto.getRandomValues(bytes(p + i, Math.min(n - i, 65536)))
      return 0
    },
    fd_write(fd, iov, count, written) {
      if (fd !== 1 && fd !== 2) return 8
      let total = 0, line = ''
      for (let i = 0; i < count; i++, iov += 8) {
        const n = view().getUint32(iov + 4, true)
        line += decoder.decode(bytes(view().getUint32(iov, true), n)); total += n
      }
      console[fd === 1 ? 'log' : 'error'](line)
      view().setUint32(written, total, true)
      return 0
    },
    fd_prestat_get: () => 8,
    proc_exit(code) { throw Error(`Swift exited with status ${code}`) },
  }, { get: (obj, field) => obj[field] ?? (() => 52) }) // ENOSYS
}

async function instantiate(module, imports) {
  let stream, downloadError
  if (typeof module === 'string') {
    const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(module) : Uint8Array.from(atob(module), c => c.charCodeAt(0))
    stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  } else {
    let index = 0
    stream = new ReadableStream({
      async pull(controller) {
        let bytes
        try {
          const response = await fetch(module.urls[index++], { signal: AbortSignal.timeout(45000) })
          if (!response.ok) throw Error(`Preview download failed (HTTP ${response.status}).`)
          if (response.headers.get('content-type')?.startsWith('text/html')) throw Error('Reopen the preview link to reconnect.')
          bytes = new Uint8Array(await response.arrayBuffer())
        } catch (error) {
          // Streaming compilation can replace the original error with a generic CompileError.
          downloadError = error.name === 'TimeoutError' ? Error('The preview download timed out.') :
            error instanceof TypeError ? Error('Download interrupted. Check your connection and retry.') : error
          throw error
        }
        controller.enqueue(bytes)
        if (index === module.urls.length) controller.close()
        const bar = $('progress')
        bar.value += bytes.length
        $('percent').textContent = `${Math.floor(100 * bar.position)}%`
      }
    })
  }
  try {
    const response = new Response(stream, { headers: { 'Content-Type': 'application/wasm' } })
    const { instance } = await WebAssembly.instantiateStreaming(response, imports)
    return instance.exports
  } catch (error) { throw downloadError ?? error }
}

const decoder = new TextDecoder()
const $ = id => document.getElementById(id)
const ctx = $('canvas').getContext('2d')
const stride = 32 // engine/layout.blood, in doubles
const rows = [], parents = [], controls = [], texts = []
const matches = new Map(), snapshots = new Map(), exits = new Map(), recording = []
let layoutPtr, replaying = false
let swift, engine, selected, current, timer, raf, failed = false, animating = false
let device = bundle.device, landscape = false, dark = false, width, height
let typeSize = 'large'
const family = ['-apple-system,BlinkMacSystemFont,FreeSans,system-ui', 'ui-rounded,system-ui', 'ui-monospace,monospace', 'Georgia,serif']
let surface = ctx

// Borrow only for one synchronous engine call. A Wasm allocation can grow
// memory, so recreate views from the current buffer, even when reusing space.
let scratch = 0, capacity = 0
function engineBuffer(count) {
  if (count > capacity || !scratch) {
    if (scratch) engine.blood_free(scratch, capacity * 8)
    capacity = Math.max(64, count * 2)
    scratch = engine.blood_alloc(capacity * 8, 16) >>> 0
    if (!scratch) throw Error('Blood could not allocate scratch space')
  }
  return new Float64Array(engine.memory.buffer, scratch, count)
}

// Column order of the Dynamic Type curves in engine/text.blood.
const typeCategories = ['xSmall', 'small', 'medium', 'large', 'xLarge', 'xxLarge', 'xxxLarge',
  'accessibility1', 'accessibility2', 'accessibility3', 'accessibility4', 'accessibility5']

function color(value) {
  if (value.startsWith('color-mix(')) return value.replace(/\b(primary|secondary|row|grouped|field|separator)\b/g, name => color(name))
  if (value === 'primary') return dark ? '#fff' : '#000'
  if (value === 'secondary') return dark ? '#aaaab0' : '#86868a'
  if (value === 'row') return dark ? '#202024' : '#fff'
  if (value === 'grouped') return dark ? '#111114' : '#f2f2f7'
  if (value === 'field') return dark ? '#36363c' : '#eeeef3'
  if (value === 'separator') return dark ? '#3b3b42' : '#dadadb'
  return value
}

function request(delay) {
  if (failed || raf || frozenAt !== null) return
  if (timer && delay > 0) return
  clearTimeout(timer)
  const queue = () => { timer = null; raf = requestAnimationFrame(frame) }
  if (delay > 16) timer = setTimeout(queue, delay - 8)
  else queue()
}

// Swift emits preorder rows. Blood resolves typography, layout and paint
// order; the host keeps browser resources and accessible control metadata.
const bridge = {
  ...serviceBridge,
  ...sessionBridge,
  preview_request: request,
  preview_begin(kind) {
    const r = new Float64Array(stride)
    r[0] = kind
    r[2] = r[3] = r[11] = r[12] = -1
    const style = current ? { ...current.style } : { size: 17, weight: 400, design: 0, tint: '#0088ff', fg: 'primary', hit: true }
    if (current?.action) { delete style.id; delete style.label }
    if (kind === 6 && style.button !== 1) {
      style.fg = style.button === 3 || style.button === 5 ? 'white' : style.button === 4 ? 'primary' : style.tint
      if (style.disabled && !style.button) style.fg = 'secondary'
      if (style.button >= 2) r.set([12, 7, 12, 7], 7)
    }
    parents.push(current)
    current = { kind, style, r, text: '', index: rows.length, parent: current }
    if (kind === 6 && style.button >= 4) {
      current.glass = style.buttonGlass
      current.glassTint = style.button === 5 ? style.tint : style.buttonTint
      current.interactive = true
    }
    rows.push(current)
  },
  preview_path(p, count) {
    const data = new Float64Array(swift.memory.buffer, p, count)
    const path = new Path2D()
    for (let i = 0; i < count;) {
      switch (data[i++]) {
        case 0: path.moveTo(data[i++], data[i++]); break
        case 1: path.lineTo(data[i++], data[i++]); break
        case 2: path.quadraticCurveTo(data[i++], data[i++], data[i++], data[i++]); break
        case 3: path.bezierCurveTo(data[i++], data[i++], data[i++], data[i++], data[i++], data[i++]); break
        case 4: path.closePath(); break
        case 5: path.rect(data[i++], data[i++], data[i++], data[i++]); break
        default: throw Error('Invalid path command')
      }
    }
    if (current.fills) current.fills.push([current.ink, path])
    else current.path = path
  },
  preview_string(field, p, size) {
    const value = decoder.decode(new Uint8Array(swift.memory.buffer, p, size))
    const n = current
    switch (field) {
      case 0: n.text = value; break
      case 1: n.role = value; break
      case 2: n.style.label = value; break
      case 3: n.style.fg = value; break
      case 4: n.background = value; break
      case 5: n.style.id = value; break
      case 7: n.colors.push(value); n.stops.push(Number(value === 'transparent')); break
      case 8: n.style.tint = value; break
      case 9: n.shadow = value; break
      case 10: n.symbol = value; break
      case 11: n.asset = value; break
      case 12: n.transition = value; break
      case 13: n.removing = {}; exits.set(value, n.removing); break
      case 14: n.match = value; break
      case 15: n.ink = value; break
      case 46: n.glassTint = value; break
      case 51: n.style.buttonTint = value; break
      case 52: n.style.glassUnion = value; break
      case 53: n.groupKey = value; break
      case 70: n.inputType = value; break
      default: throw Error(`Unsupported string field ${field}`)
    }
  },
  preview_numbers(field, a, b, c, d) {
    const n = current, { r, style } = n
    switch (field) {
      case 1: n.action = a; break
      case 2: r.set([b, c, a], 4); break
      case 3: r.set([a, b], n.kind === 4 ? 16 : 2); break
      case 4: r.set([a, b, c, d], 7); break
      case 5: style.size = a; style.weight = style.override ?? b; style.design = c; style.fixed = !!d; break
      case 6: style.weight = style.override = a; break
      case 7: n.clip = a; break
      case 8: n.alpha = a; break
      case 9: r.set([a, b], 13); break
      case 10: n.checked = !!a; r[6] = a; break
      case 11:
        (n.gestures ??= []).push({ role: n.role, action: n.action, threshold: a, count: b, duration: c })
        break
      case 12: case 48: case 49: n.gradient = [field, a, b, c, d]; n.colors = []; n.stops = []; break
      case 50: n.stops.push(a); break
      case 13: n.stroke = a; break
      case 14: r[6] = a; break
      case 15: r.set([a, b], 11); break
      case 16: r.set([a, b, 1], 13); break
      case 17: n.rotate = a; n.scale = b; break
      case 18: style.disabled ||= !!a; break
      case 19: style.hit &&= !!a; break
      case 20: style.button = a; style.buttonGlass = b; delete style.buttonTint; break
      case 21: n.blur = a; n.dx = b; n.dy = c; break
      case 22: rows[0].r.fill(0, 7, 11); break
      case 23: n.clip = 0; r[28] = a; break
      case 24: style.lines = a; break
      case 25: style.align = a; break
      case 26: r[6] = a; break
      case 27:
        // Covered controls no longer own their handler IDs. Keep the view
        // behind the modal, but never send it input or expose it to agents.
        for (const row of rows) row.covered = true
        current.modalStart = rows.length
        r.set(current.safeInsets, 7)
        break
      case 28: r[28] = a; break
      case 29: (n.removing ?? n).effect = [a,b,c,d]; break
      case 30: (n.removing ?? n).effect.push(a,b); break
      case 31: n.geometry = [a,b,c,d]; break
      case 32: matches.set(n.match, [a,b,c,d]); break
      case 33: n.simultaneous = true; break
      case 34: n.fills = []; break
      case 40: style.typeSize = a; break
      case 41: r[24] = a; r[27] = 1; break
      case 42: n.mask = style.mask = n.parent.masked = true; style.hit = false; break
      case 43: n.clip = 0; n.clipRule = a ? 'evenodd' : 'nonzero'; break
      case 44: n.blurRadius = a; n.opaque = !!b; break
      case 45: n.material = a; break
      case 46: n.glass = a; n.interactive = !!b; break
      case 47: n.ellipse = true; break
      case 51: n.shapes = []; n.gap = a; style.glassGroup = n; break
      case 52: n.glassTransition = true; break
      case 70:
        n.range = [a,b,c,d]
        if (n.inputType === 'range') r.set([1,a,b,d], 28)
        break
      case 71: style.focused = !!a; break
      case 72: style.focusAction = a; break
      case 73: style.submitAction = a; break
      default: throw Error(`Unsupported numeric field ${field}`)
    }
  },
  preview_end() {
    const n = current, { style, r, kind } = n
    r[1] = rows.length * stride
    if (n.parent?.modalStart === n.index) r[26] = 1
    if (!style.fixed && [5,7,8,12].includes(kind)) {
      const category = style.typeSize ?? typeCategories.indexOf(typeSize)
      style.size = engine.text_size(style.size, category)
    }
    if ([5, 7, 8].includes(kind)) {
      n.font = `${style.weight} ${style.size}px ${family[style.design]}`
      n.simple = !appleFonts && !style.design && /^[\x20-\x7e\n]*$/.test(n.text)
      r[17] = layoutText(n)
      if (kind === 8) r[25] = n.lineHeight
    }
    if (kind === 12) {
      const asset = assets.get(n.asset)
      r[16] = asset ? asset.image.naturalWidth / asset.scale : style.size
      r[17] = asset ? asset.image.naturalHeight / asset.scale : style.size
      r[29] = asset ? asset.image.naturalWidth / asset.image.naturalHeight : 1
      // Image's specialized .scaledToFit/Fill methods preserve its Image
      // type. Give resizable images the same layout wrapper as other views.
      if (r[28] && r[11] >= 0) {
        const wrapper = { kind: 16, style, index: n.index, parent: n.parent, r: new Float64Array(stride) }
        wrapper.r.set([16, r[1] + stride, -1, -1, r[28] - 1, 0, r[16]/r[17]])
        wrapper.r[11] = wrapper.r[12] = -1
        rows[n.index] = n.parent = wrapper
        n.index = rows.length; r[1] += stride
        rows.push(n)
      }
    }
    if (n.gestures && n.parent?.simultaneous) {
      n.parent.gestures.push(...n.gestures)
    } else if (n.action && style.hit) {
      if (n.gestures) {
        const primary = n.gestures.find(g => g.role === 'drag') ?? n.gestures[0]
        n.role = primary.role; n.action = primary.action; n.threshold = primary.threshold
      }
      const content = rows.slice(n.index).filter(item => !item.style.mask && item.inputType !== 'password')
      n.label = style.label || (n.role === 'scroll' ? 'Scroll' : content.map(item => item.text).filter(Boolean).join(' '))
        || content.find(item => item.symbol)?.symbol || content.find(item => item.asset)?.asset || n.role
    }
    current = parents.pop()
  }
}

function rect(x, y, w, h, radius) {
  const path = new Path2D()
  path.roundRect(x, y, w, h, Math.max(0, radius))
  return path
}

function shapePath(n, x, y, w, h, radius) {
  if (n.path) return n.path
  if (n.ellipse) {
    const path = new Path2D()
    path.ellipse(x+w/2, y+h/2, w/2, h/2, 0, 0, 2*Math.PI)
    return path
  }
  const side = Math.min(w,h)
  if (radius === -1) return rect(x+(w-side)/2, y+(h-side)/2, side, side, side/2)
  if (n.r[6] === -2 && w !== h && side > 0) {
    const points = engineBuffer(40)
    const r = engine.paint_capsule(points.byteOffset, points.length, w, h)
    const path = new Path2D()
    path.moveTo(points[38], points[39])
    for (const start of [0,20]) {
      path.lineTo(points[start], points[start+1])
      for (let i = start+2; i < start+20; i += 6) path.bezierCurveTo(...points.subarray(i,i+6))
    }
    path.closePath()
    const result = new Path2D()
    result.addPath(path, new DOMMatrix(w > h ? [r,0,0,r,x,y] : [0,r,r,0,x,y]))
    return result
  }
  return rect(x,y,w,h,radius === -2 ? side/2 : radius)
}

// Masks need the combined alpha of the entire mask view; a blur should smear
// the finished subtree, not each component separately. Reuse the backing
// stores at the same nesting depth, and composite through the parent's clip.
const layers = [], surfaces = []
function beginLayer() {
  const { width, height } = surface.canvas
  const layer = layers[surfaces.length] ??= new OffscreenCanvas(width, height).getContext('2d')
  if (layer.canvas.width !== width || layer.canvas.height !== height) {
    layer.canvas.width = width; layer.canvas.height = height
  } else layer.reset()
  layer.setTransform(surface.getTransform())
  surfaces.push(surface)
  surface = layer
}

function endLayer(n) {
  const image = surface.canvas
  const ctx = surface = surfaces.pop()
  ctx.save()
  ctx.resetTransform()
  if (n.mask) ctx.globalCompositeOperation = 'destination-in'
  if (n.blurRadius) ctx.filter = `blur(${n.blurRadius * 2}px)`
  ctx.drawImage(image, 0, 0)
  ctx.restore()
}

function drawMaterial(ctx, n, path, w, h) {
  const clear = n.glass === 2
  const blur = n.glass ? (clear ? 1 : 3) : [0,10,14,18,22,26,18][n.material]
  const opacity = n.glass ? (clear ? 0.07 : 0.57) : [0,.22,.37,.56,.72,.86,.64][n.material]
  // Sample the pixels behind this shape in backing-store coordinates, rather
  // than redrawing the scene or blurring the foreground content.
  ctx.save()
  ctx.clip(path)
  ctx.save()
  ctx.resetTransform()
  ctx.filter = `blur(${blur * 2}px) saturate(1.5)`
  ctx.drawImage(ctx.canvas, 0, 0)
  ctx.restore()
  ctx.fillStyle = `rgba(${dark ? '30,30,36' : '250,250,255'},${opacity})`
  ctx.fill(path)
  if (n.glass) {
    if (n.glassTint) {
      ctx.fillStyle = `color-mix(in srgb, ${color(n.glassTint)} ${clear ? 60 : 94}%, transparent)`
      ctx.fill(path)
    }
    const sheen = ctx.createLinearGradient(0,0,w*.2,h)
    sheen.addColorStop(0, '#ffffff40'); sheen.addColorStop(.5, '#ffffff00'); sheen.addColorStop(1, '#00000012')
    ctx.fillStyle = sheen; ctx.fill(path)
    const rim = ctx.createLinearGradient(0,0,w,h)
    rim.addColorStop(0, '#ffffffef'); rim.addColorStop(.45, '#ffffff30'); rim.addColorStop(1, '#ffffffaa')
    ctx.strokeStyle = rim; ctx.lineWidth = n.interactive ? 3 : 2; ctx.stroke(path)
  }
  ctx.restore()
}

const assets = new Map(), symbols = new Map(), missingAssets = new Set(), missingSymbols = new Set()
let symbolMask
function drawSymbol(name, w, h) {
  const ctx = surface
  if (!symbols.has(name)) {
    const bytes = serviceEncoder.encode(name)
    const ptr = engineBuffer(Math.ceil(bytes.length / 8)).byteOffset
    new Uint8Array(engine.memory.buffer, ptr, bytes.length).set(bytes)
    engine.paint_symbol(ptr, bytes.length)
  }
  const { path, detail, fill, missing } = symbols.get(name)
  if (missing) missingSymbols.add(name)
  ctx.scale(w/24, h/24)
  // Cutouts must reveal arbitrary backgrounds, not a solid white stroke.
  const ink = fill && detail ? symbolMask ??= new OffscreenCanvas(192,192).getContext('2d') : ctx
  if (ink !== ctx) { ink.reset(); ink.scale(8,8); ink.fillStyle = ctx.fillStyle }
  ink.lineWidth = 2.2; ink.lineJoin = ink.lineCap = 'round'; ink.strokeStyle = ink.fillStyle
  if (fill) ink.fill(path)
  ink.stroke(path)
  if (detail) {
    if (fill) { ink.globalCompositeOperation = 'destination-out'; ink.strokeStyle = 'black' }
    ink.stroke(detail)
  }
  if (ink !== ctx) ctx.drawImage(ink.canvas,0,0,24,24)
}

const painter = {
  ...textPainter,
  ...glassPainter,
  canvas_transform(x, y, angle, sx, sy, ox, oy, opacity) {
    surface.translate(x, y)
    if (angle) surface.rotate(angle)
    surface.scale(sx, sy)
    surface.translate(ox, oy)
    surface.globalAlpha *= opacity
  },
  canvas_gradient(kind, a, b, c, d) {
    surface.fillStyle = kind === 48 ? surface.createRadialGradient(a,b,c,a,b,d)
      : kind === 49 ? surface.createConicGradient(c,a,b) : surface.createLinearGradient(a,b,c,d)
  },
  canvas_stop(at, index, mix) {
    const colors = selected.colors, ink = color(colors[index])
    surface.fillStyle.addColorStop(at, mix < 0 ? `rgb(from ${ink} r g b / 0)` : mix === 0 ? ink
      : `color-mix(in oklab, ${color(colors[index-1])}, ${ink} ${mix}%)`)
  },
  canvas_symbol(key, length, p, count, d, size, inset, scale, fill, missing) {
    const read = (p, n) => decoder.decode(new Uint8Array(engine.memory.buffer, p, n))
    const detail = size ? new Path2D() : null
    if (detail) {
      const transform = new DOMMatrix().translate(inset, inset).scale(scale)
      for (const part of read(d, size).split('|')) detail.addPath(new Path2D(part), transform)
    }
    symbols.set(read(key, length), { path: new Path2D(read(p, count)), detail, fill, missing })
  },
  canvas_wrap(index, width) {
    return layoutText(rows[index], width)
  },
  canvas_placed() {
    // Resolve every source before drawing, even if its followers come first.
    for (const n of rows) {
      if (!n.match || n.geometry[0] < 0) continue
      current = n
      const box = new Float64Array(engine.memory.buffer, layoutPtr + (n.index*stride + 20)*8, 4)
      swift.preview_match(n.geometry[0], ...box)
    }
    prepareGlass()
    current = null
  },
  canvas_push(index, x, y, w, h) {
    const n = selected = replaying ? index : rows[index]
    const ctx = surface
    if (!replaying && n.transition) {
      const snapshot = { root: n, commands: [], transform: ctx.getTransform(), alpha: ctx.globalAlpha }
      snapshots.set(n.transition, snapshot)
      recording.push(snapshot)
    }
    for (const s of recording) s.commands.push(() => painter.canvas_push(n,x,y,w,h))
    ctx.save()
    if (n.r[26]) {
      ctx.fillStyle = 'rgba(0,0,0,0.32)'
      ctx.fillRect(0, 0, width, height)
    }
    if (n.effect) engine.paint_effect(x,y,w,h, 0, ...n.effect)
    if (!replaying && n.match && matches.has(n.match)) {
      const [,props,ax,ay] = n.geometry
      engine.paint_match(x,y,w,h, props,ax,ay, ...matches.get(n.match))
    }
    if (n.rotate !== undefined) engine.paint_effect(x,y,w,h, n.rotate, 0,0,n.scale,1,.5,.5)
    if (n.clipRule) {
      ctx.translate(x,y)
      ctx.clip(shapePath(n,0,0,w,h,n.r[6]), n.clipRule)
      ctx.translate(-x,-y)
    } else if (n.clip !== undefined) ctx.clip(rect(x, y, w, h, n.clip))
    if (n.opaque) ctx.clip(rect(x,y,w,h,0))
    if (n.alpha !== undefined) ctx.globalAlpha *= n.alpha
    if (n.shadow) {
      ctx.shadowColor = color(n.shadow); ctx.shadowBlur = n.blur * 2; ctx.shadowOffsetX = n.dx * 2; ctx.shadowOffsetY = n.dy * 2
    }
    if (n.background) {
      // Let an immediately enclosing corner clip antialias the edge once.
      const p = n.parent
      const inset = p?.clip !== undefined && p.x === x && p.y === y && p.w === w && p.h === h ? .5 : 0
      ctx.fillStyle = color(n.background)
      ctx.fillRect(x-inset, y-inset, w+2*inset, h+2*inset)
    }
    if (n.action && n.style.disabled) ctx.globalAlpha *= 0.48
    if (n.shapes) { n.transform = ctx.getTransform(); n.opacity = ctx.globalAlpha }
    n.bounds = n.parent?.bounds ?? [0,0,width,height]
    if (!replaying && !n.style.mask && (n.label || n.lines || n.clip !== undefined)) {
      const { a,b,c,d,e,f } = ctx.getTransform(), box = engineBuffer(6)
      box.set(n.bounds)
      const visible = engine.paint_bounds(box.byteOffset, box.length, x,y,w,h, a,b,c,d,e,f)
      if (n.clip !== undefined) n.bounds = box.slice(0,4)
      if (!n.covered && visible && ctx.globalAlpha > 0 && surfaces.every(layer => layer.globalAlpha > 0)) {
        if (n.lines && n.inputType !== 'password') texts.push(n.text)
        if (n.label) {
          n.control = { id: n.style.id ?? `view-${n.action}`, label: n.label, role: n.role, disabled: !!n.style.disabled,
            checked: n.checked, x: box[0], y: box[1], width: box[4], height: box[5],
            inputType: n.inputType, range: n.range, focused: n.style.focused,
            fontSize: n.kind === 8 ? n.style.size : undefined,
            focusAction: n.style.focusAction, submitAction: n.style.submitAction,
            action: n.action, gestures: n.gestures, threshold: n.threshold, value: n.kind === 8 ? n.text : undefined }
          controls.push(n.control)
        }
      }
    }
    n.x = x; n.y = y; n.w = w; n.h = h
    if (n.mask || n.masked || n.blurRadius) beginLayer()
  },
  canvas_draw(kind, x, y, w, h, radius) {
    const n = selected, s = n.style, ctx = surface
    for (const snapshot of recording) snapshot.commands.push(() => painter.canvas_draw(kind,x,y,w,h,radius))
    ctx.save()
    ctx.translate(n.x, n.y)
    ctx.fillStyle = color(s.fg)
    switch (kind) {
      case 1: drawText(n, x, y, w, h); break
      case 2:
        if (n.glass) paintGlass(ctx,n,w,h)
        else if (s.button === 2 || s.button === 3) {
          ctx.fillStyle = color(s.tint); if (s.button === 2) ctx.globalAlpha *= 0.14
          ctx.fill(rect(x,y,w,h,radius))
        }
        break
      case 3: case 4: case 5:
        ctx.fillStyle = kind === 4 ? 'white' : kind === 5 ? (dark ? '#333' : '#efeff4') : n.checked ? '#34c759' : dark ? '#ebebf533' : '#3c3c434d'
        ctx.fill(rect(x,y,w,h,radius)); break
      case 6: {
        if (n.fills) {
          for (const [ink, path] of n.fills) { ctx.fillStyle = color(ink); ctx.fill(path) }
          break
        }
        if (n.gradient) {
          const [kind] = n.gradient
          // SwiftUI evaluates angular gradients in the unit rectangle. Clip
          // in points first so normalizing the axes doesn't distort the shape.
          if (kind === 49) {
            if (!w || !h) break
            ctx.clip(shapePath(n,x,y,w,h,radius))
            ctx.scale(w,h)
          }
          const stops = engineBuffer(n.stops.length)
          stops.set(n.stops)
          engine.paint_gradient(stops.byteOffset, stops.length, w, h, ...n.gradient)
          if (kind === 49) { ctx.fillRect(-1,-1,3,3); break }
        }
        const path = shapePath(n,x,y,w,h,radius)
        if (n.glass) paintGlass(ctx,n,w,h)
        else if (n.material) drawMaterial(ctx,n,path,w,h)
        else if (n.stroke !== undefined) {
          ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = n.stroke; ctx.stroke(path)
        } else ctx.fill(path)
        break
      }
      case 7: {
        if (replaying) break
        const horizontal = n.kind === 11
        if (n.control) Object.assign(n.control, { axis: horizontal ? 'horizontal' : 'vertical', offset: x, maxOffset: y })
        if (!n.covered && x !== n.r[6]) swift.preview_event(n.action, 0, x, 0)
        break
      }
      case 8: {
        const asset = assets.get(n.asset)
        if (n.asset !== undefined && !asset) missingAssets.add(n.asset)
        ctx.translate(x, y)
        if (asset) ctx.drawImage(asset.image, 0, 0, w, h)
        else drawSymbol(n.symbol ?? 'questionmark.square', w, h)
        break
      }
      case 9: ctx.fillStyle = color(s.tint); ctx.fill(rect(x,y,w,h,radius)); break
      case 10: ctx.fillStyle = dark ? '#414146' : '#e5e5ea'; ctx.fill(rect(x,y,w,h,radius)); break
      case 11:
        ctx.fillStyle = 'white'; ctx.shadowColor = '#0003'; ctx.shadowBlur = 16; ctx.shadowOffsetY = 3
        ctx.fill(rect(x,y,w,h,radius)); break
      case 12: n.thumb = rect(n.x+x,n.y+y,w,h,radius); break
    }
    ctx.restore()
  },
  canvas_pop() {
    for (const s of recording) s.commands.push(painter.canvas_pop)
    if (!replaying && selected.transition) recording.pop()
    if (selected.mask || selected.masked || selected.blurRadius) endLayer(selected)
    const ctx = surface
    if (selected.thumb) { ctx.fillStyle = dark ? '#ffffff66' : '#00000044'; ctx.fill(selected.thumb) }
    selected = selected.parent
    ctx.restore()
  }
}

function fail(error) {
  failed = true
  $('loading').hidden = true
  $('screen').hidden = true
  $('failure').hidden = false
  $('error').textContent = error.message || String(error)
  $('status').textContent = 'Failed'
  $('status').className = 'failed'
  $('targets').replaceChildren()
  console.error(error)
}

function frame() {
  cancelAnimationFrame(raf); raf = null
  if (failed) return
  try {
    rows.length = texts.length = controls.length = 0
    matches.clear(); exits.clear()
    missingSymbols.clear()
    missingAssets.clear()
    ctx.setTransform(2, 0, 0, 2, 0, 0)
    ctx.fillStyle = dark ? '#111114' : 'white'; ctx.fillRect(0,0,width,height)
    bridge.preview_begin(3)
    const [side, top, bottom] = device === 'tablet' ? [0,24,20] : landscape ? [47,0,21] : [0,47,34]
    current.safeInsets = [side, top, side, bottom]
    current.r.set(current.safeInsets, 7)
    swift.preview_frame(width, height, width - 2 * side, height - top - bottom, Number(dark), nowMS()/1000, typeCategories.indexOf(typeSize))
    bridge.preview_end()
    const count = rows.length * stride
    const ptr = engine.blood_alloc(count * 8, 16) >>> 0
    if (!ptr) throw Error('Blood could not allocate a display list')
    try {
      layoutPtr = ptr
      const data = new Float64Array(engine.memory.buffer, ptr, count)
      rows.forEach((n, i) => data.set(n.r, i*stride))
      if (!engine.render(ptr, count, width, height)) throw Error('Invalid Blood display list')
    } finally { engine.blood_free(ptr, count * 8) }
    animating = !!swift.preview_finish() || glassMoving
    if (animating) request(0)
    // Exits replay only paint operations. They must not recreate controls,
    // run callbacks, or push surviving siblings out of their new positions.
    for (const [key, snapshot] of snapshots) {
      const { root, commands, transform, alpha } = snapshot
      if (rows[root.index] === root) continue
      if (!exits.has(key)) { snapshots.delete(key); continue }
      if (Array.from(exits.keys()).some(other => key.startsWith(other + '/'))) continue
      root.effect = exits.get(key).effect
      ctx.save(); ctx.setTransform(transform); ctx.globalAlpha = alpha
      replaying = true
      for (const paint of commands) paint()
      replaying = false
      ctx.restore()
    }
    syncTargets()
  } catch (e) { fail(e); throw e }
}

function findControl(key) {
  const matches = controls.filter(c => c.id === key || c.label === key)
  if (matches.length !== 1) throw Error(`${matches.length ? 'Ambiguous' : 'Unknown'} control: ${key}`)
  if (matches[0].disabled) throw Error(`Disabled control: ${key}`)
  return matches[0]
}

function sendEvent(c, phase = 0, x = 0, y = 0, startX = 0, startY = 0) {
  if (c.disabled) return
  try { swift.preview_event(c.action, phase, x, y, startX, startY) } catch (e) { fail(e); throw e }
}

function dispatch(c, ...args) {
  sendEvent(c, ...args)
  frame()
}

// WheelEvent.deltaMode occupies 0..2; the other modes match input_scroll.
const scrollMode = { points: 3, swipe: 4, release: 5, coast: 6 }
function scrollByPoints(c, delta, mode = scrollMode.points) {
  cancelAnimationFrame(momentum)
  if (c.role !== 'scroll') throw Error(`Not scrollable: ${c.label}`)
  if (!Number.isFinite(delta)) throw Error('Expected numeric distance in points')
  scrollInput(c, mode, delta)
}

function scrollInput(c, mode, value, time = 0, session) {
  const motion = engineBuffer(7) // ScrollMotion in engine/input.blood
  if (session) motion.set(session.motion)
  const pixels = mode === 0 || mode === scrollMode.swipe ? $('canvas').getBoundingClientRect().width : width
  const coast = engine.input_scroll(motion.byteOffset, mode, value, time, c?.offset ?? 0, c?.maxOffset ?? 0,
    c?.axis === 'horizontal' ? c.width : c?.height, width, pixels)
  const offset = motion[6]
  if (session) {
    const capture = motion[5] && !session.motion[5]
    session.motion.set(motion)
    if (capture) targets.setPointerCapture(session.pointer)
  }
  if (c && offset !== c.offset) dispatch(c, 0, offset)
  return coast
}

// Targets are siblings over the canvas. A wheel or swipe over a button still
// belongs to the innermost scroll viewport under the pointer.
const targets = $('targets')
watchGlass($('screen'))
function scrollAt(e) {
  const views = controls.filter(c => c.role === 'scroll' && !c.disabled && c.maxOffset > 0)
  if (!views.length) return
  const box = $('canvas').getBoundingClientRect(), rects = engineBuffer(4 * views.length)
  views.forEach((c, i) => rects.set([c.x, c.y, c.width, c.height], i * 4))
  return views[engine.input_scroll_at(rects.byteOffset, views.length, e.clientX, e.clientY, box.left, box.top, box.width, width)]
}
targets.addEventListener('wheel', e => {
  if (e.target.matches('textarea') && e.target.scrollHeight > e.target.clientHeight) return
  const c = scrollAt(e)
  if (!c || e.ctrlKey) return
  e.preventDefault()
  const delta = c.axis === 'horizontal' ? e.deltaX || e.deltaY : e.deltaY
  scrollByPoints(c, delta, e.deltaMode)
}, { passive: false })
let swipe, momentum
function currentScroll(c) {
  return controls.find(item => item.action === c.action && item.id === c.id && item.role === 'scroll' && !item.disabled)
}
targets.onpointerdown = e => {
  cancelAnimationFrame(momentum)
  if (!e.isPrimary || e.button !== 0 || e.target.matches('input,textarea,[data-role=drag]')) return
  const c = scrollAt(e)
  if (!c) return
  const start = c.axis === 'horizontal' ? e.clientX : e.clientY
  swipe = { c, pointer: e.pointerId, motion: new Float64Array([start, c.offset, e.timeStamp, 0, 0, 0, 0]) }
}
targets.onpointermove = e => {
  if (e.pointerId !== swipe?.pointer) return
  const { c } = swipe
  scrollInput(currentScroll(c), scrollMode.swipe, c.axis === 'horizontal' ? e.clientX : e.clientY, e.timeStamp, swipe)
}
window.addEventListener('pointercancel', e => { if (e.pointerId === swipe?.pointer) swipe = null })
window.addEventListener('pointerup', e => {
  if (e.pointerId !== swipe?.pointer) return
  const session = swipe
  swipe = null
  if (!scrollInput(session.c, scrollMode.release, e.timeStamp, performance.now(), session)) return
  function coast() {
    const viewport = currentScroll(session.c)
    if (!viewport || failed) return
    if (scrollInput(viewport, scrollMode.coast, 0, performance.now(), session)) momentum = requestAnimationFrame(coast)
  }
  momentum = requestAnimationFrame(coast)
})

const gestureRole = { button: 0, hold: 1, drag: 2, pinch: 3, rotation: 4 }
const gestureEvent = { down: 0, move: 1, up: 2, cancel: 3, pair: 4, timer: 5, command: 6 }
function gestureSession(gestures, box, scale = 1, taps = new Float64Array(2)) {
  // One Touch header followed by Recognizer rows, all in doubles. Save the
  // whole result before dispatch: a Swift callback can redraw and reuse scratch.
  const header = 17, row = 7, timers = []
  const state = new Float64Array(header + gestures.length * row)
  state.set([box?.left ?? 0, box?.top ?? 0, box?.width ?? 0, box?.height ?? 0, scale], 2)
  gestures.forEach((g, i) => state.set([gestureRole[g.role], g.threshold, g.count], header + i * row))
  return function recognize(event, x = 0, y = 0, time = 0, second, timer = 0) {
    const data = engineBuffer(state.length)
    data.set(state); data.set(taps)
    engine.input_gesture(data.byteOffset, data.byteOffset + header * 8, gestures.length, event,
      x, y, second?.clientX ?? 0, second?.clientY ?? 0, time, timer)
    state.set(data); taps.set(state.subarray(0, 2))
    gestures.forEach((g, i) => {
      const at = header + i * row, phase = state[at + 3]
      if (phase < 0) return
      if (g.role === 'hold') {
        if (phase === 3) clearTimeout(timers[i])
        dispatch(g, phase)
        if (phase === 1) timers[i] = setTimeout(() => {
          if (controls.some(item => !item.disabled && item.gestures?.some(v => v.action === g.action))) {
            recognize(gestureEvent.timer, 0, 0, 0, undefined, i)
          }
        }, g.duration * 1000)
      } else if (g.role === 'button') dispatch(g)
      else {
        dispatch(g, phase, state[at + 4], state[at + 5], state[7], state[8])
        if (event === gestureEvent.command) dispatch(g, 2, state[at + 4], state[at + 5], state[7], state[8])
      }
    })
  }
}

function listenForGestures(el, index) {
  const taps = new Float64Array(2)
  el.oncontextmenu = e => e.preventDefault()
  el.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return
    const box = el.getBoundingClientRect(), scale = $('canvas').getBoundingClientRect().width / width
    const c = controls[index]
    const recognize = gestureSession(c.gestures, box, scale, taps)
    const transforms = c.gestures.some(g => g.role === 'pinch' || g.role === 'rotation')
    // Redrawing may replace the element under the pointer. Capture on the
    // persistent container and route the remaining events by Swift handle.
    const owner = c.role === 'button' && !transforms ? el : targets
    const lifetime = new AbortController()
    owner.setPointerCapture(e.pointerId)
    for (const type of ['pointermove','pointerup','pointercancel','lostpointercapture']) {
      owner.addEventListener(type, update, { signal: lifetime.signal })
    }
    let first = e, second
    if (transforms) owner.addEventListener('pointerdown', event => {
      if (event.isPrimary || second || event.target !== el || event.pointerType !== e.pointerType) return
      second = event
      swipe = null
      owner.setPointerCapture(event.pointerId)
      recognize(gestureEvent.pair, first.clientX, first.clientY, event.timeStamp, second)
    }, { signal: lifetime.signal })
    recognize(gestureEvent.down, e.clientX, e.clientY, e.timeStamp)
    function update(event) {
      if (event.pointerId === e.pointerId) first = event
      else if (event.pointerId === second?.pointerId) second = event
      else return
      const type = event.type === 'pointermove' ? gestureEvent.move : event.type === 'pointerup' ? gestureEvent.up : gestureEvent.cancel
      if (type !== gestureEvent.move) lifetime.abort()
      recognize(type, first.clientX, first.clientY, event.timeStamp, second)
    }
  }
  el.onclick = e => {
    if (e.detail === 0) for (const g of controls[index].gestures) if (g.role === 'button') dispatch(g)
  }
}

function submit(c, el) {
  if (c.submitAction) sendEvent({ action: c.submitAction })
  el.blur()
  frame()
}

function listenForInput(el, index) {
  const focus = phase => {
    const c = controls[index]
    // Focus and blur can fire during syncTargets. Never recursively draw here.
    if (c.focusAction) sendEvent({ action: c.focusAction }, phase)
    if (c.role === 'textbox') sendEvent(c, phase)
    if (c.role === 'date' && phase === 2 && !el.value) el.value = c.value
  }
  el.onfocus = () => focus(1)
  el.onblur = () => focus(2)
  el.onkeydown = e => {
    const c = controls[index]
    if (e.key !== 'Enter' || e.isComposing || c.role !== 'textbox' || c.inputType === 'textarea') return
    e.preventDefault()
    submit(c, el)
  }
  let dragging = false
  if (el.type === 'range') {
    el.onpointerdown = e => {
      if (!e.isPrimary || e.button !== 0) return
      dragging = true
      sendEvent(controls[index], 1)
    }
    el.onpointerup = el.onpointercancel = el.onlostpointercapture = () => {
      if (!dragging) return
      dragging = false
      dispatch(controls[index], 2)
    }
  }
  el.oninput = () => {
    if (controls[index].role === 'date' && !el.value) return
    fill(controls[index], el.value, dragging)
  }
}

function syncTargets() {
  const container = $('targets')
  let focused
  controls.forEach((c, i) => {
    let el = container.children[i]
    if (el?.dataset.role !== c.role || el.dataset.input !== c.inputType || el.hasAttribute('data-gesture') !== !!c.gestures) {
      const next = document.createElement(c.inputType === 'textarea' ? 'textarea' : c.inputType ? 'input' : c.role === 'scroll' ? 'div' : 'button')
      if (el) { el.onblur = null; el.replaceWith(next) } else container.append(next)
      el = next; el.dataset.role = c.role
      if (c.role === 'scroll') {
        el.setAttribute('role', 'region'); el.tabIndex = 0
        el.onkeydown = e => {
          const viewport = controls[i], page = viewport.axis === 'horizontal' ? viewport.width : viewport.height
          const delta = { ArrowDown: 40, ArrowUp: -40, ArrowLeft: -40, ArrowRight: 40,
            Home: -viewport.maxOffset, End: viewport.maxOffset, PageUp: -page, PageDown: page }[e.key]
          if (delta !== undefined) { e.preventDefault(); scrollByPoints(viewport, delta) }
        }
      } else if (c.gestures) {
        el.setAttribute('data-gesture', '')
        listenForGestures(el, i)
      } else if (c.inputType) {
        el.dataset.input = c.inputType
        if (c.inputType !== 'textarea') el.type = c.inputType
        if (c.inputType === 'password') el.autocomplete = 'new-password'
        listenForInput(el, i)
      } else el.onclick = () => dispatch(controls[i])
    }
    if (c.role === 'switch') { el.setAttribute('role','switch'); el.setAttribute('aria-checked', c.checked) }
    if (c.inputType) {
      if (c.role === 'textbox') el.style.fontSize = `${c.fontSize}px`
      if (c.role === 'slider') {
        const [min, max, step] = c.range
        el.min = min; el.max = max; el.step = step > 0 ? step : 'any'
      } else if (c.role === 'date') {
        const [min, max, , current] = c.range
        const iso = seconds => new Date(seconds * 1000).toISOString()
        const bound = seconds => c.inputType === 'time'
          ? Math.floor(seconds/86400) === Math.floor(current/86400) ? iso(seconds).slice(11,16) : ''
          : iso(seconds).slice(0, c.inputType === 'date' ? 10 : 16)
        el.min = bound(min); el.max = bound(max)
      } else if (c.inputType !== 'textarea') el.placeholder = c.label
      if (el.value !== c.value) el.value = c.value
      if (c.focused && !c.disabled) focused = el
      else if (c.focusAction && el === document.activeElement) el.blur()
    }
    el.disabled = c.disabled
    el.setAttribute('aria-label', c.label)
    Object.assign(el.style, { left: `${c.x}px`, top: `${c.y}px`, width: `${c.width}px`, height: `${c.height}px` })
  })
  while (container.children.length > controls.length) {
    container.lastChild.onblur = null
    container.lastChild.remove()
  }
  if (focused && focused !== document.activeElement) focused.focus({ preventScroll: true })
  updateInspector()
}

function fill(c, text, dragging = false) {
  const el = targets.children[controls.indexOf(c)]
  if (c.role === 'slider') {
    if (!String(text).trim() || !Number.isFinite(Number(text))) throw Error(`Expected numeric slider value: ${c.label}`)
    // Use the same native clamping and step rounding for CLI and pointer edits.
    el.focus({ preventScroll: true })
    el.valueAsNumber = Number(text)
    if (!dragging) sendEvent(c, 1)
    sendEvent(c, 0, el.valueAsNumber)
    if (!dragging) sendEvent(c, 2)
    frame()
    return
  }
  if (c.role === 'date') {
    const field = el.cloneNode()
    field.value = text
    if (!field.value || field.validity.stepMismatch) throw Error(`Expected ISO ${c.inputType} value: ${c.label}`)
    el.focus({ preventScroll: true })
    const current = c.range[3], day = Math.floor(current/86400) * 86400
    const hidden = c.inputType === 'time' ? day : c.inputType === 'date' ? current - day : 0
    dispatch(c, 0, field.valueAsNumber/1000 + hidden)
    return
  }
  if (c.role !== 'textbox') throw Error(`Not a text field: ${c.label}`)
  if (document.activeElement !== el) el.focus({ preventScroll: true })
  const commit = c.inputType !== 'textarea' && text.endsWith('\n')
  if (c.inputType !== 'textarea') text = text.replace(/[\r\n]/g, '')
  try {
    for (const letter of text) swift.preview_input(c.action, letter.codePointAt(0))
    swift.preview_input(c.action, -1)
  } catch (e) { fail(e); throw e }
  if (commit) submit(c, el)
  else frame()
}

async function start() {
  if (bundle.app.urls) {
    $('status').textContent = 'Loading'
    $('phase').textContent = 'Loading preview'
    $('progress').max = bundle.app.size + bundle.engine.size
    $('progress').value = 0
  }
  await Promise.all(bundle.assets.map(async ({ name, scale, url }) => {
    const image = new Image()
    image.src = url
    try { await image.decode(); assets.set(name, { image, scale }) }
    catch { console.warn(`Cannot decode image: ${name}`) }
  }))
  ;[engine, swift] = await Promise.all([
    instantiate(bundle.engine, { env: painter }),
    instantiate(bundle.app, { env: bridge, wasi_snapshot_preview1: wasi(() => swift.memory) })
  ])
  engine.__wasm_call_ctors?.()
  swift._initialize()
  swift.preview_install_executor()
  loadSession()
  if (bundle.previews.length && !window.replaySteps) {
    const picker = $('previews')
    if (swift.__main_argc_argv) picker.add(new Option('App', '0'))
    bundle.previews.forEach(({ name, file, line }, i) => picker.add(new Option(`${i+1} · ${name || `${file}:${line}`}`, String(i+1))))
    const choice = location.hash.match(/^#preview=(\d+)$/)?.[1]
    if (choice && [...picker.options].some(o => o.value === choice)) bundle.selected = choice === '0' ? null : Number(choice)-1
    picker.value = String(bundle.selected === null ? 0 : bundle.selected+1)
    picker.hidden = false
    picker.onchange = () => {
      // Reload for a fresh Swift heap and executor, including in offline exports.
      location.replace(`#preview=${picker.value}`)
      location.reload()
    }
  }
  if (bundle.selected === null) swift.__main_argc_argv(0, 0)
  else swift[bundle.previews[bundle.selected].key]()
  $('loading').hidden = true
  $('screen').hidden = false
  changeDevice(device)
  const preview = {
    inspect: () => ({ buildId: bundle.buildId, device, width, height, animating, typeSize, dark, glassBackend,
      frozenAt,
      controls: structuredClone(controls.map(c => c.inputType === 'password' ? { ...c, value: undefined } : c)),
      previews: bundle.previews.map(({ file, line, name }, i) => ({ index: i+1, file, line, name, selected: bundle.selected === i })),
      texts: [...texts], missingSymbols: [...missingSymbols], missingAssets: [...missingAssets] }),
    snapshot: saveSession, restore: restoreSession, freeze, advance, resume,
    'type-size'(value) {
      if (!typeCategories.includes(value)) throw Error(`Expected one of ${typeCategories.join(', ')}`)
      typeSize = value; frame()
    },
    theme(value) {
      if (dark !== (value === 'dark')) { $('theme').click(); if (!window.preview) frame() }
    },
    scroll(key, delta) { scrollByPoints(findControl(key), delta) },
    tap(key) {
      const c = findControl(key)
      if (c.gestures?.some(g => g.role === 'button')) {
        for (const g of c.gestures) if (g.role === 'button') dispatch(g)
        return
      }
      if (!['button', 'switch'].includes(c.role)) throw Error(`Not tappable: ${key}`)
      dispatch(c)
    },
    hold(key) {
      const g = findControl(key).gestures?.find(g => g.role === 'hold')
      if (!g) throw Error(`Not pressable: ${key}`)
      dispatch(g, 1); dispatch(g, 2); dispatch(g, 3)
    },
    fill(key, text) { fill(findControl(key), text) },
    pinch(key, scale) { transformGesture(key, 'pinch', scale) },
    rotate(key, radians) { transformGesture(key, 'rotation', radians) },
    drag(key, dx, dy) {
      const c = findControl(key)
      if (c.role !== 'drag') throw Error(`Not draggable: ${key}`)
      const recognize = gestureSession(c.gestures.filter(g => g.role === 'drag'), c)
      recognize(gestureEvent.command, dx, dy)
    },
    device: changeDevice
  }
  function transformGesture(key, role, value) {
    const gesture = findControl(key).gestures?.find(g => g.role === role)
    if (!gesture) throw Error(`Missing ${role} gesture: ${key}`)
    const recognize = gestureSession([gesture])
    recognize(gestureEvent.command, value)
  }
  for (const [command, ...args] of window.replaySteps ?? []) {
    preview[command](...args)
    await new Promise(resolve => requestAnimationFrame(resolve))
  }
  window.preview = preview
  $('status').textContent = 'Live'
  $('status').className = 'live'
}
