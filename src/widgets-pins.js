// Карты выводов: нажатие на контакт, подсветка по функции, поиск. Данные и их источники — в pins.js.
import { BOARDS, espBoard, ESP_BOARDS, ESP_MODULES } from './pins.js';

const make = (create) => (tag, attrs, ...kids) => {
  const node = create(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  node.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
  return node;
};
const h = make((t) => document.createElement(t));
const s = make((t) => document.createElementNS('http://www.w3.org/2000/svg', t));

const LEVEL = { ok: ['ok', 'Безопасно'], care: ['warn', 'Осторожно'], stop: ['bad', 'Не трогать'] };
const has = (re) => (p) => p.funcs?.some((f) => re.test(f.name));
const GROUPS = {
  'Питание': (p) => p.kind === 'src', 'GND': (p) => p.kind === 'gnd',
  'UART': has(/^(USART|UART|U\d[TR]XD)/), 'I²C': has(/^I2C/), 'SPI': has(/^(SPI|FSPI)/), 'CAN': has(/^CAN/),
  'ADC': has(/^ADC/), 'DAC': has(/^DAC/), 'Таймеры': has(/^TIM/),
};
const ESP_GROUPS = {
  'Питание': GROUPS['Питание'], 'GND': GROUPS.GND, 'UART, I²C, SPI, CAN': (p) => p.matrix && p.level === 'ok', 'ADC': GROUPS.ADC,
  'Strapping': (p) => /strapping/.test(p.busy ?? ''), 'USB': (p) => /USB/.test(p.busy ?? ''),
};
const NAMES = { GND: 'GND', '3V3': '3V3', '5V': '5V' };

// x — столбцы контактов, tag — столбцы, у которых помещаются подписи: [x текста, выравнивание]
const VIEW = {
  nucleo: { w: 330, x: [16, 34, 72, 258, 296, 314], tag: { 2: [84, 'start'], 3: [246, 'end'] }, heads: [[25, 'CN7'], [80, 'CN6, CN8'], [250, 'CN5, CN9'], [305, 'CN10']], note: 'разъём USB — сверху', start: 'PB8' },
  esp32: { w: 250, x: [18, 0, 0, 0, 0, 232], tag: { 0: [32, 'start'], 5: [218, 'end'] }, heads: [[18, 'J1'], [232, 'J3']], note: 'разъёмы USB — снизу', start: 'GPIO4' },
};
const STEP = 21, HEAD = 66;

function mount(el, kind) {
  const view = VIEW[kind], groups = kind === 'esp32' ? ESP_GROUPS : GROUPS;
  let board = BOARDS[kind], cur = board.places.find((p) => p.id === view.start), group = '', query = '';
  const label = (id) => (kind === 'esp32' ? board.pins[id].print ?? id : board.alias[id] ?? NAMES[id] ?? id);
  const holder = h('div', { class: 'w-pin-map' }), panel = h('div', { class: 'w-pin-info', 'aria-live': 'polite' });
  const found = h('p', { class: 'w-p', 'aria-live': 'polite' });

  const match = (id) => {
    const p = board.pins[id];
    if (query) return [id, p.ard, p.print, ...(p.funcs ?? []).map((f) => f.name), ...board.places.filter((x) => x.id === id).map((x) => x.at)].some((n) => n?.toUpperCase().includes(query));
    return group ? groups[group](p) : true;
  };

  const show = () => {
    const p = board.pins[cur.id], active = !!(group || query);
    for (const node of holder.querySelectorAll('[data-i]')) {
      const place = board.places[node.dataset.i], on = place === cur;
      node.classList.toggle('w-pin-off', active && !match(place.id));
      node.classList.toggle('w-pin-hit', active && match(place.id));
      node.classList.toggle('w-pin-cur', on);
      node.classList.toggle('w-pin-same', !on && place.id === cur.id && p.kind === 'io');
      node.setAttribute('tabindex', on ? 0 : -1);
      node.setAttribute('aria-pressed', on);
    }
    const ids = active ? [...new Set(board.places.map((x) => x.id))].filter(match) : [];
    found.textContent = !active ? 'Цвет контакта: синий — свободен, оранжевый — осторожно, красный — не трогать.' : ids.length ? `Подсвечено: ${ids.map((id) => (p.ard || board.alias[id] ? `${id}${board.alias[id] ? ` (${board.alias[id]})` : ''}` : id)).join(', ')}.` : 'Ничего не нашлось.';
    const [cls, word] = LEVEL[p.level], at = board.places.filter((x) => x.id === cur.id).map((x) => x.at);
    panel.replaceChildren(...[
      h('p', { class: 'w-hero' }, cur.id, p.ard && h('small', null, p.ard)),
      h('p', { class: `w-note w-note-${cls}` }, word, p.busy && `: ${p.busy}`),
      p.note && h('p', { class: 'w-pin-text' }, p.note),
      p.volt && h('p', { class: 'w-pin-text' }, h('b', null, '5 В. '), p.volt),
      p.funcs?.length > 0 && h('ul', { class: 'w-pin-funcs', 'aria-label': 'Функции' }, p.funcs.map((f) => h('li', null, f.name, f.af !== undefined && h('small', null, `AF${f.af}`)))),
      p.matrix && p.level !== 'stop' && h('p', { class: 'w-pin-text' }, 'UART, I²C, SPI, CAN и ШИМ можно назначить на этот вывод программно.'),
      h('p', { class: 'w-p' }, `Где на плате: ${at.join(', ')}`),
    ].filter(Boolean));
  };

  const pick = (place, focus) => { cur = place; show(); if (focus) holder.querySelector('.w-pin-cur').focus(); };
  const move = (dx, dy) => {
    const X = (p) => view.x[p.col], ahead = board.places.filter((p) => (dx ? Math.sign(X(p) - X(cur)) === dx : p.col === cur.col && Math.sign(p.row - cur.row) === dy));
    const cost = (p) => (dx ? Math.abs(X(p) - X(cur)) + 1000 * Math.floor(Math.abs(p.row - cur.row)) : Math.abs(p.row - cur.row));
    if (ahead.length) pick(ahead.reduce((a, b) => (cost(b) < cost(a) ? b : a)), true);
  };
  const KEYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

  const draw = () => {
    const H = HEAD + board.rows * STEP + 8;
    holder.replaceChildren(s('svg', { viewBox: `0 0 ${view.w} ${H}`, role: 'group', 'aria-label': `${board.name}, вид сверху. Стрелки — переход между выводами`,
      onkeydown: (e) => { const d = KEYS[e.key]; if (d) { e.preventDefault(); move(...d); } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(); } } },
    s('rect', { width: view.w, height: H, rx: 12, class: 'w-pin-board' }),
    s('text', { x: view.w / 2, y: 20, 'text-anchor': 'middle', class: 'w-pin-name' }, board.name),
    s('text', { x: view.w / 2, y: 36, 'text-anchor': 'middle', class: 'w-t' }, view.note),
    view.heads.map(([x, t]) => s('text', { x, y: 54, 'text-anchor': 'middle', class: 'w-t' }, t)),
    board.places.map((p, i) => {
      const x = view.x[p.col], y = HEAD + 6 + p.row * STEP, tag = view.tag[p.col], pin = board.pins[p.id];
      const text = kind === 'nucleo' && pin.ard && pin.ard !== 'AREF' ? `${pin.ard} ${p.id}` : label(p.id);
      return s('g', { 'data-i': i, class: `w-pin w-pin-${pin.level}`, role: 'button', 'aria-label': `${p.at}: ${p.id}${pin.ard ? `, ${pin.ard}` : ''}. ${LEVEL[pin.level][1]}`, onclick: () => pick(p, true) },
        s('rect', { x: x - 9, y: y - STEP / 2, width: 18, height: STEP, fill: 'transparent' }),
        tag && s('rect', { x: tag[1] === 'end' ? tag[0] - 62 : tag[0], y: y - STEP / 2, width: 62, height: STEP, fill: 'transparent' }),
        s('rect', { x: x - 5.5, y: y - 5.5, width: 11, height: 11, rx: 3, class: 'w-pin-dot' }),
        tag && s('text', { x: tag[0], y: y + 4, 'text-anchor': tag[1] }, text));
    })));
    show();
  };

  const chips = h('div', { class: 'w-chips', role: 'group', 'aria-label': 'Подсветить выводы' }, Object.keys(groups).map((g) => h('button', { type: 'button', class: 'w-btn', 'aria-pressed': 'false', onclick: () => {
    group = group === g ? '' : g; query = ''; search.value = ''; mark(); show();
  } }, g)));
  const mark = () => { for (const b of chips.children) { const on = b.textContent === group; b.classList.toggle('w-chip-on', on); b.setAttribute('aria-pressed', on); } };
  const search = h('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: kind === 'esp32' ? 'GPIO8, ADC1…' : 'PB8, D15, USART1…', oninput: () => {
    query = search.value.trim().toUpperCase(); group = ''; mark();
    const ids = query ? board.places.filter((p) => match(p.id)) : [];
    const exact = ids.find((p) => [p.id, board.pins[p.id].ard, p.at].some((n) => n?.toUpperCase() === query));
    if (exact ?? ids[0]) cur = exact ?? ids[0];
    show();
  } });
  const choice = (text, list, on) => { const sel = h('select', { onchange: on }, list.map(([v, t]) => h('option', { value: v }, t))); return [sel, h('label', { class: 'w-field' }, text, sel)]; };
  const fields = [h('label', { class: 'w-field' }, 'Найти вывод', search)];
  if (kind === 'esp32') {
    const swap = () => { board = espBoard(ver.value, mod.value); cur = board.places.find((p) => p.at === cur.at); draw(); };
    const [ver, verField] = choice('Версия платы (на обороте)', ESP_BOARDS, swap), [mod, modField] = choice('Модуль (на крышке)', ESP_MODULES, swap);
    fields.push(verField, modField);
  }
  draw();
  el.replaceChildren(h('div', { class: 'w' }, h('div', { class: 'w-fields' }, fields), chips, found, h('div', { class: 'w-pin-cols' }, holder, panel)));
}

export const widgets = {
  'pins-nucleo': { title: 'Выводы Nucleo-F446RE', about: 'Нажмите на контакт: имя, функции, терпит ли 5 В, свободен ли. Кнопки подсвечивают все выводы с нужной функцией.', mount: (el) => mount(el, 'nucleo') },
  'pins-esp32': { title: 'Выводы ESP32-S3-DevKitC-1', about: 'Нажмите на контакт: что на нём занято и можно ли его брать. Выберите свою версию платы и модуль: от них зависит, какие выводы свободны.', mount: (el) => mount(el, 'esp32') },
};
