// Монтажная схема из короткого описания (формат — в FORMAT.md): проверка соединений → SVG, таблица проводов, порядок сборки.
import { BOARDS, PARTS } from '../src/pins.js'

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const volts = v => `${String(v).replace('.', ',')} В`
const list = a => a.length > 1 ? `${a.slice(0, -1).join(', ')} и ${a.at(-1)}` : a.join('')
const TWO = { resistor: 'Резистор', led: 'Светодиод', cap: 'Конденсатор', ecap: 'Электролит', diode: 'Диод' }
const LEGS = { led: ['длинная ножка (анод)', 'короткая (катод)'], ecap: ['плюс (длинная ножка)', 'минус (полоса на корпусе)'], diode: ['конец без полоски (анод)', 'полоска (катод)'] }
const SIGNAL = [['blue', 'синий'], ['green', 'зелёный'], ['yellow', 'жёлтый'], ['purple', 'фиолетовый'], ['orange', 'оранжевый'], ['brown', 'коричневый'], ['gray', 'серый']]

const COLS = 'abcdefghij'
const hole = s => {
  let m = String(s).match(/^([a-j])(\d+)$/)
  if (m) return { name: s, col: COLS.indexOf(m[1]), row: +m[2], node: `${m[1] < 'f' ? 'лево' : 'право'} ${m[2]}` }
  m = String(s).match(/^([LR])([+−-])(\d+)$/)
  if (!m) return null
  const rail = m[1] + (m[2] === '+' ? '+' : '−')
  return { name: rail + m[3], rail, row: +m[3], node: rail }
}
const groups = () => {
  const up = new Map()
  const find = x => { while (up.has(x)) x = up.get(x); return x }
  return { find, join: (a, b) => { a = find(a); b = find(b); if (a !== b) up.set(a, b) } }
}

