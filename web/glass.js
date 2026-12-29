// A container samples the backdrop once, before painting any of its labels.
// Coordinates in the distance field are SwiftUI points, not device pixels.
const glassFragment = `#version 300 es
precision highp float;
uniform sampler2D backdrop;
uniform vec2 size;
uniform vec4 boxes[32]; // center and half extent
uniform vec4 params[32]; // radius, clear, interaction, opacity
uniform vec4 tints[32];
uniform int count;
uniform float spacing, night;
uniform vec3 pointer;
out vec4 pixel;

float distanceTo(vec2 p, vec2 halfSize, float radius) {
    if (radius < 0.) return (length(p / halfSize) - 1.) * min(halfSize.x, halfSize.y);
    vec2 q = abs(p) - halfSize + radius;
    return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - radius;
}

// Sample a finer mip at several offsets. A single coarse mip snaps narrow
// highlights to its texel grid as the lens moves over the backdrop.
vec3 diffuse(vec2 ray, float clear) {
    vec2 uv = ray * 2. / size;
    vec2 stepUV = mix(11., 5., clear) / size;
    float level = 3. - clear;
    vec3 center = textureLod(backdrop, uv, level).rgb;
    vec3 crossSamples = textureLod(backdrop, uv + vec2(stepUV.x, 0.), level).rgb
                      + textureLod(backdrop, uv - vec2(stepUV.x, 0.), level).rgb
                      + textureLod(backdrop, uv + vec2(0., stepUV.y), level).rgb
                      + textureLod(backdrop, uv - vec2(0., stepUV.y), level).rgb;
    return center * .32 + crossSamples * .17;
}

void main() {
    vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) * .5;
    float d = 1e5;
    vec4 material = vec4(0.), tint = vec4(0.), nearest = boxes[0];
    for (int i = 0; i < count; ++i) {
        vec4 b = boxes[i], props = params[i];
        float r = distanceTo(p - b.xy, b.zw, props.x);
        // Smooth minimum: changing the gap continuously changes the neck.
        vec2 separation = abs(b.xy - nearest.xy) - b.zw - nearest.zw;
        float gap = length(max(separation, 0.));
        float k = max(.001, 2. * mix(min(gap, spacing), spacing, .29));
        float h = clamp(.5 + .5 * (d - r) / k, 0., 1.);
        if (r < d) nearest = b;
        d = mix(d, r, h) - k * h * (1. - h);
        material = mix(material, vec4(min(b.z, b.w), props.yzw), h);
        tint = mix(tint, tints[i], h);
    }
    vec2 normal = vec2(dFdx(d), -dFdy(d));
    normal /= max(.001, length(normal));
    float depth = max(0., -d);
    float clear = material.y;
    float thickness = min(21., material.x * .52);
    float body = smoothstep(15., 21., thickness);
    float coverage = 1. - smoothstep(-.32, .32, d);
    float density = mix(mix(.1, .03, body), mix(.02, .05, body), night);
    float shadow = (1. - coverage) * (1. - clear) * density * (1. + .38 * normal.y) * (1. - smoothstep(-8., 26., d));
    // Skip all backdrop reads in the shadow and between separated lenses.
    if (coverage == 0.) {
        pixel = vec4(0., 0., 0., shadow * material.w);
        return;
    }
    float bevel = exp(-depth * 3. / max(.01, thickness));
    // The rim bends rays inward. Keep the center flat so text behind the
    // lens stays upright. Use the mip pyramid to diffuse refracted light.
    float bend = mix(thickness * 1.92, min(42., material.x * 1.4), clear);
    vec3 base = diffuse(p - normal * bevel * bend, clear);
    float lightness = dot(base, vec3(.2126, .7152, .0722));
    // Thicker glass scatters more light. Separate the neutral veil from
    // chroma so saturated backdrops don't wash out under the light material.
    vec3 chroma = base - lightness;
    vec3 day = mix(.636, .686, body) + mix(.25, .31, body) * lightness + mix(.41, .565, body) * chroma;
    vec3 dusk = mix(.136, .112, body) + mix(.36, .24, body) * lightness + mix(.6, .56, body) * chroma;
    vec3 rgb = mix(mix(day, dusk, night), base + .085 - .13 * night, clear);
    rgb = mix(rgb, tint.rgb * (.85 + .02 * body + .12 * lightness), tint.a * (1. - .34 * clear));
    vec2 delta = pointer.xy - p;
    float glow = material.z * exp(-dot(delta, delta) / 2400.);
    vec2 light = normalize(vec2(-.48,-.88) + glow * delta * .023);
    float specular = pow(abs(dot(normal, light)), 3.);
    float rim = 1. - smoothstep(.12, 1.15, depth);
    rgb += glow * (.12 + .18 * pointer.z) + bevel * (.025 * specular - .01);
    rgb = mix(rgb, vec3(1.), rim * (.14 + .63 * specular) * (1. - night * .46));
    float alpha = coverage + shadow;
    pixel = vec4(clamp(rgb, 0., 1.) * coverage, alpha) * material.w;
}`

