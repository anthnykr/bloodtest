const appleFonts = /Mac|iPhone|iPad|iPod/.test(navigator.platform)
const latinFaces = [new Map(), new Map()]
let textNode

// Share UTF-16 offsets with Blood so Canvas can shape substrings directly.
// Keep the returned line ranges on the node for deferred and replayed paint.
function textBuffer(n, lineBytes = 0) {
  const data = engineBuffer(Math.ceil((lineBytes + n.text.length * 2) / 8))
  const chars = new Uint16Array(data.buffer, data.byteOffset + lineBytes, n.text.length)
  for (let i = 0; i < chars.length; i++) chars[i] = n.text.charCodeAt(i)
  textNode = n
  return chars
}

function layoutText(n, width = -1) {
  ctx.font = n.font
  const chars = textBuffer(n), s = n.style
  const height = engine.text_layout(chars.byteOffset, chars.length, s.size, s.weight, n.simple, s.lines || Infinity, width)
  textNode = null
  return height
}

function drawText(n, x, y, w, h) {
  const s = n.style, bold = Number(s.weight >= 600)
  if (n.simple && !latinFaces[bold].size) engine.text_face(bold)
  surface.font = n.font
  surface.textBaseline = 'alphabetic'
  surface.textAlign = n.simple ? 'center' : 'left'
  const chars = textBuffer(n, n.lines.byteLength)
  const lines = new Uint32Array(chars.buffer, chars.byteOffset - n.lines.byteLength, n.lines.length)
  lines.set(n.lines)
  engine.text_draw(chars.byteOffset, chars.length, lines.byteOffset, lines.length,
    s.size, s.weight, n.simple, s.lines || Infinity, s.align || 0, n.kind, n.x, n.y, x, y, w, h)
  textNode = null
}

const textRange = (start, end, ellipsis) => textNode.text.slice(start, end) + (ellipsis ? '…' : '')
const textPainter = {
  canvas_text_measure(start, end, ellipsis) {
    return surface.measureText(textRange(start, end, ellipsis)).width
  },
  canvas_text_lines(ptr, count, width, lineHeight) {
    if (!textNode.lines) textNode.r[16] = width
    textNode.lines = new Uint32Array(engine.memory.buffer, ptr, count).slice()
    textNode.lineHeight = lineHeight
  },
  canvas_text_fill(start, end, ellipsis, x, baseline) {
    surface.fillText(textRange(start, end, ellipsis), x, baseline)
  },
  canvas_text_path(code, bold, ptr, len, dx, dy, sx, sy) {
    const path = decoder.decode(new Uint8Array(engine.memory.buffer, ptr, len))
    const shape = new Path2D()
    shape.addPath(new Path2D(path), new DOMMatrix([sx,0,0,sy,dx,dy]))
    latinFaces[bold].set(code, shape)
  },
  canvas_text_glyph(code, bold, origin, baseline, em, center, width) {
    const ctx = surface, glyph = latinFaces[bold].get(code)
    ctx.save()
    if (glyph) {
      ctx.translate(origin, baseline)
      ctx.scale(em, -em)
      ctx.fill(glyph, 'evenodd')
    } else {
      const c = String.fromCharCode(code)
      ctx.translate(center, baseline)
      ctx.scale(width / ctx.measureText(c).width, 0.97)
      ctx.fillText(c, 0, 0)
    }
    ctx.restore()
  }
}