/** Описание → модель: куда что воткнуто, какие цепи получились, все ошибки соединений. */
export function model(spec) {
  const errors = [], err = m => errors.push(m)
  const board = BOARDS[spec.board]
  if (!board) return { errors: [`нет платы «${spec.board}» в src/pins.js`] }
  const pins = [] // { node, name, …свойства из pins.js }
  const net = groups(), signal = groups() // signal видит сквозь резисторы
  const join = (a, b) => { net.join(a, b); signal.join(a, b) }
  const holes = new Map(), spots = new Map(), two = [], covered = []

  const plug = (s, who) => {
    const p = hole(s)
    if (!p) { err(`${who}: «${s}» — не отверстие макетки`); return null }
    if (!spec.rows || p.row < 1 || p.row > spec.rows) err(`${who}: ряда ${p.row} на макетке нет`)
    if (holes.has(p.name)) err(`отверстие ${p.name} занято дважды: ${holes.get(p.name)} и ${who}`)
    holes.set(p.name, who)
    return p
  }

  const parts = (spec.parts ?? []).map((p, i) => {
    const id = p.id ?? `#${i + 1}`
    if (TWO[p.type]) {
      const [a, b] = (p.pins ?? []).map(x => plug(x, `${TWO[p.type]} ${id}`))
      if (!a || !b) { err(`${id}: у детали должно быть два отверстия в pins`); return null }
      if (p.type === 'resistor') signal.join(a.node, b.node)
      two.push({ ...p, id, a, b })
      return null
    }
    const def = PARTS[p.type]
    if (!def) { err(`${id}: нет детали «${p.type}» в src/pins.js`); return null }
    const names = p.order ?? Object.keys(def.pins)
    if ([...names].sort().join() !== Object.keys(def.pins).sort().join()) { err(`${id}: в order не те выводы, что у ${def.name}`); return null }
    const at = p.at && hole(p.at)
    if (p.at && (!at || at.rail)) { err(`${id}: at — отверстие a–j`); return null }
    names.forEach((n, k) => {
      const node = `${id}.${n}`
      pins.push({ ...def.pins[n], node, name: `${def.name} ${n}` })
      if (at) join(node, plug(`${COLS[at.col]}${at.row + k}`, `${def.name} ${n}`)?.node ?? node)
    })
    if (at) covered.push({ from: at.row, to: at.row + names.length - 1, col: at.col, name: def.name })
    return { ...p, id, def, names, at }
  }).filter(Boolean)

  const uses = new Map()
  const boardId = s => board.pins[s] ? s : Object.keys(board.alias).find(k => board.alias[k] === s) ?? board.places.find(p => p.at === s)?.id
  for (const [k, f] of Object.entries(spec.use ?? {})) {
    const id = boardId(k), pin = board.pins[id]
    if (!pin) { err(`use: вывода «${k}» нет на ${board.name}`); continue }
    const [name, dir] = f.split(' ')
    const free = name === 'GPIO' || (pin.matrix && !/^(ADC|DAC)/.test(name))
    if (pin.kind !== 'io' || (!free && !pin.funcs.some(x => x.name === name))) err(`${k}: функции ${name} у вывода ${id} нет`)
    if (/GPIO|_CH/.test(name) && !/^(вход|выход)$/.test(dir ?? '')) err(`${k}: допишите «вход» или «выход» после ${name}`)
    uses.set(id, { f, name, dir: dir === 'вход' || /RX|MISO|ADC/.test(name) ? 'in' : dir === 'выход' || /TX|SCK|MOSI|DAC|NSS/.test(name) ? 'out' : 'bus' })
  }

  const end = (s, who) => {
    if (s === 'USB') return { usb: true, node: '@USB', name: `${board.name}, USB` }
    const dot = s.indexOf('.'), part = dot > 0 && parts.find(p => p.id === s.slice(0, dot))
    if (part) {
      const n = s.slice(dot + 1)
      if (!part.def.pins[n]) { err(`${who}: у ${part.id} нет вывода «${n}»`); return null }
      if (part.at) { err(`${who}: ${part.id} стоит на макетке — ведите провод в её отверстие`); return null }
      if (spots.has(s)) err(`к выводу ${s} подведены два провода: разветвляйте через макетку`)
      spots.set(s, who)
      return { part, pin: n, node: s, name: `${part.def.name}, ${n}` }
    }
    const id = boardId(s), pin = board.pins[id]
    if (pin) {
      const exact = board.places.filter(p => p.at === s)
      const order = p => /^CN[5689]-/.test(p.at) ? 0 : 1
      const place = (exact.length ? exact : board.places.filter(p => p.id === id).sort((a, b) => order(a) - order(b))).find(p => !spots.has(p.at + p.id))
      if (!place) { err(`${who}: свободного контакта ${s} на плате нет`); return null }
      spots.set(place.at + place.id, who)
      if (pin.level === 'stop') err(`${who}: вывод ${id} не трогать — ${pin.busy || pin.note}`)
      const use = uses.get(id)
      if (pin.kind === 'io' && !use) err(`${who}: для ${s} не указана функция в use`)
      const node = `@${id}`
      if (!pins.some(p => p.node === node)) pins.push({ ...pin, node, board: true, name: `${board.name} ${id}`, max: /^(ADC|DAC)/.test(use?.name) ? 3.6 : pin.max, dir: use?.dir })
      return { place, id, node, name: `${board.alias[id] ? `${board.alias[id]} (${id})` : id}, ${place.at}` }
    }
    if (hole(s)) { const p = plug(s, who); return p && { hole: p, node: p.node, name: `макетка ${p.name}` } }
    err(`${who}: «${s}» — ни вывод ${board.name}, ни деталь, ни отверстие`)
    return null
  }
  const wires = (spec.wires ?? []).map(([a, b], i) => {
    const w = { n: i + 1, a: end(a, `провод ${i + 1}`), b: end(b, `провод ${i + 1}`) }
    if (w.a && w.b) join(w.a.node, w.b.node)
    return w
  }).filter(w => w.a && w.b)
  for (const name of holes.keys()) {
    const p = hole(name), c = covered.find(c => p.row >= c.from && p.row <= c.to && (p.rail ? p.rail[0] === 'R' : p.col > c.col))
    if (c) err(`отверстие ${name} закрыто корпусом ${c.name}`)
  }
  if (errors.length) return { errors }

  // ───── цепи ─────
  const of = (node, g = net) => pins.filter(p => g.find(p.node) === g.find(node))
  const has = (node, kind) => of(node).some(p => p.kind === kind)
  const src = node => of(node).find(p => p.kind === 'src')
  const same = (a, b) => net.find(a) === net.find(b)
  const direct = node => of(node).some(p => ['src', 'gnd', 'out', 'io', 'bus'].includes(p.kind))
  const ground = pins.find(p => p.kind === 'gnd' && p.board)
  const drives = p => p.kind === 'out' || p.dir === 'out'
  const names = a => a.map(p => p.name).join(' и ')
  for (const root of new Set(pins.map(p => net.find(p.node)))) {
    const all = of(root), srcs = all.filter(p => p.kind === 'src'), outs = all.filter(drives), earth = all.some(p => p.kind === 'gnd')
    if (srcs.length && earth) err(`короткое замыкание: ${srcs[0].name} соединён с землёй`)
    if (srcs.length > 1) err(`два источника питания в одной цепи: ${names(srcs)}`)
    if (outs.length && (srcs.length || earth)) err(`выход ${outs[0].name} соединён с питанием или землёй`)
    // Подтяжка: резистор от цепи к источнику. Есть и резистор к земле — это делитель.
    // shortcut: напряжение делителя и цепочек резисторов не считаем; понадобится вход выше 3,3 В через делитель — добавить расчёт.
    const far = two.filter(t => t.type === 'resistor').flatMap(t => same(t.a.node, root) ? [t.b.node] : same(t.b.node, root) ? [t.a.node] : [])
    const pull = far.some(n => has(n, 'gnd')) ? [] : far.map(src).filter(Boolean)
    const V = Math.max(0, ...[...srcs, ...pull, ...all.filter(p => p.kind === 'out' || p.kind === 'pullup')].map(p => p.v))
    for (const p of all) if (p.max && p.kind !== 'pwr' && p.max < V) err(`${p.name} терпит до ${volts(p.max)}, а в цепи ${volts(V)}`)
  }
  for (const root of new Set(pins.map(p => signal.find(p.node)))) {
    const all = of(root, signal), outs = all.filter(drives), idle = all.find(p => p.kind === 'in')
    if (outs.length > 1) err(`два выхода на одном проводе: ${names(outs)}`)
    if (idle && !outs.length && !all.some(p => ['src', 'gnd', 'bus'].includes(p.kind) || p.dir === 'bus')) err(`на вход ${idle.name} никто не подаёт сигнал`)
  }
  for (const p of pins) {
    if (p.kind === 'pwr') {
      const s = src(p.node)
      if (!s) err(`${p.name}: нет питания`)
      else if (s.v < p.min || s.v > p.max) err(`${p.name}: питание ${volts(s.v)}, а нужно ${volts(p.min)} – ${volts(p.max)}`)
    }
    if (p.kind === 'gnd' && !(ground && same(p.node, ground.node))) err(`${p.name}: нет соединения с землёй платы`)
    if (p.must && of(p.node).length < 2 && !two.some(t => same(t.a.node, p.node) || same(t.b.node, p.node))) err(`${p.name}: вывод висит в воздухе`)
  }
  for (const t of two) {
    const who = `${TWO[t.type]} ${t.id}`, a = t.a.node, b = t.b.node
    if (same(a, b)) err(`${who}: оба вывода в одной цепи, деталь замкнута`)
    if (t.type === 'led' && direct(a) && direct(b)) err(`${who}: нет резистора`)
    if (t.type === 'led' && (has(a, 'gnd') || src(b))) err(`${who}: включён наоборот`)
    if (t.type === 'ecap' && !(src(a) && has(b, 'gnd'))) err(`${who}: плюс — к питанию, минус — к земле`)
    if (t.type === 'diode' && (!src(b) || src(a) || has(a, 'gnd'))) err(`${who}: полоска должна смотреть на плюс питания`)
  }
  for (const p of parts) if (p.type === 'mosfet') {
    const g = `${p.id}.G`
    if (!has(`${p.id}.S`, 'gnd')) err(`${p.id}: исток S должен быть на земле`)
    if (!two.some(t => t.type === 'resistor' && ((same(t.a.node, g) && has(t.b.node, 'gnd')) || (same(t.b.node, g) && has(t.a.node, 'gnd'))))) err(`${p.id}: затвор не подтянут к земле`)
  }

  // ───── цвет и смысл провода: по цепи ─────
  const color = new Map()
  for (const w of wires) {
    const root = net.find(w.a.node), s = src(root)
    if (w.a.usb || w.b.usb) Object.assign(w, { kind: 'usb', cls: 'gray', color: 'кабель USB', why: 'питание, прошивка и консоль' })
    else if (s) Object.assign(w, { kind: 'pwr', cls: 'red', color: 'красный', why: `питание ${volts(s.v)}` })
    else if (has(root, 'gnd')) Object.assign(w, { kind: 'gnd', cls: 'black', color: 'чёрный', why: 'земля' })
    else {
      if (!color.has(root)) color.set(root, SIGNAL[color.size % SIGNAL.length])
      const [cls, name] = color.get(root), sig = of(root, signal)
      const used = sig.filter(p => p.board && uses.has(p.node.slice(1))).map(p => uses.get(p.node.slice(1)).f)
      Object.assign(w, { kind: 'sig', cls, color: name, why: w.why ?? (used.join(' ↔ ') || names(of(root)) || 'сигнал') })
    }
  }
  const rails = {}
  for (const r of ['L+', 'L−', 'R+', 'R−']) {
    if (![...holes.keys()].some(h => h.startsWith(r))) continue
    const s = src(r)
    if (r[1] === '+' && !s) err(`на шине ${r} нет питания`)
    if (r[1] === '−' && !has(r, 'gnd')) err(`шина ${r} не соединена с землёй`)
    rails[r] = s ? `+${volts(s.v)}` : 'GND'
  }
  return { errors, board, spec, parts, two, wires, rails, holes }
}