function glassProgram() {
  const canvas = new OffscreenCanvas(1, 1)
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false })
  if (!gl) return null
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); glassGPU = null; request(0) })
  canvas.addEventListener('webglcontextrestored', () => { glassGPU = undefined; request(0) })
  const program = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER, `#version 300 es
    void main() {
      gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.);
    }`], [gl.FRAGMENT_SHADER, glassFragment]]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  const uniform = Object.fromEntries(['size','boxes','params','tints','count','spacing','night','pointer']
    .map(name => [name, gl.getUniformLocation(program, name)]))
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  const sample = new OffscreenCanvas(1, 1).getContext('2d')
  const swatch = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })
  function rgba(value) {
    if (!value) return [0,0,0,0]
    swatch.clearRect(0,0,1,1)
    swatch.fillStyle = color(value)
    swatch.fillRect(0,0,1,1)
    return Array.from(swatch.getImageData(0,0,1,1).data, v => v/255)
  }
  return (ctx, shapes, gap, patch) => {
    const [x,y,w,h,px,py] = patch
    if (w > 4096 || h > 4096 || w*h > 8e6 || shapes.length > 32 || gl.isContextLost()) return false
    // Reuse the drawing buffer across differently sized lenses in the same
    // frame. Only upload and composite the current patch of the backdrop.
    if (canvas.width < w) canvas.width = w
    if (canvas.height < h) canvas.height = h
    if (sample.canvas.width !== w || sample.canvas.height !== h) {
      sample.canvas.width = w; sample.canvas.height = h
    } else sample.reset()
    sample.setTransform(new DOMMatrix().scale(2).translate(-x,-y).multiply(ctx.getTransform().inverse()))
    for (const parent of surfaces) sample.drawImage(parent.canvas, 0, 0)
    sample.drawImage(ctx.canvas, 0, 0)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sample.canvas)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.viewport(0,0,w,h)
    gl.uniform2f(uniform.size, w, h)
    gl.uniform1i(uniform.count, shapes.length)
    gl.uniform1f(uniform.spacing, gap)
    gl.uniform1f(uniform.night, Number(dark))
    gl.uniform3f(uniform.pointer, px, py, glassPointer.press)
    gl.uniform4fv(uniform.boxes, shapes.flatMap(s => [...patch.subarray(s.box,s.box+4)]))
    gl.uniform4fv(uniform.params, shapes.flatMap(s => [s.radius,Number(s.node.glass === 2),s.glow,s.alpha]))
    gl.uniform4fv(uniform.tints, shapes.flatMap(s => rgba(s.node.glassTint)))
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    ctx.drawImage(canvas, 0, canvas.height-h, w, h, x, y, w/2, h/2)
    return true
  }
}

