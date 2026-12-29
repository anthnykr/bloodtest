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
const stride = 24
const rows = [], parents = [], controls = [], texts = []
const matches = new Map(), snapshots = new Map(), exits = new Map(), recording = []
let layoutPtr, replaying = false
let swift, engine, selected, current, timer, raf, failed = false, animating = false
let device = bundle.device, landscape = false, dark = false, width, height
let typeSize = 'large'
const family = ['-apple-system,BlinkMacSystemFont,FreeSans,system-ui', 'ui-rounded,system-ui', 'ui-monospace,monospace', 'Georgia,serif']
let surface = ctx, deferredStack = null

// Each semantic style has its own curve. Keep point-sized fonts fixed, even
// if their size happens to match the default of a semantic style.
const typeCategories = ['xSmall', 'small', 'medium', 'large', 'xLarge', 'xxLarge', 'xxxLarge',
  'accessibility1', 'accessibility2', 'accessibility3', 'accessibility4', 'accessibility5']
const typePoints = {
  34: [31,32,33,34,36,38,40,44,48,52,56,60],
  28: [25,26,27,28,30,32,34,38,43,48,53,58],
  22: [19,20,21,22,24,26,28,34,39,44,50,56],
  20: [17,18,19,20,22,24,26,31,37,43,49,55],
  17: [14,15,16,17,19,21,23,28,33,40,47,53],
  16: [13,14,15,16,18,20,22,26,32,38,44,51],
  15: [12,13,14,15,17,19,21,25,30,36,42,49],
  13: [12,12,12,13,15,17,19,23,27,33,38,44],
  12: [11,11,11,12,14,16,18,22,26,32,37,43],
  11: [11,11,11,11,13,15,17,20,24,29,34,40],
}

// Advances for printable ASCII (space through ~), in thousandths of an em.
// Measured with NSFont and UIFont at text and display sizes. Only
// use these for simple runs without the Apple system font. Keep complex text
// intact so the browser can shape ligatures, combining marks and bidi runs.
const appleFonts = /Mac|iPhone|iPad|iPod/.test(navigator.platform)
const bodyWidths = [
  256,286,452,604,604,900,686,271,356,356,446,604,271,446,271,279,
  604,438,578,602,618,593,611,544,613,611,271,271,604,604,604,487,
  893,648,632,690,701,570,547,721,717,242,513,633,542,849,717,746,
  610,746,628,612,608,712,648,942,653,630,636,356,279,356,604,558,
  475,526,589,534,589,546,336,584,563,222,221,518,228,845,558,565,
  585,584,355,498,338,558,517,749,499,518,514,356,233,356,604,
]
const displayWidths = [
  226,277,423,608,608,842,678,264,337,337,419,608,237,438,237,283,
  610,446,574,599,613,591,619,550,608,619,237,237,608,608,608,493,
  884,643,617,691,690,562,538,715,709,234,505,615,534,841,709,740,
  592,740,612,603,594,705,641,934,645,622,627,337,283,337,608,541,
  496,514,569,516,569,527,318,564,551,215,214,500,216,821,541,546,
  565,564,328,480,317,541,498,730,482,500,487,337,225,337,608,
]
const semiboldWidths = [
  241,314,510,631,631,970,707,304,386,386,454,631,304,454,304,298,
  639,469,603,628,646,621,641,566,648,641,304,304,631,631,631,515,
  898,686,655,707,714,587,563,730,743,274,553,665,559,869,733,756,
  634,756,654,636,625,726,678,969,685,663,645,386,298,386,631,586,
  475,550,612,552,612,565,366,607,591,247,247,555,254,884,586,584,
  608,608,390,525,369,586,542,795,535,552,531,386,259,386,631,
]
const titleWidths = [
  214,323,497,642,647,947,710,295,392,392,454,647,280,450,280,306,
  658,483,610,637,654,631,655,576,658,655,280,280,647,647,647,533,
  894,699,653,714,711,584,560,731,743,278,567,668,556,871,728,757,
  632,757,654,640,618,721,687,974,694,674,640,392,306,392,647,588,
  488,555,611,553,610,565,369,606,595,251,251,556,255,884,588,583,
  607,607,386,527,371,588,542,805,541,555,522,392,257,392,647,
]
const boldWidths = [
  209,327,467,650,658,901,713,281,393,393,460,658,252,452,252,314,
  667,491,614,641,659,636,663,583,660,663,252,252,658,658,658,545,
  899,703,651,723,711,584,559,738,741,276,569,664,554,872,726,764,
  629,763,651,642,613,719,689,977,697,676,642,393,314,393,658,587,
  511,558,608,556,607,566,367,604,595,252,251,549,253,875,587,584,
  604,604,375,526,366,587,539,801,539,550,516,393,253,393,658,
]

// Keep the same pair adjustments in the line breaker and the painter.
function glyphAdvance(n, c, next) {
  const index = c.charCodeAt(0) - 32
  if (!n.widths[index]) return surface.measureText(c).width
  const t = n.optical
  let units = n.widths[index] * (1-t) + n.display[index] * t
  if (next) {
    if ('vwxy'.includes(c) && '.,'.includes(next)) units -= 72
    else if ('avhmon'.includes(c) && 'vy'.includes(next)) units -= 20 - 13*t
    else if ('cdegoq'.includes(next)) {
      if ('vwxy'.includes(c)) units -= 20
      if (c === 'r' || c === 'R') units -= 15 + 6*t
      if (c === 't') units -= 7 + 5*t
    } else if (c === 'e' && 'xvy'.includes(next)) units -= 16
    else if (c === 'r' && 'tmnp'.includes(next)) units += 10
    else if (c === 's' && next === 't') units -= 5
    else if (c === 'l' && next === 'y') units += 10
  }
  return units * n.style.size / 1000
}

function textWidth(n, text) {
  const ctx = surface
  if (!n.widths) return ctx.measureText(text).width
  let width = 0
  for (let i = 0; i < text.length; i++) width += glyphAdvance(n, text[i], text[i+1])
  return width
}

// Text and system controls snap to the 3× phone grid before downsampling.
const snap = value => Math.round(value * 3 + 1e-7) / 3

function drawLine(n, text, x, center) {
  const ctx = surface
  const { size, weight } = n.style
  // Keep the line origin aligned with its enclosing clip. Independently
  // rounding a centered line box shifts it when the height is an odd pixel.
  const ascent = size * 1950 / 2048
  const baseline = n.kind === 7 ? snap(n.y + center + size * .373) - n.y : center - n.lineHeight/2 + snap(ascent)
  if (!n.widths) return ctx.fillText(text, x, baseline)
  // Fit the local face to each advance rather than stretching a whole line:
  // proportional numerals and punctuation otherwise displace later letters.
  ctx.textAlign = 'center'
  x = snap(n.x + x) - n.x
  for (let i = 0; i < text.length; i++) {
    const c = text[i], width = glyphAdvance(n, c)
    if (c !== ' ') {
      ctx.save()
      const glyph = (weight >= 600 ? latinBold : latinRegular).get(c)
      if (glyph) {
        const em = size / 1000
        const nominal = (weight >= 600 ? boldWidths : bodyWidths)[c.charCodeAt(0)-32]
        const tracking = width - nominal * em
        const origin = Math.floor((n.x+x)*3 + 1e-7)/3 - n.x
        ctx.translate(origin + tracking/2, baseline)
        ctx.scale(em, -em)
        ctx.fill(glyph, 'evenodd')
      } else {
        ctx.translate(x + width / 2, baseline)
        ctx.scale(width / ctx.measureText(c).width, 0.97)
        ctx.fillText(c, 0, 0)
      }
      ctx.restore()
    }
    x += glyphAdvance(n, c, text[i+1])
  }
  ctx.textAlign = 'left'
}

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