// ───────────── рисунок ─────────────
const P = 18, C = 14, TOP = 26, LANE = 8 // шаг ряда, шаг столбца макетки, верх, шаг дорожек
const VIEW = { // x — столбцы контактов, как col в pins.js; left / right / even — где стоят подписи занятых
  nucleo: { w: 236, x: [14, 28, 50, 186, 208, 222], head: 74, heads: [[19, 'CN7'], [57, 'CN6/8'], [177, 'CN5/9'], [218, 'CN10']], left: 60, right: 176, split: 3 },
  esp32: { w: 170, x: [14, 0, 0, 0, 0, 156], head: 74, heads: [[14, 'J1'], [156, 'J3']], left: 26, right: 144, split: 3 },
  rpi: { w: 170, x: [0, 0, 0, 0, 78, 94], head: 60, heads: [[86, '40 контактов']], right: 68, even: 104, split: 0 },
  nrf52840dk: { w: 160, x: [0, 0, 0, 0, 0, 146], head: 50, heads: [], right: 134, split: 0 },
}

function draw(m) {
  const { board, spec, parts, two, wires, rails } = m
  const view = VIEW[spec.board], under = [], over = [], labels = []
  const text = (x, y, s, { size = 12, anchor = 'start', cls = '', bold } = {}) => `<text x="${x}" y="${y}" font-size="${size}"${anchor === 'start' ? '' : ` text-anchor="${anchor}"`}${bold ? ' font-weight="700"' : ''} class="wr-t ${cls}">${esc(s)}</text>`
  const leg = (x, y) => `<circle cx="${x}" cy="${y}" r="3.5" class="wr-leg"/>`

  // плата
  const bx = 8, by = TOP, bare = !wires.some(w => w.a.place || w.b.place), bh = bare ? 54 : view.head + board.rows * P + 6, rowY = r => by + view.head + 6 + r * P
  under.push(`<rect x="${bx}" y="${by}" width="${view.w}" height="${bh}" rx="8" class="wr-board"/>`, text(bx + view.w / 2, by + 22, board.name, { size: 14, anchor: 'middle', bold: true }))
  if (spec.board === 'nucleo') under.push(text(bx + view.w / 2, by + 40, 'разъём USB — сверху', { anchor: 'middle', cls: 'wr-mut' }))
  if (spec.board === 'esp32') under.push(text(bx + view.w / 2, by + 40, 'разъёмы USB — снизу', { anchor: 'middle', cls: 'wr-mut' }))
  if (spec.board === 'nrf52840dk') under.push(text(bx + view.w / 2, by + 40, 'ищите по подписи', { anchor: 'middle', cls: 'wr-mut' }))
  if (!bare) for (const [x, s] of view.heads) under.push(text(bx + x, by + view.head - 10, s, { anchor: 'middle', cls: 'wr-mut' }))
  const used = new Map()
  for (const w of wires) for (const e of [w.a, w.b]) if (e.place) used.set(e.place, w)
  if (!bare) for (const p of board.places) {
    const w = used.get(p), x = bx + view.x[p.col], y = rowY(p.row), k = w ? 5 : 3
    ;(w ? over : under).push(`<rect x="${x - k}" y="${y - k}" width="${2 * k}" height="${2 * k}" rx="1.5" class="${w ? `wr-f-${w.cls}` : 'wr-free'}"/>`)
    if (!w) continue
    const a = board.alias[p.id]
    const name = /^CN(7|10)-/.test(p.at) ? `${p.id} ${p.at}` : a ? `${a} ${p.id}` : /^контакт/.test(p.at) ? `${p.id} ${p.at.slice(8)}` : p.id
    if (view.even && p.col === 5) labels.push(text(bx + view.even, y + 4, name, { cls: 'wr-over' }))
    else if (p.col < view.split) labels.push(text(bx + view.left, y + 4, name, { cls: 'wr-over' }))
    else labels.push(text(bx + view.right, y + 4, name, { anchor: 'end', cls: 'wr-over' }))
  }

  // правая колонка: макетка, под ней отдельные модули
  const outer = wires.filter(w => !(w.a.hole && w.b.hole))
  const cl = bx + view.w, x0 = cl + 42 + outer.length * LANE + 24
  const colX = [...COLS].map((_, i) => x0 + 14 + 2 * C + 10 + i * C + (i > 4 ? 12 : 0))
  // Правые шины рисуем, только если они нужны или их накрывает модуль: так схема влезает в колонку текста.
  const wide = parts.some(p => p.at) || Object.keys(rails).some(r => r[0] === 'R')
  const railX = { 'L+': x0 + 12, 'L−': x0 + 12 + C, ...(wide && { 'R+': colX[9] + C + 10, 'R−': colX[9] + 2 * C + 10 }) }
  const bbW = (wide ? railX['R−'] : colX[9]) + 12 - x0, bbY = TOP + 20
  const at = h => [h.rail ? railX[h.rail] : colX[h.col], bbY + 4 + h.row * P]
  let y = TOP, width = x0 + (spec.rows ? bbW : 0)
  if (spec.rows) {
    const H = spec.rows * P + 22
    under.push(`<rect x="${x0}" y="${bbY}" width="${bbW}" height="${H}" rx="8" class="wr-bb"/>`)
    for (const r in railX) under.push(`<path d="M${railX[r]} ${bbY + 10}V${bbY + H - 10}" class="wr-rail wr-s-${r[1] === '+' ? 'red' : 'black'}"/>`, text(railX[r], bbY - 5, r[1], { size: 14, anchor: 'middle', bold: true }))
    for (const [i, c] of [...COLS].entries()) under.push(text(colX[i], bbY - 5, c, { anchor: 'middle', cls: 'wr-mut' }))
    for (let r = 1; r <= spec.rows; r++) {
      const cy = bbY + 4 + r * P
      for (const x of [...colX, ...Object.values(railX)]) under.push(`<circle cx="${x}" cy="${cy}" r="2.2" class="wr-hole"/>`)
      labels.push(text((colX[4] + colX[5]) / 2, cy + 4, r, { anchor: 'middle', cls: 'wr-mut wr-over' }))
    }
    const named = Object.entries(rails).map(([r, v]) => `${r} это ${v}`).join(', ')
    if (named) under.push(text(x0, bbY + H + 18, `Шина ${named}`))
    y = bbY + H + (named ? 40 : 24)
  }
  const spot = new Map()
  for (const p of parts) {
    if (p.at) {
      const [px, py] = at(p.at), X = px - 9, W = Math.max(railX['R−'] + 30 - X, 116)
      over.push(`<rect x="${X}" y="${py - 11}" width="${W}" height="${(p.names.length - 1) * P + 22}" rx="5" class="wr-mod"/>`)
      p.names.forEach((n, i) => over.push(leg(px, py + i * P), text(px + 10, py + i * P + 4, n)))
      over.push(text(X + W, py - 17, p.def.name, { size: 14, anchor: 'end', bold: true, cls: 'wr-over' }))
      width = Math.max(width, X + W)
    } else {
      const W = 168, head = p.def.sub ? 42 : 28
      under.push(`<rect x="${x0}" y="${y}" width="${W}" height="${head + p.names.length * 20 + 6}" rx="8" class="wr-board"/>`, text(x0 + 14, y + 21, p.def.name, { size: 14, bold: true }))
      if (p.def.sub) under.push(text(x0 + 14, y + 37, p.def.sub, { cls: 'wr-mut' }))
      p.names.forEach((n, i) => { spot.set(`${p.id}.${n}`, [x0, y + head + 10 + i * 20]); labels.push(text(x0 + 14, y + head + 14 + i * 20, n)) })
      y += head + p.names.length * 20 + 22
      width = Math.max(width, x0 + W)
    }
  }
  for (const t of two) {
    const [[x1, y1], [x2, y2]] = [at(t.a), at(t.b)], L = Math.hypot(x2 - x1, y2 - y1), deg = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI, mid = L / 2
    const body = {
      resistor: `<rect x="${mid - Math.min(15, L / 2 - 4)}" y="-5" width="${Math.min(30, L - 8)}" height="10" rx="3" class="wr-part"/>`,
      led: `<circle cx="${mid}" r="10" class="wr-part"/><path d="M${mid - 4} -5v10l8 -5zM${mid + 4} -5v10" class="wr-line"/>`,
      cap: `<rect x="${mid - 7}" y="-7" width="14" height="14" rx="6" class="wr-part"/>`,
      ecap: `<rect x="${mid - 9}" y="-9" width="18" height="18" rx="4" class="wr-part"/><path d="M${mid + 5} -9v18" class="wr-band"/><path d="M${mid - 17} -9h7m-3.5 -3.5v7" class="wr-line"/>`,
      diode: `<rect x="${mid - 12}" y="-6" width="24" height="12" rx="2" class="wr-part"/><path d="M${mid + 7} -6v12" class="wr-band"/>`,
    }[t.type]
    over.push(`<g transform="translate(${x1} ${y1}) rotate(${deg.toFixed(1)})"><path d="M0 0H${L.toFixed(1)}" class="wr-lead"/>${body}</g>${leg(x1, y1)}${leg(x2, y2)}`)
    const tall = Math.abs(y2 - y1) > Math.abs(x2 - x1)
    const side = t.label === 'left' ? -14 : 14 // label: "left" — подпись слева, когда справа другая деталь
    labels.push(text((x1 + x2) / 2 + (tall ? side : 0), (y1 + y2) / 2 + (tall ? 4 : 20), t.value ?? t.id, { anchor: !tall ? 'middle' : side < 0 ? 'end' : 'start', cls: 'wr-over' }))
  }

  // ───── провода в канале между платой и правой колонкой: у каждого своя вертикаль ─────
  const usb = spec.board === 'nucleo' ? { left: true, x: bx + view.w / 2, y0: by, y: by - 14 } : { left: true, x: bx + view.w / 2, y0: by + bh, y: by + bh + 14 }
  const ends = outer.map(w => [w.a, w.b].map(e => {
    if (e.usb) return { ...usb }
    if (e.place) { const y = rowY(e.place.row); return { left: true, x: bx + view.x[e.place.col], y0: y, y, inner: e.place.col < 5 } }
    const [x, y] = e.hole ? at(e.hole) : spot.get(`${e.part.id}.${e.pin}`)
    return { x, y0: y, y }
  }))
  const all = ends.flat(), taken = all.filter(e => e.left && !e.inner).map(e => e.y)
  // Вывод внутреннего ряда: провод уходит вправо между контактами соседнего ряда, а не поверх них.
  for (const e of all.filter(e => e.inner).sort((a, b) => b.x - a.x)) {
    const free = [6, -6, 9, -9, 12, -12, 24, -24, 30, -30].map(d => ({ d, gap: Math.min(99, ...taken.map(t => Math.abs(t - e.y0 - d))) }))
    e.y += (free.find(f => f.gap >= 6) ?? free.sort((a, b) => b.gap - a.gap)[0]).d
    taken.push(e.y)
  }
  const errors = []
  const right = outer.flatMap((w, i) => ends[i].filter(e => !e.left).map(e => ({ ...e, n: w.n })))
  for (const [i, e] of right.entries()) for (const f of right.slice(i + 1)) if (e.y === f.y) errors.push(`провода ${e.n} и ${f.n} идут по одной линии: разведите по рядам`)
  for (const e of right) for (const h of m.holes.keys()) { const [x, yy] = at(hole(h)); if (yy === e.y && x < e.x - 1) errors.push(`провод ${e.n} проходит поверх занятого отверстия ${h}`) }

  const n = outer.length, lane = ends.map((_, i) => i)
  const cost = () => {
    let c = 0
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j) {
      const lo = Math.min(ends[i][0].y, ends[i][1].y), hi = Math.max(ends[i][0].y, ends[i][1].y)
      for (const e of ends[j]) {
        if (e.y > lo && e.y < hi && (e.left ? lane[i] < lane[j] : lane[i] > lane[j])) c++
        if (e.left) for (const f of ends[i]) if (!f.left && Math.abs(f.y - e.y) < 5 && lane[j] > lane[i]) c += 20
      }
    }
    return c
  }
  for (let best = cost(), again = true; again;) {
    again = false
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      ;[lane[i], lane[j]] = [lane[j], lane[i]]
      const c = cost()
      if (c < best) { best = c; again = true } else [lane[i], lane[j]] = [lane[j], lane[i]]
    }
  }
  const lines = [], badges = [], marks = []
  const badge = (x, y, w) => { badges.push(`<circle cx="${x}" cy="${y}" r="8" class="wr-f-${w.cls}"/><text x="${x}" y="${y + 4}" font-size="12" font-weight="700" text-anchor="middle" class="wr-num">${w.n}</text>`); marks.push([x, y]) }
  const wire = (d, w) => lines.push(`<path d="${d}" class="wr-halo"/><path d="${d}" class="wr-wire wr-s-${w.cls}"/>`)
  outer.forEach((w, i) => {
    const [e, f] = ends[i], X = cl + 42 + lane[i] * LANE
    wire(`M${e.x} ${e.y0}V${e.y}H${X}V${f.y}H${f.x}V${f.y0}`, w)
    for (const q of [e, f]) {
      const x = (q.left ? [cl + 12, cl + 29] : [x0 - 12]).find(x => marks.every(([a, b]) => Math.hypot(a - x, b - q.y) > 15))
      if (x) badge(x, q.y, w)
    }
  })
  for (const w of wires) if (!outer.includes(w)) {
    const [[x1, y1], [x2, y2]] = [at(w.a.hole), at(w.b.hole)]
    wire(`M${x1} ${y1}L${x2} ${y2}`, w)
    const short = Math.hypot(x2 - x1, y2 - y1) < 30 // номер ставим рядом, чтобы не закрыл отверстия
    badge((x1 + x2) / 2 + (short && x1 === x2 ? 14 : 0), (y1 + y2) / 2 - (short && y1 === y2 ? 13 : 0), w)
    over.push(leg(x1, y1), leg(x2, y2))
  }
  for (const e of right) over.push(leg(e.x, e.y))

  const W = Math.ceil(width + 8), H = Math.ceil(Math.max(by + bh, y - 16) + 22)
  return { errors, W, svg: `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(spec.title)}">${[...under, ...lines, ...over, ...labels, ...badges].join('')}</svg>` }
}