let glassGPU, glassBackend, glassInteractive, glassMoving
const glassPointer = { x: -1000, y: -1000, press: 0, down: false, time: 0 }
function watchGlass(screen) {
  function update(event) {
    if (!glassInteractive || !event.isPrimary) return
    if (event.type === 'pointerleave' && event.target !== screen) return
    const box = $('canvas').getBoundingClientRect()
    const outside = event.type === 'pointerleave' || event.type === 'pointercancel' ||
      (event.type === 'pointerup' && event.pointerType === 'touch')
    const p = glassPointer
    p.x = outside ? -1000 : (event.clientX-box.left)*width/box.width
    p.y = outside ? -1000 : (event.clientY-box.top)*height/box.height
    const down = !outside && !!(event.buttons & 1)
    if (down !== p.down) { p.down = down; p.time = nowMS(); p.from = p.press }
    request(0)
  }
  for (const name of ['pointermove','pointerdown','pointerup','pointercancel','pointerleave']) screen.addEventListener(name, update, true)
}

function prepareGlass() {
  glassBackend = null
  glassInteractive = glassMoving = false
  const p = glassPointer
  if (p.from !== undefined) {
    const sample = engineBuffer(1)
    glassMoving = !!engine.glass_press(sample.byteOffset, sample.length, nowMS()-p.time, p.down, p.from)
    p.press = sample[0]
  }
  const box = row => new Float64Array(engine.memory.buffer, layoutPtr + (row.index*stride + 20)*8, 4)
  const groups = new Map()
  for (const n of rows) {
    if (!n.glass) continue
    if (n.interactive && !n.style.disabled && !n.covered) glassInteractive = true
    const group = n.style.glassGroup
    if (!group || n.path) continue
    const chain = []
    for (let a = n.parent; a !== group; a = a.parent) chain.push(a)
    // Clips, masks and rotated surfaces need their own compositor boundary.
    if (chain.some(a => a.clip !== undefined || a.rotate !== undefined || a.masked || a.blurRadius)) continue
    groups.set(group.groupKey, group)
    const root = chain.find(a => a.glassTransition)
    const lens = { node:n, frame:[...box(n)], chain:chain.reverse(), root }
    if (root) root.lens = lens
    group.lenses ??= []
    group.lenses.push(lens)
  }
  // Feed exiting lenses into the live field, while their labels use the usual
  // transition replay. Never retain a view into freed Blood layout memory.
  for (const [key, exit] of exits) {
    const lens = snapshots.get(key)?.root.lens
    if (!lens) continue
    const group = groups.get(lens.node.style.glassGroup.groupKey)
    lens.node.mergedExit = !!group
    if (group) group.lenses.push({ ...lens, exit })
  }
  for (const group of groups.values()) {
    const { lenses } = group
    // One result frame, the original target frames, then the ancestors of
    // one lens. Write back transition offsets before the label is painted.
    const start = (1 + lenses.length) * 5
    const depth = lenses.reduce((max, lens) => Math.max(max, lens.chain.length), 1)
    const data = engineBuffer(start + depth * 15)
    for (const [i, lens] of lenses.entries()) {
      data.set(lens.frame, (i+1)*5)
      data[(i+1)*5+4] = !lens.exit && (!lens.root || lens.root.effect?.[2] === 1)
    }
    for (const [i, lens] of lenses.entries()) {
      const { node:n, chain, root, exit } = lens
      const effect = exit?.effect ?? root?.effect
      let offset = start, target = 0
      for (const a of exit ? [exit] : chain) {
        const match = a.match && matches.get(a.match)
        if (!a.effect && !match && a.alpha === undefined) continue
        data[offset] = a.alpha ?? 1
        data.set(exit ? lens.frame : box(a), offset+1)
        if (a.effect) {
          if (a.effect === effect) target = offset
          data.set(a.effect, offset+5)
        } else data[offset+7] = NaN
        if (match) data.set(match, offset+11)
        else data[offset+11] = NaN
        offset += 15
      }
      engine.glass_lens(data.byteOffset, offset, lenses.length, i, target, group.gap, !!(n.action && n.style.disabled))
      if (target) {
        effect[0] = data[target+5]
        effect[1] = data[target+6]
      }
      n.grouped = true
      const [x,y,w,h,alpha] = data
      group.shapes.push({ node:n, x,y,w,h,alpha })
    }
  }
  glassMoving &&= glassInteractive
}