// Rows are preorder, with text metrics measured by the browser. Layout and
// display-list traversal are entirely in engine/layout.blood.
const bridge = {
  ...serviceBridge,
  ...sessionBridge,
  preview_request: request,
  preview_begin(kind) {
    const r = new Float64Array(stride)
    r[0] = kind
    r[2] = r[3] = r[11] = r[12] = -1
    if (kind === 9) r[18] = r[19] = 1
    if (kind === 4) {
      const stack = current?.kind || parents.findLast(n => n?.kind)?.kind
      r[18] = Number(stack !== 1); r[19] = Number(stack !== 2)
    }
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
      case 7: (n.colors ??= []).push(value); break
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
      case 12: case 48: case 49: n.gradient = [field, a, b, c, d]; break
      case 50: (n.stops ??= []).push(Math.min(1, Math.max(0, a))); break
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
      case 23: n.clip = 0; n.indicators = !!a; break
      case 24: style.lines = a; break
      case 25: style.align = a; break
      case 26: r[6] = a; r[17] = 6; r[18] = 1; break
      case 27:
        // Covered controls no longer own their handler IDs. Keep the view
        // behind the modal, but never send it input or expose it to agents.
        for (const row of rows) row.covered = true
        current.modalStart = rows.length
        r.set(current.safeInsets, 7)
        break
      case 28: n.mode = a; break
      case 29: (n.removing ?? n).effect = [a,b,c,d]; break
      case 30: (n.removing ?? n).effect.push(a,b); break
      case 31: n.geometry = [a,b,c,d]; break
      case 32: matches.set(n.match, [a,b,c,d]); break
      case 33: n.simultaneous = true; break
      case 34: n.fills = []; break
      case 40: style.typeSize = a; break
      case 41: n.z = a; break
      case 42: n.mask = style.mask = n.parent.masked = true; style.hit = false; break
      case 43: n.clip = 0; n.clipRule = a ? 'evenodd' : 'nonzero'; break
      case 44: n.blurRadius = a; n.opaque = !!b; break
      case 45: n.material = a; break
      case 46: n.glass = a; n.interactive = !!b; break
      case 47: n.ellipse = true; break
      case 51: n.shapes = []; n.gap = a; style.glassGroup = n; break
      case 52: n.glassTransition = true; break
      case 70: n.range = [a,b,c,d]; break
      case 71: style.focused = !!a; break
      case 72: style.focusAction = a; break
      case 73: style.submitAction = a; break
      default: throw Error(`Unsupported numeric field ${field}`)
    }
  },
  preview_end() {
    const n = current, { style, r, kind } = n
    r[1] = rows.length * stride
    if (n.parent?.modalStart === n.index) n.presentation = true
    if (n.z !== undefined && n.parent) {
      // Modifiers are transparent to zIndex. Only a layout container creates
      // a new stacking context; its position in its own parent stays intact.
      if ([0,14,15,16].includes(n.parent.kind)) n.parent.z ??= n.z
      else if (n.z && [1,2,3,17].includes(n.parent.kind)) n.parent.sortLayers = true
    }
    if (!style.fixed && [5,7,8,12].includes(kind)) {
      const category = style.typeSize ?? typeCategories.indexOf(typeSize)
      style.size = typePoints[style.size]?.[category] ?? style.size
    }
    if ([5, 7, 8].includes(kind)) {
      n.font = `${style.weight} ${style.size}px ${family[style.design]}`
      ctx.font = n.font
      n.lines = n.text.split('\n')
      if (!appleFonts && !style.design && /^[\x20-\x7e\n]*$/.test(n.text)) {
        const bold = style.weight >= 600
        n.widths = style.weight === 600 ? semiboldWidths : bold ? titleWidths : bodyWidths
        n.display = bold ? boldWidths : displayWidths
        n.optical = Math.max(0, Math.min(1, bold ? (style.size-22)/6 : (style.size-17)/5))
      }
      // UIFont system metrics on iOS: 1950 units above and 494 below the
      // baseline. SwiftUI rounds the combined height up to a display pixel.
      n.lineHeight = Math.ceil(style.size * (1950 + 494) / 2048 * 3) / 3
      r[16] = Math.ceil(Math.max(...n.lines.map(s => textWidth(n, s))) * 3) / 3
      r[17] = n.lineHeight * Math.min(n.lines.length, style.lines || Infinity)
      if (kind === 7) { r[16] += 71; r[17] = Math.max(28, r[17]); r[18] = 1 }
      if (kind === 8) { r[16] = 80; r[17] = Math.max(42, n.lineHeight + 12); r[18] = 1 }
    }
    if (kind === 12) {
      const asset = assets.get(n.asset)
      r[16] = asset ? asset.image.naturalWidth / asset.scale : style.size
      r[17] = asset ? asset.image.naturalHeight / asset.scale : style.size
      // Image's specialized .scaledToFit/Fill methods preserve its Image
      // type. Give resizable images the same layout wrapper as other views.
      if (n.mode && r[11] >= 0) {
        const wrapper = { kind: 16, style, index: n.index, parent: n.parent, r: new Float64Array(stride) }
        wrapper.r.set([16, r[1] + stride, -1, -1, n.mode - 1, 0, r[16]/r[17]])
        wrapper.r[11] = wrapper.r[12] = -1
        rows[n.index] = n.parent = wrapper
        n.index = rows.length; r[1] += stride
        rows.push(n)
      }
    }
    if (kind === 16 && !(r[6] > 0)) {
      // Infer the intrinsic ratio through simple paint and frame modifiers.
      let child = rows[n.index+1]
      while (child?.kind === 0 && (child.r[2] < 0 || child.r[3] < 0)) child = rows[child.index+1]
      const ideal = child?.r
      r[6] = ideal?.[2] > 0 && ideal[3] > 0 ? ideal[2]/ideal[3] :
        ideal?.[16] > 0 && ideal[17] > 0 ? ideal[16]/ideal[17] : 1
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
    // A continuous capsule eases into its straight edges past the circular
    // tangent. Draw in radii, with the longer axis horizontal.
    const r = side / 2, length = Math.max(w,h) / r
    const end = Math.min(length/2, 1.5)
    const path = new Path2D()
    path.moveTo(end, 0)
    for (const sign of [1, -1]) {
      const cap = sign === 1 ? length : 0, y = 1-sign
      path.lineTo(cap-sign*end, y)
      path.bezierCurveTo(cap-sign*.74, y, cap-sign*.56, y+sign*.03, cap-sign*.293, y+sign*.293)
      path.bezierCurveTo(cap+sign*.098, y+sign*.684, cap+sign*.098, y+sign*1.316, cap-sign*.293, y+sign*1.707)
      path.bezierCurveTo(cap-sign*.56, y+sign*1.97, cap-sign*.74, y+sign*2, cap-sign*end, y+sign*2)
    }
    path.closePath()
    const result = new Path2D()
    result.addPath(path, new DOMMatrix(w > h ? [r,0,0,r,x,y] : [0,r,r,0,x,y]))
    return result
  }
  return rect(x,y,w,h,radius === -2 ? side/2 : radius)
}

