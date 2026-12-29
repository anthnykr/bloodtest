// Geometric Latin fallback for platforms without a system UI face matching
// the preview. Paths are in thousandths of an em, positive y up. Use common
// bowls and shoulders across letters; leave other forms to the local font.
function oval(x, y, w, h, k = .59) {
  const a = w/2, b = h/2, u = a*k, v = b*k
  return `M${x} ${y+b}c0 ${v} ${a-u} ${b} ${a} ${b}s${a} ${v-b} ${a} ${-b}
    s${u-a} ${-b} ${-a} ${-b}s${-a} ${b-v} ${-a} ${b}Z`
}

function latinFace(bold) {
  const stem = bold ? 143 : 85, bar = bold ? 110 : 74
  const round = (w,h,s,b) => oval(0,0,w,h) + oval(s,b,w-2*s,h-2*b,.575)
  const arch = bold
    ? 'M0 0V523H138V438H142Q187 534 309 534C423 534 486 463 486 340V0H343V310C343 381 309 419 243 419C182 419 143 373 143 304V0Z'
    : 'M0 0V526H81V444H84Q127 536 245 536C364 536 430 464 430 342V0H345V327Q345 461 221 461C141 461 85 400 85 313V0Z'
  const hook = bold
    ? 'M70 144V423H0V523H70V651H214V523H313V423H214V162Q214 94 280 94H313V-4Q287 -11 234 -11C120 -11 70 36 70 144Z'
    : 'M78 132V455H0V526H78V663H163V526H286V455H163V145Q163 69 244 69H286V1Q259 -4 218 -4Q78 -4 78 132Z'
  const dot = bold ? 157 : 116
  const glyphs = new Map()
  function add(char, path, dx, dy = 0, sx = 1, sy = 1) {
    const shape = new Path2D()
    shape.addPath(new Path2D(path), new DOMMatrix([sx,0,0,sy,dx,dy]))
    glyphs.set(char, shape)
  }
  add('O', round(bold ? 680 : 646,730,stem+4,bar+8), bold ? 36 : 63, -12)
  add('0', round(bold ? 575 : 508,730,stem+6,bar+7), bold ? 41 : 60, -12)
  add('o', round(bold ? 519 : 485,545,stem+2,bar+2), bold ? 27 : 53, -11)
  add('n', arch, bold ? 46 : 79)
  add('u', arch, bold ? 530 : 504, bold ? 523 : 526, -1, -1)
  add('h', arch + `M0 ${bold ? 523 : 526}V706h${stem}V${bold ? 523 : 526}Z`, bold ? 50 : 84)
  add('t', hook, bold ? 11 : 29)
  add('.', oval(0,0,dot,dot), bold ? 41 : 90, -8)
  add(':', oval(0,0,dot,dot) + oval(0,348,dot,dot), bold ? 42 : 90, -10)
  add('i', `M0 0V525h${stem}V0Z` + oval((stem-dot)/2,bold ? 584 : 625,dot,dot), bold ? 49 : 81)
  add('l', `M0 0V${bold ? 705 : 735}h${stem}V0Z`, bold ? 50 : 84)
  add('I', `M0 0V705h${stem+3}V0Z`, bold ? 59 : 90)
  add('L', `M0 0V705h${stem+3}V${bar+5}H430V0Z`, bold ? 59 : 90)
  if (bold) {
    const bowl = 'M0 0V523H142V434H145Q191 534 310 534C441 534 522 433 522 262S441 -10 310 -10Q194 -10 147 84H143V0Z' + oval(142,105,233,314)
    add('b', bowl + 'M0 523V705H143V523Z',49)
    add('d', bowl + 'M0 523V705H143V523Z',550,0,-1)
    add('p', bowl + 'M0 0V-170H143V0Z',50)
    add('q', bowl + 'M0 0V-170H143V0Z',550,0,-1)
    add('r', 'M0 0V523H138V429H142Q171 535 260 535L310 531V401Q289 409 247 409Q143 409 143 292V0Z',48)
    add('s', 'M12 369C12 471 100 534 234 534Q447 534 462 367H330Q321 434 232 434Q150 434 150 382Q150 344 220 329L316 309Q471 278 471 158C471 55 377 -11 238 -11Q19 -11 2 158H141Q154 88 241 88Q330 88 330 142Q330 179 266 193L171 213Q12 245 12 369Z',26)
    add('C', 'M644 456H500C485 543 420 592 330 592C218 592 150 501 150 352S218 113 330 113C420 113 486 163 501 249H644C628 91 507 -12 329 -12C126 -12 0 126 0 352S126 717 329 717C503 717 630 609 644 456Z',36)
  } else {
    add('s', 'M8 385C8 474 93 536 208 536C321 536 402 479 409 389H327Q311 465 207 465C141 465 94 434 94 389Q94 335 180 314L265 294Q418 260 418 154C418 57 332 -10 206 -10C88 -10 8 48 0 138H86Q104 60 210 60C282 60 332 93 332 142Q332 199 253 217L158 240Q8 275 8 385Z',52)
    add('m', 'M0 0V526H81V444H84Q124 536 227 536Q339 536 376 435H380Q432 536 547 536Q718 536 718 353V0H633V334Q633 461 516 461Q389 461 389 312V0H304V344Q304 461 196 461Q85 461 85 311V0Z',79)
    add('D', 'M0 0V705H237C450 705 574 579 574 353S450 0 237 0ZM88 79H230C394 79 484 174 484 353S394 626 230 626H88Z',90)
    add('r', 'M0 0V526H80V440H84Q123 536 233 536L276 532V449Q252 456 222 456C139 456 85 398 85 309V0Z',79)
    add('c', 'M462 363H378Q354 462 238 462C141 462 86 386 86 263S141 64 238 64Q353 64 378 160H462C443 56 362 -10 238 -10C92 -10 0 96 0 263S92 536 238 536C360 536 447 462 462 363Z',53)
    add('e', 'M466 244H86C87 130 148 64 246 64Q348 64 376 139H460C441 49 355 -10 244 -10C92 -10 0 94 0 263S94 536 238 536C380 536 466 438 466 278ZM86 313H379Q370 463 237 463Q105 463 86 313Z',53)
    const bowl = 'M0 0V526H81V441H85Q135 536 254 536C393 536 478 431 478 263S393 -10 254 -10Q135 -10 88 83H85V0Z' + oval(84,65,307,396)
    add('b', bowl + 'M0 526V735H85V526Z',84)
    add('d', bowl + 'M0 526V735H85V526Z',531,0,-1)
    add('p', bowl + 'M0 0V-176H85V0Z',79)
    add('q', bowl + 'M0 0V-176H85V0Z',531,0,-1)
  }
  return glyphs
}
const latinRegular = latinFace(false), latinBold = latinFace(true)