function steps(m) {
  const some = (kind, one, many) => { const a = m.wires.filter(w => w.kind === kind).map(w => w.n); return a.length ? `${a.length > 1 ? many : one} ${list(a)}` : '' }
  const parts = m.two.map(t => `${TWO[t.type]} ${t.value ?? ''} — ${LEGS[t.type] ? `${LEGS[t.type][0]} в ${t.a.name}, ${LEGS[t.type][1]} в ${t.b.name}` : `${t.a.name} и ${t.b.name}`}`)
    .concat(m.parts.filter(p => p.at).map(p => `${p.def.name} — ${p.names.map((n, i) => `${n} в ${COLS[p.at.col]}${p.at.row + i}`).join(', ')}`))
  const psu = m.parts.some(p => p.type.startsWith('psu')), usb = some('usb', '(кабель', '(кабели')
  return [
    `Отключите плату от USB${psu ? ' и выключите отдельный источник' : ''}.`,
    parts.length && `Поставьте детали на макетку:<ul>${parts.map(p => `<li>${esc(p)}</li>`).join('')}</ul>`,
    some('gnd', 'Земля: провод', 'Земля: провода'),
    some('sig', 'Сигналы: провод', 'Сигналы: провода'),
    some('pwr', 'Питание — последним: провод', 'Питание — последним: провода'),
    m.wires.some(w => w.kind !== 'usb') && 'Сверьте каждый провод с таблицей: подпись на плате, номер ряда, цвет.',
    some('pwr', '-', '-') && 'Мультиметром в режиме прозвонки проверьте, что питание и земля не соединены: писка быть не должно.',
    `Подключите USB${usb ? ` ${usb})` : ''}${psu ? ', затем включите отдельный источник' : ''}. Что-то греется или пахнет — сразу отключайте.`,
  ].filter(Boolean)
}

