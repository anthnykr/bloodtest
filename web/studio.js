function resize() {
  if (!width) return
  const scale = Math.min(1, ($('stage').clientWidth-50)/width, ($('stage').clientHeight-64)/height)
  $('screen').style.transform = `translate(-50%, -50%) scale(${scale})`
  $('zoom').textContent = `${Math.round(scale*100)}%`
}
function changeDevice(value) {
  if (value === 'rotate') landscape = !landscape
  else device = value
  ;[width, height] = device === 'phone' ? [390,844] : [820,1180]
  if (landscape) [width,height] = [height,width]
  for (const id of ['tablet','phone']) $(id).setAttribute('aria-pressed', device === id)
  $('dimensions').textContent = `${width} × ${height} pt`
  Object.assign($('screen').style, {width:`${width}px`,height:`${height}px`,borderRadius: device === 'phone' ? '44px' : '25px'})
  $('canvas').width = width * 2; $('canvas').height = height * 2
  resize(); frame()
}
function showSource() {
  const regex = /(\/\/.*|"(?:\\.|[^"\\])*"|@\w+|\b(?:import|struct|var|let|private|func|some|if|else|true|false|return|in|static|case|switch)\b|\b[A-Z]\w*|\b\d+(?:\.\d+)?\b)/g
  for (const {code,name} of bundle.sources) {
    if (bundle.sources.length > 1) {
      const title = document.createElement('div'); title.textContent = `  // ${name}`; $('code').append(title)
    }
    code.split('\n').forEach((line,i) => {
      const row = document.createElement('div'); row.dataset.line = i+1
      line.split(regex).forEach((part, j) => {
        if (!(j%2)) return row.append(part)
        const el = document.createElement(part.startsWith('//') ? 'span' : part.startsWith('"') ? 'em' : /^[A-Z]/.test(part) ? 'i' : /^\d/.test(part) ? 'strong' : 'b')
        el.textContent = part; row.append(el)
      })
      $('code').append(row)
    })
  }
}
let previousControls, previousText
function updateInspector() {
  const panel = $('inspector')
  if (panel.hidden) return
  function group(name, entries, target) {
    target.replaceChildren()
    const title = document.createElement('h2'); title.textContent = `${name}  /  ${entries.length}`; target.append(title)
    entries.forEach(([label,detail],i) => {
      const row = document.createElement('div'), tag = document.createElement('small')
      row.className = 'row'; tag.textContent = detail; row.append(label, tag)
      if (name === 'Controls') {
        row.onmouseenter = () => $('targets').children[i]?.classList.add('highlight')
        row.onmouseleave = () => $('targets').children[i]?.classList.remove('highlight')
      }
      target.append(row)
    })
  }
  if (!panel.children.length) panel.append(document.createElement('section'), document.createElement('section'))
  const actions = controls.map(c => [c.label,`${c.disabled ? 'disabled' : c.role} · ${Math.round(c.width)}×${Math.round(c.height)}`])
  const state = JSON.stringify(actions), text = JSON.stringify(texts)
  if (state !== previousControls) {
    for (const el of $('targets').children) el.classList.remove('highlight')
    group('Controls', actions, panel.children[0])
    previousControls = state
  }
  if (text !== previousText) {
    group('Visible text',texts.map(t => [t,'Text']), panel.children[1])
    previousText = text
  }
}
$('file').textContent = bundle.sources[0].name
document.title = `${$('file').textContent} · BloodTest`
$('revision').textContent = `Build ${bundle.buildId.slice(0,8)}`
for (const id of ['phone','tablet','rotate']) $(id).onclick = () => { if (window.preview) changeDevice(id) }
$('retry').onclick = $('restart').onclick = () => location.reload()
$('theme').onclick = () => {
  dark = !dark; $('theme').setAttribute('aria-pressed',dark)
  $('screen').classList.toggle('dark', dark)
  if (window.preview) frame()
}
$('drawer').onclick = () => $('panel').classList.toggle('open')
for (const id of ['sourceTab','inspectTab']) $(id).onclick = () => {
  $('code').hidden = id !== 'sourceTab'; $('inspector').hidden = !$('code').hidden
  for (const tab of ['sourceTab','inspectTab']) $(tab).setAttribute('aria-selected', tab === id)
  updateInspector()
}
new ResizeObserver(resize).observe($('stage'))
showSource()
start().catch(fail)