// Blood has already placed each child in source order. Delay just the stacks
// that need sorting, keeping hits, snapshots and draw commands in paint order.
function paintStack(n) {
  const children = []
  for (let i = n.index + 1; i*stride < n.r[1]; i = rows[i].r[1]/stride) children.push(rows[i])
  if (n.sortLayers) children.sort((a,b) => Number(!!a.presentation) - Number(!!b.presentation) || (a.z ?? 0) - (b.z ?? 0))
  n.sortLayers = false
  painter.canvas_push(n.index, ...n.box)
  if (n.draws) for (const args of n.draws) painter.canvas_draw(...args)
  for (const child of children) paintStack(child)
  painter.canvas_pop()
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

// Original line drawings in a 24-point square, not Apple glyphs. A vertical
// bar separates strokes to knock out when filling the surrounding silhouette.
const symbols = new Map(Object.entries({
  plus: 'M4 12H20 M12 4V20', minus: 'M4 12H20', xmark: 'M5 5L19 19 M19 5L5 19',
  checkmark: 'M3 13L9 19L21 5', 'chevron.right': 'M8 3L17 12L8 21',
  'chevron.left': 'M16 3L7 12L16 21', 'chevron.down': 'M3 8L12 17L21 8',
  'chevron.up': 'M3 16L12 7L21 16', 'arrow.right': 'M3 12H21L13 4M21 12L13 20',
  'arrow.left': 'M21 12H3L11 4M3 12L11 20', magnifyingglass: 'M17 10A7 7 0 1 1 3 10A7 7 0 1 1 17 10M15 15L22 22',
  bookmark: 'M5 3H19V22L12 17L5 22Z', star: 'M12 2L15 9L22 10L17 15L18 22L12 18L6 22L7 15L2 10L9 9Z',
  heart: 'M12 21C10 19 2 14 2 9C2 2 9 2 12 6C15 2 22 2 22 9C22 14 14 19 12 21Z',
  person: 'M16 7A4 4 0 1 1 8 7A4 4 0 1 1 16 7ZM3 21C3 11 21 11 21 21Z',
  circle: 'M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12Z', square: 'M3 3H21V21H3Z',
  house: 'M2 11L12 2L22 11H20V21H15V14H9V21H4V11Z',
  map: 'M2 5L9 2L15 5L22 2V19L15 22L9 19L2 22Z|M9 2V19M15 5V22',
  book: 'M2 4Q7 2 12 5Q17 2 22 4V20Q17 18 12 21Q7 18 2 20Z|M12 5V21',
  'books.vertical': 'M2 3H6V21H2ZM8 3H12V21H8ZM14 4L18 3L22 20L18 21Z',
  pencil: 'M3 21L4 16L17 3L21 7L8 20ZM14 6L18 10',
  trash: 'M3 6H21M9 3H15M6 6L7 21H17L18 6ZM10 10V17M14 10V17',
  play: 'M6 3L21 12L6 21Z', pause: 'M5 3H9V21H5ZM15 3H19V21H15Z',
  clock: 'M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12Z|M12 6V12L16 15',
  'questionmark.square': 'M2 2H22V22H2Z|M9 9C9 4 16 5 15 9C15 11 12 11 12 14M12 18V17.8',

  // Navigation, editing and status
  'arrow.up': 'M12 22V2L4 10M12 2L20 10', 'arrow.down': 'M12 2V22L4 14M12 22L20 14',
  'arrow.up.right': 'M4 20L20 4H7M20 4V17', 'arrow.up.left': 'M20 20L4 4H17M4 4V17',
  'arrow.down.right': 'M4 4L20 20V7M20 20H7', 'arrow.down.left': 'M20 4L4 20V7M4 20H17',
  'arrow.left.arrow.right': 'M21 7H3L8 2M3 17H21L16 22', 'arrow.up.arrow.down': 'M7 21V3L2 8M17 3V21L22 16',
  'arrow.clockwise': 'M21 10A9 9 0 1 0 20 17M21 3V10H14',
  'arrow.counterclockwise': 'M3 10A9 9 0 1 1 4 17M3 3V10H10',
  'arrow.triangle.2.circlepath': 'M2 13Q3 1 15 4L18 6M18 2V7H13M22 11Q21 23 9 20L6 18M6 22V17H11',
  'arrow.uturn.left': 'M21 20V14Q21 8 15 8H3L9 2M3 8L9 14',
  'arrow.uturn.right': 'M3 20V14Q3 8 9 8H21L15 2M21 8L15 14',
  'arrow.up.left.and.arrow.down.right': 'M3 10V3H10M3 3L10 10M14 14L21 21V14M21 21H14',
  'chevron.backward': 'M16 3L7 12L16 21', 'chevron.forward': 'M8 3L17 12L8 21',
  'chevron.up.chevron.down': 'M6 9L12 3L18 9M6 15L12 21L18 15',
  'chevron.left.2': 'M12 4L4 12L12 20M20 4L12 12L20 20',
  'chevron.right.2': 'M4 4L12 12L4 20M12 4L20 12L12 20',
  'square.and.arrow.up': 'M7 9H3V22H21V9H17M12 15V2L7 7M12 2L17 7',
  'square.and.arrow.down': 'M6 11H3V22H21V11H18M12 2V16L7 11M12 16L17 11',
  'square.and.pencil': 'M11 4H3V21H20V13M9 15L10 11L19 2L22 5L13 14Z',
  'rectangle.portrait.and.arrow.right': 'M13 6V2H3V22H13V18M9 12H22L17 7M22 12L17 17',
  'line.3.horizontal': 'M2 5H22M2 12H22M2 19H22', 'line.3.horizontal.decrease': 'M2 5H22M5 12H19M9 19H15',
  'list.bullet': 'M3 5H3.3M8 5H22M3 12H3.3M8 12H22M3 19H3.3M8 19H22',
  'list.number': 'M2 4L4 3V8M2 14Q6 11 5 15L2 20H6M10 6H22M10 17H22',
  checklist: 'M2 5L4 7L8 3M11 5H22M2 13L4 15L8 11M11 13H22M4 20H4.2M11 20H22',
  'slider.horizontal.3': 'M2 5H22M8 2V8M2 12H22M17 9V15M2 19H22M10 16V22',
  'square.grid.2x2': 'M3 3H10V10H3ZM14 3H21V10H14ZM3 14H10V21H3ZM14 14H21V21H14Z',
  'rectangle.grid.1x2': 'M2 3H22V10H2ZM2 14H22V21H2Z',
  'sidebar.left': 'M2 4H22V20H2Z|M9 4V20M5 8H6M5 12H6',
  rectangle: 'M2 5H22V19H2Z', diamond: 'M12 2L22 12L12 22L2 12Z', triangle: 'M12 2L23 21H1Z',
  seal: 'M12 2L15 4L19 5L20 9L22 12L20 15L19 19L15 20L12 22L9 20L5 19L4 15L2 12L4 9L5 5L9 4Z',
  'checkmark.seal': 'M12 2L16 4L20 5L21 9L23 12L21 15L20 19L16 20L12 22L8 20L4 19L3 15L1 12L3 9L4 5L8 4Z|M7 12L10 15L17 8',
  'exclamationmark.triangle': 'M12 2L23 21H1Z|M12 9V13M12 17V17.1',
  exclamationmark: 'M12 3V14M12 20V20.2', questionmark: 'M6 8C6 0 18 0 18 7C18 11 12 11 12 15M12 20V20.2',
  info: 'M12 4V4.3M9 10H12V20M9 20H15', ellipsis: 'M4 12H4.5M12 12H12.5M20 12H20.5',
  'ellipsis.vertical': 'M12 4V4.5M12 12V12.5M12 20V20.5',
  'plus.magnifyingglass': 'M17 10A7 7 0 1 1 3 10A7 7 0 1 1 17 10ZM15 15L22 22M7 10H13M10 7V13',
  'minus.magnifyingglass': 'M17 10A7 7 0 1 1 3 10A7 7 0 1 1 17 10ZM15 15L22 22M7 10H13',
  gearshape: 'M10 2H14L15 5L18 4L21 7L19 10L22 11V14L19 15L20 18L17 21L14 19L13 22H10L9 19L6 20L3 17L5 14L2 13V10L5 9L4 6L7 3L9 5Z|M16 12A4 4 0 1 0 8 12A4 4 0 1 0 16 12Z',
  gear: 'M12 2V6M12 18V22M2 12H6M18 12H22M5 5L8 8M16 16L19 19M5 19L8 16M16 8L19 5M18 12A6 6 0 1 0 6 12A6 6 0 1 0 18 12Z|M12 11V13',
  wrench: 'M21 6Q22 15 14 13L6 21Q2 22 3 18L11 10Q9 2 18 3L14 7L17 10Z',
  'wand.and.stars': 'M2 20L15 7L18 10L5 23ZM12 10L15 13M6 2V8M3 5H9M20 14V20M17 17H23M18 2H20',

  // Messages, people and privacy
  envelope: 'M2 5H22V19H2Z|M2 6L12 14L22 6',
  'envelope.open': 'M2 9L12 2L22 9V21H2Z|M2 9L12 15L22 9',
  message: 'M2 11Q2 3 12 3Q22 3 22 11Q22 19 12 19H9L4 22L5 17Q2 15 2 11Z',
  'bubble.left': 'M2 4H22V18H10L5 22V18H2Z', 'bubble.right': 'M2 4H22V18H19V22L14 18H2Z',
  'bubble.left.and.bubble.right': 'M2 3H17V14H9L5 17V14H2ZM20 8H22V19H19V22L15 19H11',
  'text.bubble': 'M2 3H22V18H10L5 22V18H2Z|M6 8H18M6 13H14',
  paperplane: 'M2 10L22 2L15 22L10 14Z|M10 14L21 3',
  phone: 'M3 4L8 2L11 8L8 11Q10 15 14 16L17 13L22 16L20 21Q6 21 3 4Z',
  bell: 'M4 18Q6 16 6 11V9A6 6 0 0 1 18 9V11Q18 16 20 18ZM10 21Q12 23 14 21M12 2V3',
  'bell.slash': 'M3 2L21 22M6 7V13L4 18H15M18 13V8Q18 2 10 3M10 21H14',
  at: 'M17 8V14Q17 19 21 15C25 1 7 -2 3 8C-1 19 11 25 18 20M16 12A4 4 0 1 0 8 12A4 4 0 1 0 16 12',
  'person.2': 'M12 8A4 4 0 1 0 4 8A4 4 0 1 0 12 8ZM1 21C1 12 15 12 15 21ZM16 5Q22 8 16 12M17 15Q22 15 23 21H19',
  'person.3': 'M15 7A3 3 0 1 0 9 7A3 3 0 1 0 15 7ZM6 20C6 10 18 10 18 20ZM5 6Q1 8 5 11M4 14Q2 15 1 19H3M19 6Q23 8 19 11M20 14Q22 15 23 19H21',
  'person.badge.plus': 'M12 7A4 4 0 1 0 4 7A4 4 0 1 0 12 7ZM1 21C1 11 15 11 15 21ZM19 5V13M15 9H23',
  'person.crop.circle': 'M22 12A10 10 0 1 0 2 12A10 10 0 1 0 22 12Z|M15 9A3 3 0 1 0 9 9A3 3 0 1 0 15 9ZM5 19Q12 10 19 19',
  'face.smiling': 'M22 12A10 10 0 1 0 2 12A10 10 0 1 0 22 12Z|M8 9V10M16 9V10M7 14Q12 20 17 14',
  'hand.thumbsup': 'M3 11H7L12 3Q16 2 14 10H20Q22 10 21 14L19 21H3Z|M7 11V21',
  'hand.raised': 'M7 13V5Q9 2 11 5V3Q13 0 15 3V5Q17 2 19 5V8Q22 5 22 10V14Q22 22 14 22Q9 22 6 17L2 11Q3 8 7 13ZM11 5V11M15 5V11M19 8V12',
  lock: 'M4 10H20V21H4ZM7 10V7A5 5 0 0 1 17 7V10|M12 14V17',
  'lock.open': 'M3 10H18V21H3ZM8 10V7A6 5 0 0 1 20 7|M10 14V17',
  key: 'M14 12A6 6 0 1 0 12 10L2 20V22H7V19H10V16Z|M17 6H17.2',
  shield: 'M3 6L12 2L21 6V11Q21 17 12 22Q3 17 3 11Z',
  'checkmark.shield': 'M3 6L12 2L21 6V11Q21 17 12 22Q3 17 3 11Z|M7 11L11 15L17 8',
  eye: 'M1 12Q12 -4 23 12Q12 28 1 12Z|M15 12A3 3 0 1 0 9 12A3 3 0 1 0 15 12Z',
  'eye.slash': 'M3 2L21 22M5 7L1 12Q8 22 16 19M9 5Q17 3 23 12L20 16M9 10Q7 15 13 15',

  // Weather and the outdoors
  'sun.max': 'M17 12A5 5 0 1 0 7 12A5 5 0 1 0 17 12ZM12 1V4M12 20V23M1 12H4M20 12H23M4 4L6 6M18 18L20 20M4 20L6 18M18 6L20 4',
  'sun.min': 'M18 12A6 6 0 1 0 6 12A6 6 0 1 0 18 12ZM12 2V2.5M12 22V21.5M2 12H2.5M22 12H21.5',
  sunrise: 'M2 17H22M5 21H19M6 17A6 6 0 0 1 18 17M12 8V2L9 5M12 2L15 5M3 10L5 12M21 10L19 12',
  sunset: 'M2 17H22M5 21H19M6 17A6 6 0 0 1 18 17M12 2V8L9 5M12 8L15 5M3 10L5 12M21 10L19 12',
  moon: 'M10 2A10 10 0 1 0 22 15Q9 17 10 2Z',
  'moon.stars': 'M9 3A10 10 0 1 0 21 16Q7 18 9 3ZM17 2V9M13.5 5.5H20.5M21 10V12M20 11H22',
  cloud: 'M6 19C0 19 0 10 6 10C7 2 18 3 18 11C24 11 24 19 18 19Z',
  'cloud.sun': 'M5 21A4 4 0 0 1 5 13A6 6 0 0 1 16 14A4 4 0 1 1 17 21ZM13 7A4 4 0 0 1 20 11M16 1V2M22 3L21 4M10 3L11 4',
  'cloud.rain': 'M6 15A4 4 0 1 1 6 7A6 6 0 0 1 18 8A4 4 0 1 1 18 15ZM7 18L5 22M13 18L11 22M19 18L17 22',
  'cloud.bolt': 'M6 15A4 4 0 1 1 6 7A6 6 0 0 1 18 8A4 4 0 1 1 18 15ZM13 11L9 18H14L11 23',
  bolt: 'M14 1L4 14H11L9 23L20 9H13Z', flame: 'M12 22Q0 20 5 8L8 12Q12 9 10 2Q17 4 17 11L20 8Q24 21 12 22Z|M10 18L13 13L15 18',
  sparkles: 'M10 4Q10 13 2 14Q10 14 10 22Q11 14 18 14Q10 13 10 4ZM18 2V9M15 5H21M19 18V22M17 20H21',
  sparkle: 'M12 1Q13 11 23 12Q13 13 12 23Q11 13 1 12Q11 11 12 1Z',
  wind: 'M2 7H14C19 7 18 1 14 3M2 12H20Q24 12 21 8M2 17H14C19 17 17 23 14 21',
  snowflake: 'M12 2V22M3 7L21 17M3 17L21 7M9 3L12 6L15 3M9 21L12 18L15 21M3 10L7 9L6 5M21 14L17 15L18 19M6 19L7 15L3 14M18 5L17 9L21 10',
  drop: 'M12 2Q5 11 5 15A7 7 0 1 0 19 15Q19 11 12 2Z',
  humidity: 'M8 3Q2 12 2 15A6 6 0 1 0 14 15Q14 12 8 3ZM16 6H16.2M21 13H21.2M16 13L21 6',
  thermometer: 'M9 14V5A3 3 0 0 1 15 5V14A5 5 0 1 1 9 14ZM18 5H21M18 10H20|M12 11V18',
  leaf: 'M4 18Q0 8 10 6L21 2Q24 24 4 18Z|M2 22L15 10',
  tree: 'M12 2L4 11H7L2 18H22L17 11H20ZM12 18V22',
  'mountain.2': 'M1 20L10 4L15 12L18 8L23 20Z|M6 11L9 12L11 10L14 12M15 12L19 20',
  'water.waves': 'M2 6Q5 3 9 6T16 6T22 6M2 12Q5 9 9 12T16 12T22 12M2 18Q5 15 9 18T16 18T22 18',
  globe: 'M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12Z|M2 12H22M12 2Q4 12 12 22Q20 12 12 2',
  'pawprint': 'M4 18Q5 14 12 10Q19 14 20 18Q20 23 12 20Q4 23 4 18ZM3 9V11M9 4V7M15 4V7M21 9V11',

  // Media and hardware
  camera: 'M2 7H7L9 4H15L17 7H22V20H2Z|M16 13A4 4 0 1 1 8 13A4 4 0 1 1 16 13ZM19 10H19.1',
  photo: 'M2 3H22V21H2Z|M2 16L8 10L13 15L16 12L22 18M16 8H16.2',
  'photo.on.rectangle': 'M6 3H22V17H6Z M2 8V21H17|M6 14L12 9L16 13L19 11L22 14M17 7H17.2',
  video: 'M2 5H15V19H2ZM15 10L22 6V18L15 14Z',
  film: 'M2 4H22V20H2Z|M6 4V20M18 4V20M2 9H6M2 15H6M18 9H22M18 15H22M6 12H18',
  stop: 'M4 4H20V20H4Z', record: 'M19 12A7 7 0 1 1 5 12A7 7 0 1 1 19 12Z',
  playpause: 'M3 4L13 12L3 20ZM16 5V19M21 5V19',
  forward: 'M2 5L12 12L2 19ZM12 5L22 12L12 19Z', backward: 'M22 5L12 12L22 19ZM12 5L2 12L12 19Z',
  'forward.end': 'M4 4L17 12L4 20ZM20 4V20', 'backward.end': 'M20 4L7 12L20 20ZM4 4V20',
  repeat: 'M2 13V7H21L17 3M22 11V17H3L7 21', shuffle: 'M2 6H6L17 18H22L19 15M22 18L19 21M2 18H6L9 15M15 9L17 6H22L19 3M22 6L19 9',
  'music.note': 'M10 18V5L20 2V7L10 10M10 18A4 3 0 1 1 2 18A4 3 0 1 1 10 18Z',
  'music.note.list': 'M2 4H12M2 9H12M2 14H7M16 18V5L22 3M16 18A4 3 0 1 1 8 18A4 3 0 1 1 16 18Z',
  headphones: 'M3 15V11A9 9 0 1 1 21 11V15M3 13H7V21H3ZM17 13H21V21H17Z',
  mic: 'M9 5A3 3 0 0 1 15 5V11A3 3 0 0 1 9 11ZM5 10Q5 18 12 18Q19 18 19 10M12 18V22M8 22H16',
  waveform: 'M2 10V14M6 6V18M10 2V22M14 8V16M18 5V19M22 10V14',
  speaker: 'M3 9H7L14 3V21L7 15H3Z', 'speaker.wave.1': 'M2 9H6L13 3V21L6 15H2ZM17 9Q20 12 17 15',
  'speaker.wave.2': 'M2 9H6L12 3V21L6 15H2ZM15 9Q18 12 15 15M19 6Q24 12 19 18',
  'speaker.wave.3': 'M1 9H4L9 4V20L4 15H1ZM12 10Q14 12 12 14M16 8Q19 12 16 16M20 5Q25 12 20 19',
  'speaker.slash': 'M2 9H6L12 3V21L6 15H2ZM16 8L22 16M22 8L16 16',
  wifi: 'M2 7Q12 -1 22 7M5 11Q12 5 19 11M8 15Q12 11 16 15M12 19V19.3',
  'wifi.slash': 'M2 2L22 22M2 8L5 6M9 4Q15 2 22 8M5 12L8 10M14 9L19 12M8 16L12 14M12 20H12.2',
  power: 'M12 2V12M6 5A9 9 0 1 0 18 5', iphone: 'M6 2H18V22H6Z|M10 5H14M11 19H13',
  ipad: 'M4 2H20V22H4Z|M10 19H14', laptopcomputer: 'M4 4H20V17H4ZM1 19H23L20 21H4Z',
  desktopcomputer: 'M2 3H22V17H2ZM12 17V21M7 21H17', tv: 'M2 4H22V18H2ZM7 21H17',
  gamecontroller: 'M5 6H19Q22 6 23 18Q22 22 17 16H7Q2 22 1 18Q2 6 5 6Z|M5 11H10M7.5 8.5V13.5M16 12H16.2M19 10H19.2',
  'battery.0': 'M2 6H19V18H2ZM22 10V14', 'battery.50': 'M2 6H19V18H2ZM22 10V14M5 9V15M8 9V15',
  'battery.100': 'M2 6H19V18H2ZM22 10V14M5 9H16V15H5ZM5 12H16',
  'antenna.radiowaves.left.and.right': 'M12 10V22M8 6Q4 10 8 14M16 6Q20 10 16 14M5 3Q-2 10 5 17M19 3Q26 10 19 17',
  'qrcode': 'M2 2H10V10H2ZM14 2H22V10H14ZM2 14H10V22H2ZM6 6H6.2M18 6H18.2M6 18H6.2M14 14V18H18V22M18 14H22V18M14 22H14.2',
  'viewfinder': 'M3 9V3H9M15 3H21V9M3 15V21H9M15 21H21V15M12 10V14M10 12H14',

  // Documents, time and organization
  calendar: 'M3 5H21V21H3ZM8 2V7M16 2V7|M3 10H21M7 14H8M12 14H13M16 14H17M7 17H8M12 17H13',
  timer: 'M21 13A9 9 0 1 1 3 13A9 9 0 1 1 21 13ZM10 2H14M18 6L21 3|M12 13L16 8',
  stopwatch: 'M20 14A8 8 0 1 1 4 14A8 8 0 1 1 20 14ZM12 6V2M9 2H15M18 8L21 5|M12 14V10',
  alarm: 'M20 13A8 8 0 1 1 4 13A8 8 0 1 1 20 13ZM2 6L6 2M18 2L22 6M7 19L5 22M17 19L19 22|M12 8V13L15 15',
  hourglass: 'M5 2H19C19 9 14 10 14 12C14 14 19 15 19 22H5C5 15 10 14 10 12C10 10 5 9 5 2Z|M8 7H16M8 19L12 16L16 19',
  'clock.arrow.circlepath': 'M3 4V10H9M3 10A9 9 0 1 1 4 17M12 7V12L16 15',
  doc: 'M5 2H14L20 8V22H5Z|M14 2V8H20', 'doc.text': 'M5 2H14L20 8V22H5Z|M14 2V8H20M9 12H16M9 17H15',
  'doc.on.doc': 'M8 2H21V17H8ZM4 7V22H16', 'doc.plaintext': 'M4 2H20V22H4Z|M8 7H16M8 12H16M8 17H13',
  folder: 'M2 4H9L12 7H22V20H2Z|M2 10H22', 'folder.badge.plus': 'M2 4H9L12 7H22V12M2 4V20H12M18 14V22M14 18H22',
  tray: 'M2 13L6 5H18L22 13V20H2Z|M2 13H8L10 16H14L16 13H22',
  'tray.and.arrow.down': 'M2 13H8L10 16H14L16 13H22V21H2ZM12 2V11L8 7M12 11L16 7',
  archivebox: 'M2 3H22V8H2ZM4 8H20V21H4Z|M9 12H15',
  shippingbox: 'M2 7L12 2L22 7V18L12 23L2 18Z|M2 7L12 12L22 7M12 12V23M7 5L17 10',
  clipboard: 'M8 5H4V22H20V5H16M8 2H16V7H8Z', 'list.clipboard': 'M8 5H4V22H20V5H16M8 2H16V7H8ZM8 12H16M8 17H16',
  note: 'M3 2H21V15L15 21H3Z|M15 21V15H21M3 7H21', 'note.text': 'M3 2H21V15L15 21H3Z|M15 21V15H21M7 7H17M7 12H13',
  'text.alignleft': 'M2 4H22M2 9H15M2 14H22M2 19H12', 'text.justify': 'M2 4H22M2 9H22M2 14H22M2 19H22',
  textformat: 'M2 20L8 4L14 20M4 15H12M16 13Q22 10 22 16V20M22 16Q13 15 17 20H22',
  'character.book.closed': 'M4 3H20V21H4Z|M4 17H20M9 13L12 6L15 13M10 11H14',
  'book.closed': 'M4 3H20V21H4Z|M4 17H20M8 3V17', 'text.book.closed': 'M4 3H20V21H4Z|M4 17H20M8 8H16M8 12H13',
  newspaper: 'M5 3H22V18Q22 21 19 21H4Q2 21 2 18V8H5Z|M8 7H18M8 11H12V16H8ZM16 11H19M16 16H19',
  graduationcap: 'M1 8L12 3L23 8L12 13ZM6 11V17Q12 22 18 17V11M22 8V16',
  briefcase: 'M2 7H22V21H2ZM8 7V3H16V7|M2 12Q12 16 22 12M12 13V16',
  paperclip: 'M7 13L15 5C20 0 25 6 20 11L11 20C5 26 -2 18 4 12L14 2M7 13Q4 18 9 16L17 8',
  link: 'M10 7L13 4C19 -2 26 6 20 12L17 15M14 17L11 20C5 26 -2 18 4 12L7 9M8 16L16 8',
  pin: 'M8 3H16L15 10L19 15H5L9 10ZM12 15V22', flag: 'M4 22V3Q8 1 12 4T21 4V15Q17 17 12 14T4 14',
  tag: 'M2 3H12L22 13L13 22L2 11Z|M7 7H7.2', 'bookmark.slash': 'M5 8V21L12 16L19 21V18M19 13V3H9M2 2L22 22',
  paintbrush: 'M10 14L19 2L22 5L12 16ZM10 14Q6 12 5 17L2 21Q13 23 12 16Z',
  paintpalette: 'M11 22A10 10 0 1 1 22 12Q22 17 16 16Q12 15 14 19Q15 22 11 22Z|M6 12H6.1M9 7H9.1M14 6H14.1M18 10H18.1',
  scissors: 'M8 7A3 3 0 1 1 2 7A3 3 0 1 1 8 7ZM8 17A3 3 0 1 1 2 17A3 3 0 1 1 8 17ZM8 8L22 20M8 16L22 4',

  // Shopping, travel, health and activity
  cart: 'M1 3H4L8 16H19L22 7H6M9 20V21M18 20V21', bag: 'M4 8H20L21 22H3ZM8 10V6A4 4 0 0 1 16 6V10',
  gift: 'M2 8H22V13H2ZM4 13H20V22H4ZM12 8C11 0 3 1 6 6L9 8M12 8C13 0 21 1 18 6L15 8|M12 8V22',
  creditcard: 'M2 5H22V19H2Z|M2 10H22M6 15H10', wallet: 'M3 6L18 2V6M3 6H21V21H3Z|M21 11H14V16H21',
  dollarsign: 'M18 7C16 2 6 3 6 8C6 13 18 11 18 16C18 21 7 22 5 17M12 2V22',
  banknote: 'M2 5H22V19H2Z|M15 12A3 3 0 1 0 9 12A3 3 0 1 0 15 12ZM5 12H5.2M19 12H19.2',
  percent: 'M4 21L20 3M9 6A3 3 0 1 1 3 6A3 3 0 1 1 9 6ZM21 18A3 3 0 1 1 15 18A3 3 0 1 1 21 18Z',
  'chart.bar': 'M2 12H6V21H2ZM10 3H14V21H10ZM18 8H22V21H18Z',
  'chart.line.uptrend.xyaxis': 'M3 3V21H22M7 15L12 9L15 12L22 4M17 4H22V9',
  'chart.pie': 'M10 3A9 9 0 1 0 21 14H10ZM14 2V10H22Q21 3 14 2Z',
  'building.2': 'M2 21V7H10V21ZM12 21V3H22V21Z|M6 11V12M6 16V17M17 7V8M17 12V13M17 17V18',
  'building.columns': 'M2 8L12 2L22 8ZM5 11V18M12 11V18M19 11V18M2 21H22',
  location: 'M2 11L22 2L13 22L10 14Z', 'location.north': 'M12 2L21 22L12 17L3 22Z',
  mappin: 'M17 7A5 5 0 1 1 7 7A5 5 0 1 1 17 7ZM12 12V22',
  'mappin.and.ellipse': 'M16 6A4 4 0 1 1 8 6A4 4 0 1 1 16 6ZM12 10V18M7 15C-2 16 1 22 12 22C23 22 26 16 17 15',
  airplane: 'M10 9V4Q12 0 14 4V9L22 14V16L14 14V19L17 22L12 21L7 22L10 19V14L2 16V14Z',
  car: 'M3 11L6 5H18L21 11V18H3ZM5 18V21M19 18V21|M3 11H21M6 14H8M16 14H18',
  bus: 'M4 3H20V19H4ZM6 19V22M18 19V22|M4 12H20M8 16H8.2M16 16H16.2M10 6H14',
  tram: 'M5 5H19V18H5ZM9 18L5 22M15 18L19 22M9 2H15|M5 12H19M8 15H8.2M16 15H16.2',
  bicycle: 'M9 16A4 4 0 1 1 1 16A4 4 0 1 1 9 16ZM23 16A4 4 0 1 1 15 16A4 4 0 1 1 23 16ZM5 16L9 8H16L12 16H5M7 5H10M19 16L15 4H19',
  suitcase: 'M3 6H21V20H3ZM9 6V3H15V6M6 20V22M18 20V22|M8 6V20M16 6V20',
  'fork.knife': 'M3 2V8Q6 14 9 8V2M6 2V22M20 22V2Q14 6 15 14H20',
  'cup.and.saucer': 'M3 6H17V13Q17 18 10 18Q3 18 3 13ZM17 7Q25 10 17 13M2 21H20',
  mug: 'M3 4H17V20H3ZM17 7Q26 11 17 15', 'bed.double': 'M2 4V21M22 21V12H2M2 17H22M5 8H8V12H5ZM11 7H21V12H11Z',
  'figure.walk': 'M15 3V4M5 12L9 8L13 7L16 12L20 13M13 7L11 14L7 22M11 14L16 17L17 22',
  'figure.run': 'M17 3V4M5 9L10 6L15 8L18 12L22 9M15 8L10 14L7 18L2 16M10 14L16 16L13 22',
  dumbbell: 'M2 10V14M5 6V18M8 8V16M8 12H16M16 8V16M19 6V18M22 10V14',
  'heart.text.square': 'M3 3H21V21H3Z|M3 12H8L11 7L14 17L17 12H21',
  'waveform.path.ecg': 'M1 12H6L9 3L14 21L17 12H23', cross: 'M9 2H15V9H22V15H15V22H9V15H2V9H9Z',
  pills: 'M4 15L13 4C17 -1 24 5 20 10L11 21C7 25 0 20 4 15Z|M9 9L16 15',
  target: 'M22 12A10 10 0 1 0 2 12A10 10 0 1 0 22 12ZM18 12A6 6 0 1 0 6 12A6 6 0 1 0 18 12ZM12 12H12.2',
  trophy: 'M6 3H18Q18 15 12 15Q6 15 6 3ZM6 6H2Q2 13 9 13M18 6H22Q22 13 15 13M12 15V21M7 21H17',
  crown: 'M2 5L8 11L12 3L16 11L22 5L19 20H5Z|M5 16H19',
}).map(([name, data]) => [name, data.split('|').map(path => new Path2D(path))]))
const assets = new Map(), missingAssets = new Set(), missingSymbols = new Set()
let symbolMask
function drawSymbol(name, w, h) {
  const ctx = surface
  const key = name.replace(/\.fill$/, '')
  let art = symbols.get(key)
  if (!art) {
    const badge = key.match(/^(.+)\.(circle|square)$/)
    const inner = badge && symbols.get(badge[1])
    if (inner) {
      const inset = new Path2D()
      for (const part of inner) inset.addPath(part, new DOMMatrix().translate(5,5).scale(14/24))
      art = [symbols.get(badge[2])[0], inset]
      symbols.set(key, art)
    }
  }
  if (!art) missingSymbols.add(name)
  const [path, detail] = art ?? symbols.get('questionmark.square')
  const fill = art && name.endsWith('.fill')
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
  canvas_wrap(index, width) {
    const n = rows[index], lines = []
    ctx.font = n.font
    const fits = text => textWidth(n, text) <= width
    for (const paragraph of n.lines) {
      let line = ''
      for (const word of paragraph.split(/(\s+)/)) {
        if (line && !fits(line + word)) {
          lines.push(line.trimEnd()); line = ''
          if (!word.trim()) continue
        }
        if (fits(word)) line += word
        else for (const char of word) {
          if (line && !fits(line + char)) { lines.push(line); line = '' }
          line += char
        }
      }
      if (line || !paragraph) lines.push(line)
    }
    n.lines = lines
    return n.lineHeight * Math.min(lines.length, n.style.lines || Infinity)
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
    if (deferredStack || n.sortLayers) {
      deferredStack ??= n
      n.box = [x,y,w,h]
      return
    }
    const ctx = surface
    if (!replaying && n.transition) {
      const snapshot = { root: n, commands: [], transform: ctx.getTransform(), alpha: ctx.globalAlpha }
      snapshots.set(n.transition, snapshot)
      recording.push(snapshot)
    }
    for (const s of recording) s.commands.push(() => painter.canvas_push(n,x,y,w,h))
    ctx.save()
    if (n.presentation) {
      ctx.fillStyle = 'rgba(0,0,0,0.32)'
      ctx.fillRect(0, 0, width, height)
    }
    if (n.effect) {
      const [dx,dy,scale,alpha,ax,ay] = n.effect
      ctx.translate(x + (ax+dx)*w, y + (ay+dy)*h)
      ctx.scale(scale,scale); ctx.translate(-x-ax*w,-y-ay*h)
      ctx.globalAlpha *= alpha
    }
    if (!replaying && n.match && matches.has(n.match)) {
      const [,props,ax,ay] = n.geometry, [tx,ty,tw,th] = matches.get(n.match)
      ctx.translate(...(props & 1 ? [tx+ax*tw, ty+ay*th] : [x+ax*w, y+ay*h]))
      if (props & 2) ctx.scale(w ? tw/w : 1, h ? th/h : 1)
      ctx.translate(-x-ax*w,-y-ay*h)
    }
    if (n.rotate !== undefined) {
      ctx.translate(x + w/2, y + h/2); ctx.rotate(n.rotate); ctx.scale(n.scale, n.scale); ctx.translate(-x - w/2, -y - h/2)
    }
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
      const transform = ctx.getTransform()
      const points = [[x,y],[x+w,y],[x,y+h],[x+w,y+h]].map(([x,y]) => transform.transformPoint({x,y}))
      const xs = points.map(p => p.x/2), ys = points.map(p => p.y/2)
      const left = Math.max(n.bounds[0], Math.min(...xs)), top = Math.max(n.bounds[1], Math.min(...ys))
      const right = Math.min(n.bounds[2], Math.max(...xs)), bottom = Math.min(n.bounds[3], Math.max(...ys))
      if (n.clip !== undefined) n.bounds = [left,top,right,bottom]
      if (!n.covered && left < right && top < bottom && ctx.globalAlpha > 0 && surfaces.every(layer => layer.globalAlpha > 0)) {
        if (n.lines && n.inputType !== 'password') texts.push(n.text)
        if (n.label) {
          // Preserve layout dimensions when clipping and transforms haven't
          // resized the control. Subtracting fractional corners loses precision.
          const width = right - left, height = bottom - top
          n.control = { id: n.style.id ?? `view-${n.action}`, label: n.label, role: n.role, disabled: !!n.style.disabled,
            checked: n.checked, x: left, y: top,
            width: Math.abs(width - w) < 1e-9 ? w : width, height: Math.abs(height - h) < 1e-9 ? h : height,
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
    if (deferredStack) {
      (n.draws ??= []).push([kind,x,y,w,h,radius])
      return
    }
    for (const snapshot of recording) snapshot.commands.push(() => painter.canvas_draw(kind,x,y,w,h,radius))
    ctx.save()
    ctx.translate(n.x, n.y)
    ctx.fillStyle = color(s.fg)
    switch (kind) {
      case 1: {
        ctx.font = n.font; ctx.textBaseline = 'alphabetic'
        const lines = n.lines.slice(0, s.lines || Infinity)
        if (n.lines.length > lines.length) {
          const last = Array.from(lines.pop())
          while (last.length && textWidth(n, last.join('') + '…') > w) last.pop()
          lines.push(last.join('') + '…')
        }
        ctx.textAlign = 'left'
        lines.forEach((line, i) => drawLine(n, line, x + (w - textWidth(n, line)) * (s.align || 0) / 2, y + (i + 0.5)*h/lines.length))
        break
      }
      case 2:
        if (n.glass) paintGlass(ctx,n,w,h)
        else if (s.button === 2 || s.button === 3) {
          ctx.fillStyle = color(s.tint); if (s.button === 2) ctx.globalAlpha *= 0.14
          ctx.fill(rect(snap(n.x+x)-n.x,snap(n.y+y)-n.y,w,h,radius))
        }
        break
      case 3: case 4: case 5:
        // Keep the native range input for keyboard, pointer and accessibility
        // handling. Painting here also preserves the slider behind a modal.
        if (n.inputType === 'range') {
          const [min, max, , value] = n.range
          const fraction = max > min ? Math.max(0, Math.min(1, (value-min)/(max-min))) : 0
          const knob = Math.min(w, 36), middle = knob/2 + (w-knob)*fraction
          ctx.fillStyle = dark ? '#414146' : '#e5e5ea'
          ctx.fill(rect(0, h/2 - 3, w, 6, 3))
          ctx.fillStyle = color(s.tint)
          ctx.fill(rect(0, h/2 - 3, middle, 6, 3))
          ctx.fillStyle = 'white'; ctx.shadowColor = '#0003'; ctx.shadowBlur = 16; ctx.shadowOffsetY = 3
          ctx.fill(rect(middle - knob/2, h/2 - 12, knob, 24, 12))
          break
        }
        ctx.fillStyle = kind === 4 ? 'white' : kind === 5 ? (dark ? '#333' : '#efeff4') : n.checked ? '#34c759' : dark ? '#ebebf533' : '#3c3c434d'
        if (n.kind === 7) y = snap(n.y + y) - n.y
        ctx.fill(rect(x,y,w,h,radius)); break
      case 6: {
        if (n.fills) {
          for (const [ink, path] of n.fills) { ctx.fillStyle = color(ink); ctx.fill(path) }
          break
        }
        if (n.gradient) {
          const [kind,a,b,c,d] = n.gradient
          // SwiftUI evaluates angular gradients in the unit rectangle. Clip
          // in points first so normalizing the axes doesn't distort the shape.
          if (kind === 49) {
            if (!w || !h) break
            ctx.clip(shapePath(n,x,y,w,h,radius))
            ctx.scale(w,h)
          }
          const gradient = kind === 48 ? ctx.createRadialGradient(a*w,b*h,Math.max(0,c),a*w,b*h,Math.max(0,d))
            : kind === 49 ? ctx.createConicGradient(c,a,b) : ctx.createLinearGradient(a*w,b*h,c*w,d*h)
          // Canvas interpolates in sRGB. Subdivide each interval along the
          // perceptual ramp, keeping repeated stops as hard edges.
          n.colors?.forEach((v,i,colors) => {
            const at = n.stops[i]
            const prev = colors[i-1], start = n.stops[i-1]
            if (at > start && prev !== 'transparent' && v !== 'transparent') {
              for (let k = 1; k < 12; k++) gradient.addColorStop(start + (at-start)*k/12,
                `color-mix(in oklab, ${color(prev)}, ${color(v)} ${100*k/12}%)`)
            }
            // Carry the adjacent hue through a clear stop.
            if (v !== 'transparent') gradient.addColorStop(at, color(v))
            else for (const neighbor of [colors[i-1], colors[i+1]]) {
              if (neighbor) gradient.addColorStop(at, `rgb(from ${color(neighbor)} r g b / 0)`)
            }
          })
          ctx.fillStyle = gradient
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
        const horizontal = n.kind === 11, span = horizontal ? w : h
        if (n.control) Object.assign(n.control, { axis: horizontal ? 'horizontal' : 'vertical', offset: x, maxOffset: y })
        if (!n.covered && x !== n.r[6]) swift.preview_event(n.action, 0, x, 0)
        if (n.indicators && y > 0) {
          const length = Math.max(20, span * span / (span + y)), start = (span - length) * x / y
          n.thumb = horizontal ? rect(n.x + start,n.y + h - 5,length,3,2) : rect(n.x + w - 5,n.y + start,3,length,2)
        }
        break
      }
      case 8: {
        const asset = assets.get(n.asset)
        if (n.asset !== undefined && !asset) missingAssets.add(n.asset)
        if (n.mode) {
          const ratio = asset ? asset.image.naturalWidth / asset.image.naturalHeight : 1
          const size = (n.mode === 1 ? Math.min : Math.max)(w / ratio, h)
          ctx.translate((w - size * ratio)/2, (h - size)/2)
          w = size * ratio; h = size
        }
        if (asset) ctx.drawImage(asset.image, 0, 0, w, h)
        else drawSymbol(n.symbol ?? 'questionmark.square', w, h)
        break
      }
      case 9: ctx.fillStyle = color(s.tint); ctx.fill(rect(x,y,w,h,radius)); break
    }
    ctx.restore()
  },
  canvas_pop() {
    if (deferredStack) {
      if (selected !== deferredStack) selected = selected.parent
      else { deferredStack = null; paintStack(selected) }
      return
    }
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

function scrollByPoints(c, delta) {
  cancelAnimationFrame(momentum)
  if (c.role !== 'scroll') throw Error(`Not scrollable: ${c.label}`)
  if (!Number.isFinite(delta)) throw Error('Expected numeric distance in points')
  const offset = Math.min(c.maxOffset, Math.max(0, c.offset + delta))
  if (offset !== c.offset) dispatch(c, 0, offset)
  return offset > 0 && offset < c.maxOffset
}

// Targets are siblings over the canvas. A wheel or swipe over a button still
// belongs to the innermost scroll viewport under the pointer.
const targets = $('targets')
watchGlass($('screen'))
function scrollAt(e) {
  const box = $('canvas').getBoundingClientRect(), scale = box.width / width
  const x = (e.clientX - box.left) / scale, y = (e.clientY - box.top) / scale
  return controls.findLast(c => c.role === 'scroll' && !c.disabled && c.maxOffset > 0 &&
    x >= c.x && x < c.x+c.width && y >= c.y && y < c.y+c.height)
}
targets.addEventListener('wheel', e => {
  if (e.target.matches('textarea') && e.target.scrollHeight > e.target.clientHeight) return
  const c = scrollAt(e)
  if (!c || e.ctrlKey) return
  e.preventDefault()
  const delta = c.axis === 'horizontal' ? e.deltaX || e.deltaY : e.deltaY
  const unit = [width / $('canvas').getBoundingClientRect().width, 16, c.axis === 'horizontal' ? c.width : c.height]
  scrollByPoints(c, delta * unit[e.deltaMode])
}, { passive: false })
let swipe, momentum
function currentScroll(c) {
  return controls.find(item => item.action === c.action && item.id === c.id && item.role === 'scroll' && !item.disabled)
}
targets.onpointerdown = e => {
  cancelAnimationFrame(momentum)
  if (!e.isPrimary || e.button !== 0 || e.target.matches('input,textarea,[data-role=drag]')) return
  const c = scrollAt(e)
  if (c) swipe = { c, pointer: e.pointerId, start: c.axis === 'horizontal' ? e.clientX : e.clientY,
    delta: 0, time: e.timeStamp, velocity: 0 }
}
targets.onpointermove = e => {
  if (e.pointerId !== swipe?.pointer) return
  const { c, start } = swipe
  const delta = (start - (c.axis === 'horizontal' ? e.clientX : e.clientY)) * width / $('canvas').getBoundingClientRect().width
  if (!swipe.moved) {
    if (Math.abs(delta) < 5) return
    targets.setPointerCapture(e.pointerId)
    swipe.moved = true
  }
  const speed = (delta - swipe.delta) / Math.max(8, e.timeStamp - swipe.time)
  swipe.velocity = 0.35 * swipe.velocity + 0.65 * speed
  swipe.time = e.timeStamp; swipe.delta = delta
  const viewport = currentScroll(c)
  if (viewport) scrollByPoints(viewport, c.offset - viewport.offset + delta)
}
window.addEventListener('pointercancel', e => { if (e.pointerId === swipe?.pointer) swipe = null })
window.addEventListener('pointerup', e => {
  if (e.pointerId !== swipe?.pointer) return
  const { c, velocity, time } = swipe
  swipe = null
  if (e.timeStamp - time > 90 || Math.abs(velocity) < 0.05) return
  // Integrate exponential deceleration in points/ms, independent of refresh rate.
  let speed = Math.max(-4, Math.min(4, velocity)), previous = performance.now()
  function coast() {
    const now = performance.now()
    const viewport = currentScroll(c)
    if (!viewport || failed) return
    const decay = Math.exp(-Math.max(0, now - previous) / 260)
    previous = now
    const moved = scrollByPoints(viewport, speed * 260 * (1 - decay))
    speed *= decay
    if (moved && Math.abs(speed) > 0.01) momentum = requestAnimationFrame(coast)
  }
  momentum = requestAnimationFrame(coast)
})

function listenForGestures(el, index) {
  let lastTap = 0, taps = 0
  el.oncontextmenu = e => e.preventDefault()
  el.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return
    const box = el.getBoundingClientRect(), scale = $('canvas').getBoundingClientRect().width / width
    const c = controls[index]
    const origin = [(e.clientX-box.left)/scale, (e.clientY-box.top)/scale]
    const gestures = c.gestures.map(g => ({ ...g }))
    const transforms = gestures.filter(g => g.role === 'pinch' || g.role === 'rotation')
    let distance = 0, held = false
    // Redrawing may replace the element under the pointer. Capture on the
    // persistent container and route the remaining events by Swift handle.
    const owner = c.role === 'button' && !transforms.length ? el : targets
    const lifetime = new AbortController()
    owner.setPointerCapture(e.pointerId)
    for (const type of ['pointermove','pointerup','pointercancel','lostpointercapture']) {
      owner.addEventListener(type, update, { signal: lifetime.signal })
    }
    let first = e, second, anchor, span, angle, lastTime, rotation = 0
    if (transforms.length) owner.addEventListener('pointerdown', event => {
      if (event.isPrimary || second || event.target !== el || event.pointerType !== e.pointerType) return
      second = event
      swipe = null; taps = 0
      owner.setPointerCapture(event.pointerId)
      for (const g of gestures) if (g.timer) { clearTimeout(g.timer); dispatch(g, 3) }
      const dx = second.clientX - first.clientX, dy = second.clientY - first.clientY
      span = Math.max(1, Math.hypot(dx, dy)); angle = Math.atan2(dy, dx)
      anchor = [(first.clientX + dx/2 - box.left)/box.width, (first.clientY + dy/2 - box.top)/box.height]
      lastTime = event.timeStamp
    }, { signal: lifetime.signal })
    for (const g of gestures) if (g.role === 'hold') {
      dispatch(g, 1)
      g.timer = setTimeout(() => {
        if (!controls.some(item => !item.disabled && item.gestures?.some(v => v.action === g.action))) return
        held = true
        dispatch(g, 2)
      }, g.duration * 1000)
    }
    function update(event) {
      if (event.pointerId === e.pointerId) first = event
      else if (event.pointerId === second?.pointerId) second = event
      else return
      const up = event.type === 'pointerup', cancelled = !up && event.type !== 'pointermove'
      if (up || cancelled) lifetime.abort()
      if (second) {
        if (cancelled) return
        const dx = second.clientX - first.clientX, dy = second.clientY - first.clientY
        const next = Math.atan2(dy, dx)
        // Unwrap the ±π crossing so rotation can continue over multiple turns.
        rotation += Math.atan2(Math.sin(next-angle), Math.cos(next-angle))
        angle = next
        for (const g of transforms) {
          const pinch = g.role === 'pinch', base = pinch ? 1 : 0
          const value = pinch ? Math.hypot(dx, dy)/span : rotation
          if (g.value === undefined && Math.abs(value - base) < g.threshold) continue
          if (!up) g.velocity = (value - (g.value ?? base)) * 1000 / Math.max(1, event.timeStamp - lastTime)
          g.value = value
          dispatch(g, up ? 2 : 1, value, g.velocity, ...anchor)
        }
        lastTime = event.timeStamp
        return
      }
      const dx = (event.clientX-e.clientX)/scale, dy = (event.clientY-e.clientY)/scale
      distance = Math.max(distance, Math.hypot(dx,dy))
      if (up) {
        taps = event.timeStamp - lastTap < 350 ? taps+1 : 1
        lastTap = event.timeStamp
      }
      for (const g of gestures) {
        if (g.role === 'hold' && g.timer && (up || cancelled || distance > g.threshold)) {
          clearTimeout(g.timer); g.timer = null; dispatch(g, 3)
        }
        if (cancelled) continue
        if (g.role === 'drag' && distance >= g.threshold) dispatch(g, up ? 2 : 1, dx, dy, ...origin)
        if (g.role === 'button' && up && !held && distance <= g.threshold && taps % g.count === 0) dispatch(g)
      }
      if (held || distance > 10 || cancelled) taps = 0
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
      for (const g of c.gestures) if (g.role === 'drag' && Math.hypot(dx,dy) >= g.threshold) {
        dispatch(g, 1, dx, dy, c.width/2, c.height/2)
        dispatch(g, 2, dx, dy, c.width/2, c.height/2)
      }
    },
    device: changeDevice
  }
  function transformGesture(key, role, value) {
    const gesture = findControl(key).gestures?.find(g => g.role === role)
    if (!gesture) throw Error(`Missing ${role} gesture: ${key}`)
    dispatch(gesture, 1, value); dispatch(gesture, 2, value)
  }
  for (const [command, ...args] of window.replaySteps ?? []) {
    preview[command](...args)
    await new Promise(resolve => requestAnimationFrame(resolve))
  }
  window.preview = preview
  $('status').textContent = 'Live'
  $('status').className = 'live'
}