/** Блок `wiring` из Markdown → HTML. Ошибки соединений уходят в errors, их показывает npm run check. */
export function renderWiring(src, errors = []) {
  let spec
  const fail = why => { errors.push(...why.map(e => `wiring${spec?.title ? ` «${spec.title}»` : ''}: ${e}`)); return '<p><strong>Схема не прошла проверку, собирать по ней нельзя.</strong> Подробности — npm run check.</p>' }
  try { spec = JSON.parse(src) } catch (e) { return fail([`не разбирается как JSON — ${e.message}`]) }
  if (!spec.title || !Array.isArray(spec.wires) || !spec.wires.length) return fail(['нужны title, board и wires'])
  const m = model(spec)
  if (m.errors.length) return fail(m.errors)
  const { svg, errors: bad, W } = draw(m)
  if (bad.length) return fail(bad)
  const row = w => `<tr><td>${w.n}</td><td>${esc(w.a.name)}</td><td>${esc(w.b.name)}</td><td><span class="wr-dot wr-b-${w.cls}"></span>${w.color}</td><td>${esc(w.why)}</td></tr>`
  const modules = m.parts.some(p => !/^(psu|motor|mac|canbus|pot)/.test(p.type))
  return `<div class="wiring"><h4>${esc(spec.title)}</h4><div class="fig" tabindex="0" style="--w:${W}px">${svg}</div>
<div class="scroll" tabindex="0"><table><thead><tr><th>№</th><th>Откуда</th><th>Куда</th><th>Цвет</th><th>Зачем</th></tr></thead><tbody>${m.wires.map(row).join('')}</tbody></table></div>
${m.wires.some(w => w.kind === 'gnd') ? '<p class="wr-dark">В тёмной теме чёрный провод нарисован белым.</p>' : ''}
${modules ? '<p>Порядок выводов на вашем модуле может быть другим. Смотрите на подпись у вывода, а не на его место.</p>' : ''}
<h4>Порядок сборки</h4><ol>${steps(m).map(s => `<li>${s}</li>`).join('')}</ol></div>`
}