let glassItems
const glassPainter = {
  canvas_glass_bridge(index, x, y, angle, distance, r, near, far, waist) {
    const bridge = new Path2D()
    bridge.moveTo(0,-r)
    bridge.bezierCurveTo(near,-waist,far,-waist,distance,-r)
    bridge.lineTo(distance,r)
    bridge.bezierCurveTo(far,waist,near,waist,0,r)
    bridge.closePath()
    const paths = glassItems[index].bridges ??= new Path2D()
    paths.addPath(bridge, new DOMMatrix().translate(x,y).rotate(angle))
  }
}

function paintGlass(ctx, n, w, h) {
  if (replaying && n.mergedExit) return
  const group = !replaying && n.grouped && n.style.glassGroup
  if (group?.painted) return
  ctx.save()
  if (group) {
    group.painted = true
    ctx.setTransform(group.transform)
    ctx.globalAlpha = group.opacity
  }
  const pointer = ctx.getTransform().inverse().transformPoint({x:glassPointer.x*2, y:glassPointer.y*2})
  const items = group ? group.shapes : [{node:n,x:0,y:0,w,h,alpha:1}]
  // Intern the host's union keys and colors only for this container. Blood
  // returns the backdrop patch followed by one record per original item.
  const keys = new Map()
  const id = key => {
    if (!keys.has(key)) keys.set(key, keys.size+1)
    return keys.get(key)
  }
  const patch = engineBuffer(6 + 12*items.length)
  for (const [i,s] of items.entries()) {
    const item = s.node, key = item.style.glassUnion
    patch.set([s.x,s.y,s.w,s.h,s.alpha,item.r[6],!!item.ellipse,item.kind,
      !!item.interactive && !item.style.disabled && !item.covered, key ? id(key) : 0, id(item.glassTint), item.glass], 6+12*i)
  }
  engine.glass_shapes(patch.byteOffset, patch.length, pointer.x, pointer.y, glassPointer.press)
  const shapes = items.filter((s,i) => {
    const start = 6+12*i
    if (!patch[start+4]) return false
    ;[s.x,s.y,s.w,s.h,s.alpha,s.radius,s.glow] = patch.subarray(start,start+7)
    s.box = start+8
    return true
  })
  if (glassGPU === undefined) {
    try { glassGPU = glassProgram() } catch (error) { console.warn('Glass shader unavailable', error); glassGPU = null }
  }
  if (shapes.length) {
    if (!n.path && glassGPU?.(ctx, shapes, group?.gap ?? 0, patch)) glassBackend ??= 'webgl2'
    else {
      glassBackend = 'canvas2d'
      const shared = group && shapes.length <= 32 && shapes.every(s =>
        s.alpha === 1 && s.node.glass === n.glass && s.node.glassTint === n.glassTint)
      if (shared) {
        // Finish consuming the patch before shapePath borrows scratch for
        // capsule points. Add each lens followed by its bridges in paint order.
        glassItems = items
        engine.glass_bridges(patch.byteOffset, patch.length, group.gap)
        glassItems = null
        const combined = new Path2D()
        for (const s of shapes) {
          combined.addPath(shapePath(s.node,s.x,s.y,s.w,s.h,s.radius))
          if (s.bridges) combined.addPath(s.bridges)
        }
        drawMaterial(ctx,n,combined,width,height)
      }
      for (const s of shapes) {
        ctx.save(); ctx.translate(s.x,s.y); ctx.globalAlpha *= s.alpha
        const path = shapePath(s.node,0,0,s.w,s.h,s.radius)
        if (!shared) drawMaterial(ctx,s.node,path,s.w,s.h)
        if (s.glow) { ctx.fillStyle = `rgba(255,255,255,${.12+.18*glassPointer.press})`; ctx.fill(path) }
        ctx.restore()
      }
    }
  }
  ctx.restore()
}
