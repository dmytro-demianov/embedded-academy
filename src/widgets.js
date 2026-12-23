// Интерактивы уроков. Чистый JS: calc — расчёты без DOM (проверяет scripts/check-widgets.mjs), widgets — интерфейс.

// ───────────── расчёты ─────────────
const E24 = [1, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2, 2.2, 2.4, 2.7, 3, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1];
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const maskOf = (width) => (width >= 32 ? 0xffffffff : (1 << width) - 1) >>> 0;

export const TYPES = {
  uint8_t: 1, uint16_t: 2, uint32_t: 4, uint64_t: 8, float: 4, double: 8, 'void *': 4,
};

export const CRCS = {
  'CRC-8': { width: 8, poly: 0x07, init: 0, xorout: 0 },
  'CRC-16/CCITT-FALSE': { width: 16, poly: 0x1021, init: 0xffff, xorout: 0 },
  'CRC-16/MODBUS': { width: 16, poly: 0xa001, init: 0xffff, xorout: 0, reflected: true },
  'CRC-32': { width: 32, poly: 0xedb88320, init: 0xffffffff, xorout: 0xffffffff, reflected: true },
};

export const calc = {
  /** Номиналы ряда E24 от min до max. */
  e24(min, max) {
    const out = [];
    for (let d = Math.floor(Math.log10(min)); d <= Math.log10(max); d++) {
      for (const m of E24) {
        const x = Number((m * 10 ** d).toPrecision(2));
        if (x >= min * 0.999 && x <= max * 1.001) out.push(x);
      }
    }
    return out;
  },
  ledCurrent: (u, vf, r) => Math.max(0, (u - vf) / r),
  divider: (vin, r1, r2) => (vin * r2) / (r1 + r2),
  adc: (v, vref, bits) => clamp(Math.floor((v / vref) * 2 ** bits), 0, 2 ** bits - 1),
  rcCharge: (u, t, tau) => u * (1 - Math.exp(-t / tau)),
  rcDischarge: (u, t, tau) => u * Math.exp(-t / tau),

  timerFreq: (clk, psc, arr) => clk / ((psc + 1) * (arr + 1)),
  /** Пара 16-битных PSC/ARR с наименьшей ошибкой; при равенстве — с наибольшим ARR. */
  timerFit(clk, target) {
    let best = null;
    for (let psc = 0; psc < 65536; psc++) {
      const n = Math.round(clk / target / (psc + 1));
      if (n > 65536) continue;
      if (n < 2) break;
      const err = Math.abs(calc.timerFreq(clk, psc, n - 1) / target - 1);
      if (!best || err < best.err - 1e-12) best = { psc, arr: n - 1, err };
      if (best.err < 1e-12) break;
    }
    return best;
  },
  pwm(duty, arr) {
    const ccr = Math.round((duty / 100) * (arr + 1));
    return { ccr, duty: (ccr / (arr + 1)) * 100 };
  },

  /** Делитель USART при OVER8 = 0: BRR = f / скорость, округлённый до целого. */
  uartBrr(clk, baud) {
    const brr = Math.round(clk / baud);
    return { brr, actual: clk / brr, err: (clk / brr / baud - 1) * 100 };
  },
  /** Кадр как уровни линии. fmt — «8N1», «8E1», «8O1», «8N2». */
  uartFrame(byte, fmt) {
    const data = Array.from({ length: 8 }, (_, i) => (byte >> i) & 1);
    const ones = data.reduce((a, b) => a + b, 0);
    const bits = [['Ст', 0], ...data.map((b, i) => ['D' + i, b])];
    if (fmt[1] !== 'N') bits.push(['P', fmt[1] === 'E' ? ones & 1 : (ones & 1) ^ 1]);
    for (let i = 0; i < +fmt[2]; i++) bits.push(['Сп', 1]);
    return bits.map(([name, level]) => ({ name, level }));
  },
  /** Приёмник, чьи часы спешат на err %. Байты идут подряд, поэтому за кадром — снова этот же кадр. */
  uartReceive(frame, err) {
    const samples = frame.map((_, k) => {
      const pos = (k + 0.5) / (1 + err / 100);
      return { pos, ok: Math.floor(pos) === k, level: frame[Math.floor(pos) % frame.length].level };
    });
    const byte = samples.slice(1, 9).reduce((a, s, i) => a | (s.level << i), 0);
    const framing = samples.some((s, k) => frame[k].name === 'Сп' && !s.level);
    const p = frame.findIndex((b) => b.name === 'P');
    const ones = (list) => list.reduce((a, s) => a + s.level, 0) & 1;
    const parity = p > 0 && ones(samples.slice(1, 10)) !== ones(frame.slice(1, 10));
    return { samples, byte, framing, parity };
  },

  i2c({ addr, reg, data, read, present }) {
    const w = { k: 'ADDR+W', byte: addr << 1, ack: present };
    if (!present) return [{ k: 'S' }, w, { k: 'P' }];
    const head = [{ k: 'S' }, w, { k: 'REG', byte: reg, ack: true }];
    return read
      ? [...head, { k: 'Sr' }, { k: 'ADDR+R', byte: (addr << 1) | 1, ack: true }, { k: 'DATA', byte: data, ack: false }, { k: 'P' }]
      : [...head, { k: 'DATA', byte: data, ack: true }, { k: 'P' }];
  },

  /** Время — в половинах периода SCK: фронты в 1…16. */
  spi(byte, mode) {
    const cpol = mode >> 1, cpha = mode & 1;
    const sck = Array.from({ length: 18 }, (_, t) => (t >= 1 && t <= 16 && t % 2 ? 1 - cpol : cpol));
    const bits = Array.from({ length: 8 }, (_, i) => (byte >> (7 - i)) & 1);
    const samples = bits.map((_, i) => 2 * i + 1 + cpha);
    return { cpol, cpha, sck, bits, start: cpha, samples, edge: cpol === cpha ? 'rise' : 'fall' };
  },
  spiMatch(master, slave) {
    if (master === slave) return 'ok';
    return calc.spi(0, master).edge === calc.spi(0, slave).edge ? 'idle' : 'race';
  },

  /** Арбитраж по 11-битным ID. lostAt[i] — индекс бита, на котором узел проиграл, или null. */
  can(ids) {
    const lostAt = ids.map(() => null);
    const steps = [];
    for (let b = 0; b < 11; b++) {
      const sent = ids.map((id, i) => (lostAt[i] === null ? (id >> (10 - b)) & 1 : null));
      const bus = sent.includes(0) ? 0 : 1;
      sent.forEach((x, i) => { if (x === 1 && bus === 0) lostAt[i] = b; });
      steps.push({ sent, bus });
    }
    return { steps, lostAt, winners: ids.map((_, i) => i).filter((i) => lostAt[i] === null) };
  },

  /** Раскладка по ARM EABI: выравнивание базового типа равно его размеру. */
  layout(types, packed = false) {
    let off = 0, align = 1;
    const bytes = [];
    const fields = types.map((t, i) => {
      const size = TYPES[t], a = packed ? 1 : size;
      align = Math.max(align, a);
      while (off % a) { bytes.push(-1); off++; }
      const f = { off, size };
      for (let k = 0; k < size; k++) bytes.push(i);
      off += size;
      return f;
    });
    while (off % align) { bytes.push(-1); off++; }
    return { fields, size: off, align, bytes, pad: bytes.filter((b) => b < 0).length };
  },

  toBytes(value, size, order) {
    const le = Array.from({ length: size }, (_, i) => (value >>> (8 * i)) & 0xff);
    return order === 'le' ? le : le.reverse();
  },
  fromBytes(bytes, order) {
    return (order === 'le' ? [...bytes].reverse() : bytes).reduce((a, b) => a * 256 + b, 0);
  },

  /** Кольцевой буфер с одной пустой ячейкой: head === tail — пусто, head + 1 === tail — полно. */
  ring: (n) => ({ data: Array(n).fill(null), head: 0, tail: 0, lost: 0 }),
  ringCount: (r) => (r.head - r.tail + r.data.length) % r.data.length,
  ringPut(r, x, overwrite) {
    const n = r.data.length, next = (r.head + 1) % n;
    if (next === r.tail) {
      r.lost++;
      if (!overwrite) return false;
      r.tail = (r.tail + 1) % n;
    }
    r.data[r.head] = x;
    r.head = next;
    return true;
  },
  ringGet(r) {
    if (r.head === r.tail) return null;
    const x = r.data[r.tail];
    r.tail = (r.tail + 1) % r.data.length;
    return x;
  },

  /** Новое состояние принимается после n одинаковых опросов подряд. */
  debounce(samples, n) {
    let state = 0, cnt = 0;
    return samples.map((s) => {
      cnt = s === state ? 0 : cnt + 1;
      if (cnt >= n) { state = s; cnt = 0; }
      return state;
    });
  },
  rises: (a) => a.filter((x, i) => x && !(a[i - 1] ?? 0)).length,

  /** Планировщик с вытеснением: L держит мьютекс, H его ждёт, M к нему отношения не имеет. */
  sched(crit, mlen, inherit) {
    const mk = (prio, at, plan) => ({ prio, at, plan, pc: 0, log: [], end: null });
    const c = (n) => Array(n).fill('crit'), r = (n) => Array(n).fill('run');
    const H = mk(3, 3, [...r(1), ...c(2), ...r(1)]);
    const M = mk(2, 4, r(mlen));
    const L = mk(1, 0, [...r(1), ...c(crit), ...r(1)]);
    const all = [H, M, L];
    let owner = null;
    for (let t = 0; t < 60 && all.some((x) => x.pc < x.plan.length); t++) {
      const live = all.filter((x) => x.at <= t && x.pc < x.plan.length);
      const blocked = (x) => x.plan[x.pc] === 'crit' && owner && owner !== x;
      const waiting = live.filter(blocked);
      const prio = (x) => (inherit && x === owner ? Math.max(x.prio, ...waiting.map((w) => w.prio)) : x.prio);
      const run = live.filter((x) => !blocked(x)).sort((a, b) => prio(b) - prio(a))[0];
      for (const x of all) {
        x.log.push(x === run ? x.plan[x.pc] : waiting.includes(x) ? 'wait' : live.includes(x) ? 'ready' : 'off');
      }
      if (!run) continue;
      if (run.plan[run.pc] === 'crit') owner = run;
      run.pc++;
      if (owner === run && run.plan[run.pc] !== 'crit') owner = null;
      if (run.pc === run.plan.length) run.end = t + 1;
    }
    return { H, M, L, response: H.end - H.at };
  },

  /** Токи в мА, время в секундах, ёмкость в мА·ч, саморазряд в % за год. */
  battery({ cap, active, ta, period, sleep, usable = 100, self = 0 }) {
    const on = Math.min(ta, period);
    const parts = [(active * on) / period, (sleep * (period - on)) / period, (cap * self) / 100 / 8760];
    const avg = parts[0] + parts[1] + parts[2];
    return { avg, parts, hours: (cap * usable) / 100 / avg };
  },

  /** Мотор: инерция 1 с, отставание привода 0,4 с; 100 % выхода без нагрузки дают 200 об/с. */
  pid({ kp, ki, kd, antiwindup = true, load = 0, target = 60, dt = 0.01, time = 12 }) {
    const y = [], u = [];
    let v = 0, drive = 0, integral = 0, prev = 0;
    for (let i = 0; i <= time / dt; i++) {
      const t = i * dt, e = target - v;
      const raw = kp * e + integral + ki * e * dt - (kd * (v - prev)) / dt;
      const out = clamp(raw, 0, 100);
      // Упёрлись в предел — не копим ошибку, которая тянет ещё дальше за него.
      if (!antiwindup || raw === out || Math.sign(e) !== Math.sign(raw - out)) integral += ki * e * dt;
      prev = v;
      y.push([t, v]);
      u.push([t, out]);
      drive += ((out - drive) * dt) / 0.4;
      v += (2 * (drive - (t >= time / 2 ? load : 0)) - v) * dt;
    }
    const half = y.slice(0, Math.floor(y.length / 2)), last = half.slice(-100).map((p) => p[1]);
    const swing = Math.max(...last) - Math.min(...last);
    let settled = half.findLastIndex((p) => Math.abs(p[1] - target) > target * 0.05) + 1;
    return {
      y, u, swing,
      overshoot: Math.max(0, (Math.max(...half.map((p) => p[1])) / target - 1) * 100),
      settle: settled < half.length ? half[settled][0] : null,
      error: target - last.reduce((a, b) => a + b, 0) / last.length,
      saturated: u.filter((p) => p[1] === 0 || p[1] === 100).length * dt,
    };
  },

  sma: (x, n) => x.map((_, i) => { const w = x.slice(Math.max(0, i - n + 1), i + 1); return w.reduce((a, b) => a + b, 0) / w.length; }),
  ema(x, a) { let y = x[0]; return x.map((v) => (y += a * (v - y))); },
  median: (x, n) => x.map((_, i) => { const w = x.slice(Math.max(0, i - n + 1), i + 1).sort((a, b) => a - b); return w[w.length >> 1]; }),
  rms: (a, b) => Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0) / a.length),

  /** Потери в свободном пространстве, дБ. */
  fspl: (km, mhz) => 20 * Math.log10(km) + 20 * Math.log10(mhz) + 32.44,

  /** Побитовый CRC: каждый шаг — один сдвиг регистра. */
  crc(bytes, name) {
    const { width, poly, init, xorout, reflected } = CRCS[name];
    const mask = maskOf(width), steps = [];
    let reg = init;
    bytes.forEach((byte, i) => {
      reg = (reg ^ (reflected ? byte : byte << (width - 8))) >>> 0;
      for (let bit = 0; bit < 8; bit++) {
        const before = reg;
        const out = reflected ? reg & 1 : (reg >>> (width - 1)) & 1;
        reg = ((reflected ? reg >>> 1 : reg << 1) & mask) >>> 0;
        if (out) reg = (reg ^ poly) >>> 0;
        steps.push({ i, bit, before, out, after: reg });
      }
    });
    return { steps, crc: (reg ^ xorout) >>> 0 };
  },

  /** Операция над 32-битным регистром: C-выражение, новое значение, затронутые биты. */
  bits(reg, op, pos, width, val) {
    const m = maskOf(width), hexm = `0x${m.toString(16).toUpperCase()}u`;
    const one = (1 << pos) >>> 0, field = (m << pos) >>> 0;
    const v = (val & m) >>> 0;
    return {
      set: () => ({ code: `REG |= (1u << ${pos});`, next: (reg | one) >>> 0, mask: one }),
      clear: () => ({ code: `REG &= ~(1u << ${pos});`, next: (reg & ~one) >>> 0, mask: one }),
      toggle: () => ({ code: `REG ^= (1u << ${pos});`, next: (reg ^ one) >>> 0, mask: one }),
      test: () => ({ code: `if (REG & (1u << ${pos})) { … }`, next: reg, mask: one, result: (reg >>> pos) & 1 }),
      read: () => ({ code: `(REG >> ${pos}) & ${hexm}`, next: reg, mask: field, result: ((reg >>> pos) & m) >>> 0 }),
      write: () => ({
        code: `REG = (REG & ~(${hexm} << ${pos}))\n    | (0x${v.toString(16).toUpperCase()}u << ${pos});`,
        next: ((reg & ~field) | (v << pos)) >>> 0, mask: field,
      }),
    }[op]();
  },
};

// ───────────── вывод чисел ─────────────
const fmt = (x, digits = 2) => x.toLocaleString('ru-RU', { maximumFractionDigits: digits }).replace('-', '−');
const sig = (x, n = 3) => x.toLocaleString('ru-RU', { maximumSignificantDigits: n }).replace('-', '−');
const hex = (x, bits) => '0x' + (x >>> 0).toString(16).toUpperCase().padStart(bits / 4, '0');
const SI = [[1e9, 'Г'], [1e6, 'М'], [1e3, 'к'], [1, ''], [1e-3, 'м'], [1e-6, 'мк'], [1e-9, 'н'], [1e-12, 'п']];
const si = (x, unit, n = 3) => {
  if (!x) return `0 ${unit}`;
  const a = Number(Math.abs(x).toPrecision(n));
  const [k, p] = SI.find(([m]) => a >= m * 0.9999) ?? SI.at(-1);
  return `${sig(x / k, n)} ${p}${unit}`;
};
const span = (sec) => {
  if (sec < 60) return si(sec, 'с');
  if (sec < 3600) return `${sig(sec / 60)} мин`;
  if (sec < 86400) return `${sig(sec / 3600)} ч`;
  if (sec < 86400 * 60) return `${sig(sec / 86400)} сут`;
  return sec < 86400 * 730 ? `${sig(sec / 86400 / 30.4)} мес` : `${sig(sec / 86400 / 365)} г.`;
};
const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// ───────────── DOM ─────────────
const put = (node, attrs, kids) => {
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
  return node;
};
const h = (tag, attrs, ...kids) => put(document.createElement(tag), attrs, kids);
const s = (tag, attrs, ...kids) => put(document.createElementNS('http://www.w3.org/2000/svg', tag), attrs, kids);
const svg = (w, ht, label, ...kids) => s('svg', { width: w, height: ht, viewBox: `0 0 ${w} ${ht}`, role: 'img', 'aria-label': label, class: 'w-svg' }, ...kids);
const text = (x, y, str, cls = 'w-t', anchor = 'middle') => s('text', { x, y, class: cls, 'text-anchor': anchor }, String(str));
const line = (x1, y1, x2, y2, cls) => s('line', { x1, y1, x2, y2, class: cls });
const path = (d, cls) => s('path', { d, class: cls });
const rect = (x, y, width, height, cls) => s('rect', { x, y, width: Math.max(0, width), height, class: cls });
/** Цифровой сигнал: по одному уровню на шаг dx. */
const trace = (levels, x, dx, top, ht, cls) =>
  path('M' + levels.map((l, i) => { const y = l ? top : top + ht; return `${x + i * dx} ${y}L${x + (i + 1) * dx} ${y}`; }).join('L'), cls);
/** Светодиод: level — яркость 0…1, blink — [доля горения, период в мс]. */
const lamp = (x, y, level, blink) => {
  const on = s('circle', { cx: x, cy: y, r: 13, class: 'w-glow', opacity: level });
  if (blink) {
    on.animate([{ opacity: 1, easing: 'steps(1, end)' }, { opacity: 0, offset: blink[0] }, { opacity: 0 }], { duration: blink[1], iterations: Infinity });
  }
  return s('g', null,
    blink ? null : s('circle', { cx: x, cy: y, r: 22, class: 'w-glow', opacity: level * 0.35 }),
    s('circle', { cx: x, cy: y, r: 13, class: 'w-lamp-off' }), on);
};

const stats = (...items) => h('dl', { class: 'w-stats' }, items.map(([k, v, kind]) =>
  h('div', { class: kind ? `w-is-${kind}` : undefined }, h('dt', null, k), h('dd', null, v))));
const code = (str) => h('pre', { class: 'w-code' }, h('code', null, str));
const p = (...kids) => h('p', { class: 'w-p' }, ...kids);
const legend = (...items) => h('div', { class: 'w-legend' }, items.map(([cls, label]) =>
  h('span', null, s('svg', { width: 24, height: 12, 'aria-hidden': 'true' },
    cls.startsWith('w-fill') ? rect(2, 1, 20, 10, cls) : line(1, 6, 23, 6, cls)), label)));
const btn = (label, onclick, { class: cls = '', ...attrs } = {}) => h('button', { type: 'button', class: `w-btn ${cls}`, ...attrs, onclick }, label);

const ticks = (lo, hi, n) => {
  const raw = (hi - lo) / n, k = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * k).find((x) => x >= raw);
  const out = [];
  for (let x = Math.ceil(lo / step) * step; x <= hi + step * 1e-6; x += step) out.push(Number(x.toPrecision(8)));
  return out;
};
/** График: series — [{ pts: [[x, y]…], cls }], marks — функция (X, Y) → узлы поверх. */
const plot = (W, H, { x: [x0, x1], y: [y0, y1], label, xunit = '', yunit = '', series, marks }) => {
  const L = 38, R = 10, T = 18, B = 22;
  const X = (v) => L + ((v - x0) / (x1 - x0)) * (W - L - R);
  const Y = (v) => T + (1 - (clamp(v, y0, y1) - y0) / (y1 - y0)) * (H - T - B);
  return svg(W, H, label,
    ticks(y0, y1, 4).map((v) => [line(L, Y(v), W - R, Y(v), 'w-grid'), text(L - 5, Y(v) + 4, fmt(v), 'w-t', 'end')]),
    ticks(x0, x1, W < 450 ? 4 : 8).map((v) => (X(v) > W - 40 && xunit ? null : text(X(v), H - 6, fmt(v)))),
    text(L - 5, 11, yunit, 'w-t', 'end'), text(W - 2, H - 6, xunit, 'w-t', 'end'),
    series.map(({ pts, cls }) => path('M' + pts.map(([a, b]) => `${X(a).toFixed(1)} ${Y(b).toFixed(1)}`).join('L'), cls)),
    marks?.(X, Y));
};

// ───────────── поля ─────────────
const range = (label, min, max, step, value, show = (v) => fmt(v)) => ({ t: 'range', label, min, max, step, value, show });
/** Ползунок по списку значений: ряд E24, логарифмические шкалы. */
const pick = (label, list, value, show) => ({ t: 'range', label, min: 0, max: list.length - 1, step: 1, list, value, show });
const num = (label, min, max, value) => ({
  t: 'text', label, value, mode: 'numeric', hint: `Целое от ${fmt(min)} до ${fmt(max)}`, show: String,
  parse: (r) => (/^\d+$/.test(r.trim()) && +r >= min && +r <= max ? +r : undefined),
});
const hexf = (label, bits, value) => ({
  t: 'text', label, value, hint: `Hex, до ${hex(maskOf(bits), bits & ~3)}`, show: (v) => hex(v, Math.ceil(bits / 4) * 4),
  parse: (r) => (/^\s*(0x)?[0-9a-f]{1,8}\s*$/i.test(r) && parseInt(r, 16) <= maskOf(bits) ? parseInt(r, 16) : undefined),
});
const str = (label, value, max, hint, ok = () => true) => ({ t: 'text', label, value, hint, max, show: String, parse: (r) => (r.length <= max && ok(r) ? r : undefined) });
const sel = (label, options, value) => ({ t: 'select', label, options, value });
const check = (label, value) => ({ t: 'check', label, value });

/**
 * Собирает интерактив: поля → состояние v → draw(v, ui) возвращает узлы.
 * ui.say(вид, текст) — вывод словами; ui.set({поле: значение}) — изменить поля из кода.
 */
const app = (el, fields, draw, actions = []) => {
  const v = {}, sync = {}, box = {};
  const note = h('p', { class: 'w-note', role: 'status' });
  const out = h('div', { class: 'w-out' });
  const ui = {
    el, W: Math.floor(el.clientWidth) || 600,
    say(kind, msg) { note.className = `w-note w-note-${kind}`; if (note.textContent !== msg) note.textContent = msg; },
    show(name, on) { box[name].hidden = !on; },
    set(patch) { for (const k in patch) { v[k] = patch[k]; sync[k]?.(); } ui.redraw(); },
    redraw() {
      const k = out.contains(document.activeElement) && document.activeElement.dataset.k;
      out.replaceChildren(...[draw(v, ui)].flat(9).filter(Boolean));
      if (k) out.querySelector(`[data-k="${k}"]`)?.focus();
    },
  };

  const controls = Object.entries(fields).map(([name, f]) => {
    v[name] = f.value;
    if (f.t === 'check') {
      const i = h('input', { type: 'checkbox', onchange: () => { v[name] = i.checked; ui.redraw(); } });
      sync[name] = () => { i.checked = v[name]; };
      box[name] = h('label', { class: 'w-field w-check' }, i, h('span', null, f.label));
    } else if (f.t === 'select') {
      const i = h('select', { onchange: () => { v[name] = f.options[i.selectedIndex][0]; ui.redraw(); } },
        f.options.map(([, label]) => h('option', null, label)));
      sync[name] = () => { i.selectedIndex = f.options.findIndex(([x]) => x === v[name]); };
      box[name] = h('label', { class: 'w-field' }, h('span', null, f.label), i);
    } else if (f.t === 'range') {
      const val = h('output', { class: 'w-val' });
      const label = () => { val.textContent = f.show(v[name]); i.setAttribute('aria-valuetext', val.textContent); };
      const i = h('input', { type: 'range', min: f.min, max: f.max, step: f.step,
        oninput: () => { v[name] = f.list ? f.list[+i.value] : +i.value; label(); ui.redraw(); } });
      sync[name] = () => {
        i.value = f.list ? f.list.reduce((b, x, k) => (Math.abs(x - v[name]) < Math.abs(f.list[b] - v[name]) ? k : b), 0) : v[name];
        label();
      };
      box[name] = h('label', { class: 'w-field' }, h('span', { class: 'w-cap' }, h('span', null, f.label), val), i);
    } else {
      const hint = h('small', { class: 'w-hint', hidden: true }, f.hint);
      const i = h('input', { type: 'text', inputmode: f.mode, maxlength: f.max, autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off',
        oninput: () => {
          const x = f.parse(i.value);
          hint.hidden = x !== undefined;
          i.setAttribute('aria-invalid', String(x === undefined));
          if (x !== undefined) { v[name] = x; ui.redraw(); }
        },
        onblur: () => sync[name]() });
      sync[name] = () => { i.value = f.show(v[name]); hint.hidden = true; i.removeAttribute('aria-invalid'); };
      box[name] = h('label', { class: 'w-field' }, h('span', null, f.label), i, hint);
    }
    sync[name]();
    return box[name];
  });

  el.classList.add('w');
  el.replaceChildren(
    h('div', { class: 'w-fields' }, controls),
    ...(actions.length ? [h('div', { class: 'w-actions' }, actions.map(([label, fn]) => btn(label, () => fn(ui, v))))] : []),
    out, note);
  ui.redraw();
  // SVG рисуется в реальных пикселях: подписи не мельчают на узком экране.
  new ResizeObserver(([e]) => {
    const W = Math.floor(e.contentRect.width);
    if (W && W !== ui.W) { ui.W = W; ui.redraw(); }
  }).observe(el);
  return ui;
};

const volts = (x) => `${fmt(x)} В`;
const ohms = (x) => si(x, 'Ом');
const secs = (x) => si(x, 'с');

// ───────────── интерактивы ─────────────
export const widgets = {
  bits: {
    title: 'Регистр по битам',
    about: 'Щёлкайте по битам или выберите операцию и примените её: видно, какие биты она задевает и как это пишется на C.',
    mount(el) {
      app(el, {
        reg: hexf('Регистр REG', 32, 0xa8000000),
        op: sel('Операция', [['set', 'Установить бит'], ['clear', 'Сбросить бит'], ['toggle', 'Переключить бит'], ['test', 'Проверить бит'], ['write', 'Записать поле'], ['read', 'Прочитать поле']], 'set'),
        pos: range('Номер младшего бита', 0, 31, 1, 5),
        width: range('Ширина поля, бит', 1, 8, 1, 2),
        val: range('Значение поля', 0, 255, 1, 1, (x) => `${x} (${hex(x, 8)})`),
      }, (v, ui) => {
        const field = v.op === 'write' || v.op === 'read';
        ui.show('width', field);
        ui.show('val', v.op === 'write');
        const width = Math.min(v.width, 32 - v.pos);
        const r = calc.bits(v.reg, v.op, v.pos, width, v.val);
        const cols = ui.W >= 520 ? 16 : 8;
        const cell = (i) => {
          const b = (v.reg >>> i) & 1, hit = (r.mask >>> i) & 1;
          return btn([h('small', null, i), h('b', null, b)], () => ui.set({ reg: (v.reg ^ (1 << i)) >>> 0 }), {
            class: `w-bit${b ? ' w-bit-on' : ''}${hit ? ' w-bit-hit' : ''}`, 'data-k': `b${i}`, 'aria-pressed': String(!!b), 'aria-label': `Бит ${i}`,
          });
        };
        if (v.op === 'write' && v.val > maskOf(width)) ui.say('warn', `Значение ${v.val} не помещается в ${width} бит: старшие биты отрезаны, запишется ${v.val & maskOf(width)}.`);
        else if (v.op === 'test') ui.say('info', `Бит ${v.pos} ${r.result ? 'установлен: условие истинно' : 'сброшен: условие ложно'}. Регистр не меняется.`);
        else if (v.op === 'read') ui.say('info', `В поле сейчас ${r.result} (${hex(r.result, 8)}). Регистр не меняется.`);
        else ui.say('info', r.next === v.reg ? 'Регистр уже в нужном состоянии — операция ничего не изменит.' : 'Меняются только обведённые биты, остальные сохраняются. Нажмите «Применить».');
        return [
          h('div', { class: 'w-bits', style: `grid-template-columns:repeat(${cols},1fr)` }, Array.from({ length: 32 }, (_, i) => cell(31 - i))),
          code(r.code),
          stats(['Сейчас', hex(v.reg, 32)], ['После операции', hex(r.next, 32), r.next === v.reg ? '' : 'ok']),
        ];
      }, [
        ['Применить', (u, v) => u.set({ reg: calc.bits(v.reg, v.op, v.pos, Math.min(v.width, 32 - v.pos), v.val).next })],
        ['Пример: PA5 на выход в MODER', (u) => u.set({ reg: 0xa8000000, op: 'write', pos: 10, width: 2, val: 1 })],
        ['Обнулить', (u) => u.set({ reg: 0 })],
      ]);
    },
  },

  ohm: {
    title: 'Закон Ома',
    about: 'Меняйте резистор и напряжение: ток растёт, светодиод ярче, а ниже прямого напряжения не горит совсем.',
    mount(el) {
      app(el, {
        u: range('Питание', 1.8, 12, 0.1, 3.3, volts),
        vf: sel('Нагрузка', [[2, 'Красный светодиод, ≈2,0 В'], [3, 'Синий или белый, ≈3,0 В'], [0, 'Только резистор']], 2),
        r: pick('Резистор (ряд E24)', calc.e24(10, 100e3), 330, ohms),
      }, (v, ui) => {
        const i = calc.ledCurrent(v.u, v.vf, v.r), ma = i * 1000, pw = i * i * v.r;
        const x = (ui.W - 290) / 2, max = 40;
        if (!i) ui.say('warn', `${volts(v.u)} не больше прямого напряжения ${volts(v.vf)}: тока нет, светодиод не горит.`);
        else if (pw > 0.25) ui.say('bad', `На резисторе ${si(pw, 'Вт')} — обычный резистор на 0,25 Вт перегреется.`);
        else if (ma > 20) ui.say('bad', `${fmt(ma, 1)} мА — больше 20 мА: это уже предел обычного светодиода, а выводу микроконтроллера так много отдавать нельзя.`);
        else if (ma > 8) ui.say('warn', `${fmt(ma, 1)} мА: светодиод выдержит, но для вывода STM32 это много. Возьмите резистор больше.`);
        else ui.say('ok', ma < 0.5 ? 'Ток безопасный, но свечение будет едва заметным.' : 'Ток безопасный и для светодиода, и для вывода микроконтроллера.');
        const bar = (m) => 10 + (Math.min(m, max) / max) * (ui.W - 20);
        return [
          svg(ui.W, 150, `Схема: ток ${fmt(ma, 1)} миллиампер`,
            path(`M${x + 40} 60V30H${x + 95}M${x + 175} 30H${x + 250}V62M${x + 250} 88V125H${x + 40}V80`, 'w-wire'),
            line(x + 25, 60, x + 55, 60, 'w-wire'), line(x + 32, 80, x + 48, 80, 'w-wire w-thick'),
            text(x + 20, 75, volts(v.u), 'w-tt', 'end'), text(x + 60, 57, '+', 'w-tt', 'start'),
            rect(x + 95, 20, 80, 20, 'w-part'), text(x + 135, 34, ohms(v.r), 'w-tt'),
            text(x + 135, 57, `падает ${volts(i * v.r)}`),
            v.vf ? lamp(x + 250, 75, clamp(Math.sqrt(ma / 20), 0, 1)) : line(x + 250, 62, x + 250, 88, 'w-wire'),
            v.vf ? text(x + 222, 80, volts(Math.min(v.vf, v.u)), 'w-t', 'end') : null,
            i ? path(`M${x + 130} 119l10 6l-10 6z`, 'w-fill-a') : null,
            text(x + 135, 146, `I = ${si(i, 'А')}`, 'w-tt')),
          svg(ui.W, 44, 'Шкала тока от 0 до 40 мА',
            rect(10, 6, bar(8) - 10, 12, 'w-fill-ok'), rect(bar(8), 6, bar(20) - bar(8), 12, 'w-fill-warn'), rect(bar(20), 6, bar(max) - bar(20), 12, 'w-fill-bad'),
            path(`M${bar(ma)} 2V22`, 'w-needle'),
            [0, 8, 20, 40].map((m) => text(bar(m), 38, m === 40 ? '40 мА' : m, 'w-t', m === 0 ? 'start' : m === 40 ? 'end' : 'middle'))),
          stats(['Ток', si(i, 'А')], ['Мощность резистора', si(pw, 'Вт'), pw > 0.25 ? 'bad' : ''],
            ['Расчёт', `(${fmt(v.u)} − ${fmt(v.vf)}) / ${fmt(v.r)}`]),
        ];
      }, [['Подобрать резистор на 5 мА', (u, v) => {
        const need = (v.u - v.vf) / 0.005;
        if (need > 0) u.set({ r: calc.e24(10, 100e3).find((r) => r >= need) });
      }]]);
    },
  },

  divider: {
    title: 'Делитель напряжения и АЦП',
    about: 'Поднимайте входное напряжение и смотрите, когда середина делителя выйдет за опорное и код АЦП упрётся в максимум.',
    mount(el) {
      app(el, {
        vin: range('Вход Uвх', 0, 24, 0.1, 9, volts),
        r1: pick('R1 (верхний)', calc.e24(100, 1e6), 30e3, ohms),
        r2: pick('R2 (нижний)', calc.e24(100, 1e6), 10e3, ohms),
        bits: sel('Разрядность АЦП', [[8, '8 бит'], [10, '10 бит'], [12, '12 бит']], 12),
      }, (v, ui) => {
        const VREF = 3.3, out = calc.divider(v.vin, v.r1, v.r2), top = 2 ** v.bits - 1, adc = calc.adc(out, VREF, v.bits);
        const maxIn = (VREF * (v.r1 + v.r2)) / v.r2;
        const x = Math.max(66, ui.W / 2 - 110), level = (u) => 140 - clamp(u / 5, 0, 1) * 120, gx = x + 175;
        if (out > VREF + 0.3) ui.say('bad', `На выводе ${volts(out)} — выше питания 3,3 В. Код упёрся в ${top}, а вход микроконтроллера можно сжечь.`);
        else if (out >= VREF) ui.say('warn', `Выше опорного 3,3 В: код застыл на ${top}, дальше АЦП разницы не видит.`);
        else ui.say('ok', `Этот делитель измеряет до ${volts(maxIn)}. Один шаг кода — ${si((maxIn / 2 ** v.bits), 'В')} на входе.`);
        return [
          svg(ui.W, 164, `Делитель: на выходе ${fmt(out)} вольта`,
            path(`M${x} 12V24M${x} 64V94M${x} 134V150M${x - 12} 150H${x + 12}M${x} 79H${gx - 24}`, 'w-wire'),
            rect(x - 9, 24, 18, 40, 'w-part'), rect(x - 9, 94, 18, 40, 'w-part'),
            s('circle', { cx: x, cy: 79, r: 4, class: 'w-fill-a' }),
            text(x - 14, 48, ohms(v.r1), 'w-t', 'end'), text(x - 14, 118, ohms(v.r2), 'w-t', 'end'),
            text(x + 14, 16, volts(v.vin), 'w-tt', 'start'), text(x + 14, 72, volts(out), 'w-tt', 'start'), text(x + 18, 154, 'GND', 'w-t', 'start'),
            rect(gx - 24, 20, 24, 120, 'w-part'),
            rect(gx - 24, level(out), 24, 140 - level(out), out >= VREF ? 'w-fill-bad' : 'w-fill-a'),
            line(gx - 30, level(VREF), gx + 6, level(VREF), 'w-line w-c'), text(gx + 8, level(VREF) + 4, 'Uоп 3,3', 'w-t', 'start'),
            text(gx - 12, 156, 'АЦП')),
          stats(['Код АЦП', `${adc} из ${top}`, adc === top ? 'bad' : ''], ['Двоичный', adc.toString(2).padStart(v.bits, '0')],
            ['Восстановлено в прошивке', volts((adc * maxIn) / 2 ** v.bits)], ['Ток через делитель', si(v.vin / (v.r1 + v.r2), 'А')]),
        ];
      });
    },
  },

  rc: {
    title: 'Заряд RC-цепи',
    about: 'Запустите время и следите за конденсатором: за одну τ он набирает 63 %, за пять — почти всё.',
    mount(el) {
      let run = 0;
      app(el, {
        r: pick('R', calc.e24(100, 1e6), 10e3, ohms),
        c: pick('C', calc.e24(1e-12, 1e-4).map((x) => Number(x.toPrecision(2))), 1e-7, (x) => si(x, 'Ф')),
        mode: sel('Что происходит', [['up', 'Заряд от 3,3 В'], ['down', 'Разряд на землю']], 'up'),
        k: range('Прошло времени', 0, 5, 0.05, 1, (x) => `${fmt(x)} τ`),
      }, (v, ui) => {
        const tau = v.r * v.c, U = 3.3, f = v.mode === 'up' ? calc.rcCharge : calc.rcDischarge;
        const now = f(U, v.k, 1), pct = (now / U) * 100;
        const pts = Array.from({ length: 101 }, (_, i) => [i / 20, f(U, i / 20, 1)]);
        ui.say('info', `Через ${secs(v.k * tau)} на конденсаторе ${volts(now)}: это ${fmt(pct, 0)} % от 3,3 В. ${v.mode === 'up' ? 'Логическую единицу STM32 увидит только выше ≈2,3 В (0,7 питания).' : 'Логический ноль — ниже ≈1 В (0,3 питания).'}`);
        const cap = 74, W = ui.W - cap;
        return [
          h('div', { class: 'w-row' },
            plot(W, 200, {
              x: [0, 5], y: [0, 3.5], xunit: 'τ', yunit: 'В', label: 'Напряжение на конденсаторе по времени',
              series: [{ pts, cls: 'w-line w-m' }, { pts: pts.filter((q) => q[0] <= v.k).concat([[v.k, now]]), cls: 'w-line w-a w-thick' }],
              marks: (X, Y) => [line(X(1), Y(0), X(1), Y(3.5), 'w-dash'), s('circle', { cx: X(v.k), cy: Y(now), r: 5, class: 'w-fill-a' })],
            }),
            svg(cap, 200, `Конденсатор заполнен на ${fmt(pct, 0)} процентов`,
              rect(20, 18, 40, 160, 'w-part'), rect(20, 178 - 1.6 * pct, 40, 1.6 * pct, 'w-fill-a'), text(40, 194, `${fmt(pct, 0)} %`, 'w-tt'))),
          stats(['τ = R · C', secs(tau)], ['Почти полный, 5τ', secs(5 * tau)], ['Частота среза', si(1 / (2 * Math.PI * tau), 'Гц')]),
        ];
      }, [['Пустить время', (ui) => {
        const me = ++run, t0 = performance.now();
        const tick = (t) => {
          if (me !== run || !ui.el.isConnected) return;
          const k = clamp((t - t0) / 800, 0, 5);
          ui.set({ k });
          if (k < 5) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }]]);
      // Ручное движение ползунка останавливает анимацию.
      el.addEventListener('pointerdown', (e) => { if (e.target.type === 'range') run++; });
      el.addEventListener('keydown', (e) => { if (e.target.type === 'range') run++; });
    },
  },

  timer: {
    title: 'Таймер: PSC и ARR',
    about: 'Подберите PSC и ARR под нужную частоту и проверьте, что будет, если забыть про «плюс один».',
    mount(el) {
      app(el, {
        clk: sel('Частота таймера', [[16e6, '16 МГц (HSI)'], [84e6, '84 МГц'], [90e6, '90 МГц'], [180e6, '180 МГц']], 84e6),
        psc: num('PSC (предделитель)', 0, 65535, 8399),
        arr: num('ARR (предел счёта)', 1, 65535, 9999),
        goal: num('Нужная частота, Гц', 1, 1000000, 1),
      }, (v, ui) => {
        const f = calc.timerFreq(v.clk, v.psc, v.arr), tick = v.clk / (v.psc + 1), err = (f / v.goal - 1) * 100;
        const slip = [[v.psc - 1, v.arr - 1], [v.psc - 1, v.arr], [v.psc, v.arr - 1]]
          .find(([a, b]) => a >= 0 && b > 0 && Math.abs(calc.timerFreq(v.clk, a, b) / v.goal - 1) < 1e-9);
        if (Math.abs(err) < 1e-7) ui.say('ok', `Ровно ${si(v.goal, 'Гц', 7)}. Светодиод переключается на каждом событии, поэтому полный цикл мигания вдвое длиннее.`);
        else if (slip) ui.say('bad', `Забыто «минус один»: делитель равен PSC+1 и ARR+1. Для ${si(v.goal, 'Гц', 7)} нужны PSC = ${slip[0]}, ARR = ${slip[1]}.`);
        else ui.say(Math.abs(err) < 1 ? 'warn' : 'bad', `Отличие от нужных ${si(v.goal, 'Гц', 7)}: ${sig(err)} %.`);
        const box = (x, w, a, b) => [rect(x, 14, w, 44, 'w-part'), text(x + w / 2, 32, a, 'w-t'), text(x + w / 2, 50, b, 'w-tt')];
        const w = (ui.W - 40) / 3, n = 4, dx = (ui.W - 70) / n, slow = f <= 6;
        return [
          svg(ui.W, 70, 'Цепочка деления частоты',
            box(0, w, 'вход', si(v.clk, 'Гц')), text(w + 10, 41, '→', 'w-tt'),
            box(w + 20, w, `÷ ${fmt(v.psc + 1)}`, si(tick, 'Гц')), text(2 * w + 30, 41, '→', 'w-tt'),
            box(2 * w + 40, w, `÷ ${fmt(v.arr + 1)}`, si(f, 'Гц', 4))),
          svg(ui.W, 110, 'Счётчик растёт до ARR и сбрасывается, на сбросе переключается светодиод',
            text(0, 14, `CNT: 0 … ${v.arr}`, 'w-t', 'start'),
            path('M0 72' + Array.from({ length: n }, (_, i) => `L${(i + 1) * dx} 24V72`).join(''), 'w-line w-a'),
            Array.from({ length: n }, (_, i) => [line((i + 1) * dx, 20, (i + 1) * dx, 80, 'w-dash')]),
            text(dx / 2, 92, secs(1 / f)), text(ui.W - 30, 104, slow ? 'LED' : 'LED: слитно', 'w-t', slow ? 'middle' : 'end'),
            // Быстрее трёх вспышек в секунду не мигаем: глаз не увидит, а чувствительным людям вредно.
            lamp(ui.W - 30, 50, slow ? 1 : 0.45, slow && [0.5, 2000 / f])),
          stats(['Событие обновления', si(f, 'Гц', 5)], ['Период', si(1 / f, 'с', 5)], ['Один тик', secs(1 / tick)]),
        ];
      }, [
        ['Подобрать PSC и ARR', (u, v) => { const b = calc.timerFit(v.clk, v.goal); if (b) u.set({ psc: b.psc, arr: b.arr }); }],
        ['Ошибка: без «минус один»', (u) => u.set({ clk: 84e6, psc: 8400, arr: 10000, goal: 1 })],
      ]);
    },
  },

  pwm: {
    title: 'ШИМ и среднее напряжение',
    about: 'Меняйте заполнение — меняется среднее напряжение и яркость; уменьшите ARR — появятся грубые ступеньки.',
    mount(el) {
      app(el, {
        duty: range('Коэффициент заполнения (duty)', 0, 100, 1, 30, (x) => `${x} %`),
        freq: sel('Частота ШИМ', [[1, '1 Гц — видно глазом'], [50, '50 Гц'], [1000, '1 кГц'], [20000, '20 кГц']], 1000),
        arr: sel('ARR (число ступеней)', [[3, '3 → 4 ступени'], [9, '9 → 10 ступеней'], [99, '99 → 100 ступеней'], [999, '999 → 1000 ступеней'], [9999, '9999 → 10 000 ступеней']], 99),
      }, (v, ui) => {
        const r = calc.pwm(v.duty, v.arr), d = r.duty / 100, avg = 3.3 * d, clk = v.freq * (v.arr + 1);
        const W = ui.W - 70, dx = (W - 44) / 3, x0 = 40, top = 24, bot = 124, y = bot - d * 100;
        let wave = `M${x0} ${d ? top : bot}`;
        for (let i = 0; i < 3; i++) {
          const a = x0 + i * dx;
          if (d > 0) wave += `L${a} ${top}H${a + dx * d}`;
          if (d < 1) wave += `V${bot}H${a + dx}`;
        }
        if (clk > 180e6) ui.say('bad', `Таймеру нужен тик ${si(clk, 'Гц')} — больше, чем есть у STM32F446 (180 МГц). Уменьшите ARR или частоту.`);
        else if (Math.abs(r.duty - v.duty) > 0.5) ui.say('warn', `Просили ${v.duty} %, получилось ${fmt(r.duty, 1)} %: при ARR = ${v.arr} есть только ${v.arr + 1} ступеней.`);
        else if (v.freq === 1) ui.say('warn', 'На 1 Гц нагрузка успевает включаться и выключаться: среднее напряжение есть на бумаге, а глаз видит мигание.');
        else ui.say('ok', `Вывод по-прежнему выдаёт только 0 или 3,3 В. ${volts(avg)} — среднее за период, его «видят» глаз, мотор или RC-фильтр.`);
        return [
          h('div', { class: 'w-row' },
            svg(W, 150, `Три периода ШИМ, заполнение ${fmt(r.duty, 1)} процента`,
              text(x0 - 5, top + 4, '3,3 В', 'w-t', 'end'), text(x0 - 5, bot + 4, '0', 'w-t', 'end'),
              path(wave, 'w-line w-a w-thick'), line(x0, y, W, y, 'w-line w-c w-dashed'),
              text(W - 2, y < 40 ? y + 16 : y - 6, `среднее ${volts(avg)}`, 'w-tt w-halo', 'end'),
              text(x0 + dx / 2, 146, `период ${secs(1 / v.freq)}`)),
            svg(70, 150, 'Яркость светодиода', lamp(40, 74, d, v.freq === 1 && d > 0 && d < 1 && [d, 1000]), text(40, 146, 'LED'))),
          stats(['CCR', `${r.ccr} из ${v.arr + 1}`], ['Среднее', volts(avg)], ['Импульс', secs(d / v.freq)], ['Нужный тик таймера', si(clk, 'Гц'), clk > 180e6 ? 'bad' : '']),
        ];
      });
    },
  },

  uart: {
    title: 'Кадр UART и ошибка скорости',
    about: 'Сдвигайте часы приёмника: точки выборки уползают от середины битов, пока байт не прочитается неверно.',
    mount(el) {
      app(el, {
        ch: str('Символ', 'U', 1, 'Один символ ASCII', (r) => /^[\x20-\x7e]$/.test(r)),
        fmt: sel('Формат', [['8N1', '8N1'], ['8E1', '8E1, чётность'], ['8O1', '8O1, нечётность'], ['8N2', '8N2, два стопа']], '8N1'),
        clk: sel('Тактирование USART', [[16e6, '16 МГц'], [42e6, '42 МГц'], [45e6, '45 МГц'], [1e6, '1 МГц']], 16e6),
        baud: sel('Скорость', [9600, 57600, 115200, 230400, 921600].map((b) => [b, `${fmt(b)} бод`]), 115200),
        err: range('Часы приёмника спешат на', -8, 8, 0.1, 0, (x) => `${fmt(x, 1)} %`),
      }, (v, ui) => {
        const byte = v.ch.charCodeAt(0), frame = calc.uartFrame(byte, v.fmt), b = calc.uartBrr(v.clk, v.baud);
        const total = v.err - b.err, rx = calc.uartReceive(frame, total);
        const x0 = 4, dx = (ui.W - 8) / (frame.length + 0.6), ok = rx.byte === byte && !rx.framing && !rx.parity;
        const near = rx.samples.at(-1).pos % 1, close = near < 0.2 || near > 0.8;
        const flags = [rx.framing && 'ошибка кадра (стоп-бит не найден)', rx.parity && 'ошибка чётности'].filter(Boolean).join(', ');
        const got = `${hex(rx.byte, 8)}${rx.byte > 32 && rx.byte < 127 ? ` «${String.fromCharCode(rx.byte)}»` : ''}`;
        if (!ok) ui.say('bad', `Принято ${got} вместо ${hex(byte, 8)} «${v.ch}»${flags ? `: ${flags}` : ', и приёмник ошибки не заметил'}.`);
        else if (close) ui.say('warn', `Байт ещё читается, но последняя точка почти у границы бита. Расхождение ${fmt(total, 1)} % — запаса нет.`);
        else ui.say('ok', `Принято ${got}. Приёмник ловит стартовый спад и дальше отсчитывает биты по своим часам, поэтому ошибка копится к концу кадра.`);
        return [
          svg(ui.W, 118, `Кадр UART, ${frame.length} бит`,
            frame.map((f, i) => [line(x0 + (i + 1) * dx, 20, x0 + (i + 1) * dx, 80, 'w-grid'), text(x0 + (i + 0.5) * dx, 13, f.name)]),
            trace([...frame.map((f) => f.level), 1].slice(0, frame.length), x0, dx, 28, 44, 'w-line w-a w-thick'),
            rx.samples.map((q) => [line(x0 + q.pos * dx, 24, x0 + q.pos * dx, 84, q.ok ? 'w-line w-b' : 'w-line w-e'),
              q.ok ? s('circle', { cx: x0 + q.pos * dx, cy: 88, r: 4, class: 'w-fill-ok' }) : path(`M${x0 + q.pos * dx - 4} 84l8 8m0 -8l-8 8`, 'w-line w-e'),
              text(x0 + q.pos * dx, 110, q.level, 'w-tt')])),
          legend(['w-line w-a', 'линия TX'], ['w-line w-b', 'выборка в своём бите'], ['w-line w-e', 'выборка в чужом бите']),
          stats(['BRR', `${b.brr} (${hex(b.brr, 16)})`], ['Реальная скорость', `${fmt(b.actual, 0)} бод`],
            ['Ошибка делителя', `${fmt(b.err, 2)} %`, Math.abs(b.err) > 2 ? 'bad' : ''], ['Общее расхождение', `${fmt(total, 2)} %`, ok ? '' : 'bad'], ['Кадр', secs(frame.length / v.baud)]),
        ];
      });
    },
  },

  i2c: {
    title: 'Транзакция I²C',
    about: 'Пройдите транзакцию по шагам и отключите устройство: сразу видно, где пропадает ACK.',
    mount(el) {
      let at = 1;
      const INFO = {
        S: 'START: ведущий роняет SDA, пока SCL высокий. Все устройства начинают слушать адрес.',
        Sr: 'Повторный START: шина не отпускается, меняется только направление обмена.',
        P: 'STOP: SDA поднимается при высоком SCL. Шина свободна.',
        REG: 'Номер регистра внутри устройства. Для шины это обычный байт данных.',
      };
      app(el, {
        addr: hexf('Адрес, 7 бит', 7, 0x68), reg: hexf('Регистр', 8, 0x75), data: hexf('Данные', 8, 0x68),
        read: sel('Операция', [[true, 'Чтение регистра'], [false, 'Запись в регистр']], true),
        present: check('Устройство на шине отвечает', true),
      }, (v, ui) => {
        const seq = calc.i2c(v);
        at = clamp(at, 0, seq.length - 1);
        const q = seq[at], name = (x) => (x.byte === undefined ? x.k : `${x.k} ${hex(x.byte, 8)}`);
        const L = 34, W = ui.W - L - 6, sda = 34, scl = 92, ht = 34;
        let wave;
        if (q.byte === undefined) {
          const X = (f) => L + W * f, hi = sda, lo = sda + ht, chi = scl, clo = scl + ht;
          wave = [
            path(q.k === 'P' ? `M${L} ${lo}H${X(0.6)}V${hi}H${X(1)}` : q.k === 'S' ? `M${L} ${hi}H${X(0.4)}V${lo}H${X(1)}` : `M${L} ${lo}H${X(0.1)}V${hi}H${X(0.5)}V${lo}H${X(1)}`, 'w-line w-a w-thick'),
            path(q.k === 'P' ? `M${L} ${clo}H${X(0.3)}V${chi}H${X(1)}` : q.k === 'S' ? `M${L} ${chi}H${X(0.7)}V${clo}H${X(1)}` : `M${L} ${clo}H${X(0.25)}V${chi}H${X(0.75)}V${clo}H${X(1)}`, 'w-line'),
          ];
        } else {
          const dx = W / 9, levels = [...Array.from({ length: 8 }, (_, i) => (q.byte >> (7 - i)) & 1), q.ack ? 0 : 1];
          const isAddr = q.k.startsWith('ADDR');
          wave = [
            rect(L + 8 * dx, 18, dx, 112, q.ack ? 'w-zone-ok' : 'w-zone-bad'),
            trace(levels, L, dx, sda, ht, 'w-line w-a w-thick'),
            path(`M${L} ${scl + ht}` + levels.map((_, i) => `H${L + (i + 0.3) * dx}V${scl}H${L + (i + 0.75) * dx}V${scl + ht}`).join('') + `H${L + W}`, 'w-line'),
            levels.map((b, i) => [text(L + (i + 0.5) * dx, 14, i === 8 ? (q.ack ? 'ACK' : 'NACK') : isAddr ? (i === 7 ? 'R/W' : `A${6 - i}`) : `D${7 - i}`), text(L + (i + 0.5) * dx, 146, b, 'w-tt')]),
          ];
        }
        const bad = !v.present;
        ui.say(bad ? 'bad' : 'info',
          bad && at === 1 ? `Никто не прижал SDA к земле на девятом такте — это NACK. Проверьте адрес: в HAL передают ${hex(v.addr << 1, 8)}, то есть 7-битный адрес, сдвинутый влево.`
            : bad ? 'Адрес никто не подтвердил, ведущий завершает обмен.'
              : q.k === 'ADDR+W' ? `Адрес ${hex(v.addr, 8)} сдвинут на бит влево, младший бит 0 — запись. В байте получается ${hex(q.byte, 8)}. ACK даёт устройство.`
                : q.k === 'ADDR+R' ? `Тот же адрес, младший бит 1 — чтение: ${hex(q.byte, 8)}. Дальше SDA управляет устройство.`
                  : q.k === 'DATA' ? (v.read ? 'Данные выставляет устройство. NACK здесь не ошибка: ведущий сообщает, что байт последний.' : 'Данные выставляет ведущий, устройство подтверждает.')
                    : INFO[q.k]);
        return [
          h('div', { class: 'w-chips', role: 'group', 'aria-label': 'Части транзакции' }, seq.map((x, i) => btn(name(x), () => { at = i; ui.redraw(); }, {
            class: `w-chip${i === at ? ' w-chip-on' : ''}${x.ack === false && bad ? ' w-chip-bad' : ''}`, 'aria-pressed': String(i === at), 'data-k': `s${i}`,
          }))),
          svg(ui.W, 152, `Сигналы SDA и SCL, часть ${name(q)}`, text(0, sda + 22, 'SDA', 'w-tt', 'start'), text(0, scl + 22, 'SCL', 'w-tt', 'start'), wave),
        ];
      }, [['Дальше →', (u) => { at++; u.redraw(); }], ['← Назад', (u) => { at--; u.redraw(); }]]);
    },
  },

  spi: {
    title: 'Режимы SPI: CPOL и CPHA',
    about: 'Поставьте ведущему и ведомому разные режимы и посмотрите, куда попадают точки выборки.',
    mount(el) {
      const MODES = [0, 1, 2, 3].map((m) => [m, `Режим ${m} (CPOL ${m >> 1}, CPHA ${m & 1})`]);
      app(el, { byte: hexf('Байт MOSI', 8, 0xa5), m: sel('Ведущий', MODES, 0), sl: sel('Ведомый', MODES, 0) }, (v, ui) => {
        const match = calc.spiMatch(v.m, v.sl);
        if (match === 'ok') ui.say('ok', `Режимы совпали: ведомый читает в середине бита и получает ${hex(v.byte, 8)}.`);
        else if (match === 'idle') ui.say('warn', 'Фронт выборки совпал, но уровень покоя SCK разный. Часть байтов может пройти, первый или последний бит — потеряться. Так оставлять нельзя.');
        else ui.say('bad', `Ведомый читает ровно в момент смены данных. Возможен сдвиг на бит: например, ${hex((v.byte << 1) & 0xff, 8)} вместо ${hex(v.byte, 8)}.`);
        const wide = ui.W >= 620, W = wide ? Math.floor((ui.W - 12) / 2) : ui.W;
        const card = (mode) => {
          const q = calc.spi(v.byte, mode), L = 40, inner = W - 20, dx = (inner - L) / 18, X = (t) => L + t * dx;
          const mine = mode === v.m, other = calc.spi(v.byte, v.sl).edge !== q.edge;
          const at = mine && match === 'race' ? q.samples.map((t) => (q.cpha ? t - 1 : t + 1)) : q.samples;
          const mosi = 62, ht = 26;
          let d = '';
          q.bits.forEach((b, i) => { const a = X(q.start + 2 * i), y = b ? mosi : mosi + ht; d += `${i ? 'L' : 'M'}${a} ${y}H${X(q.start + 2 * i + 2)}`; });
          return h('div', { class: `w-card${mine ? ' w-card-on' : ''}` },
            h('b', null, `Режим ${mode}`), h('span', { class: 'w-mut' }, ` SCK в покое ${q.cpol}, выборка по ${q.edge === 'rise' ? 'фронту ↑' : 'спаду ↓'}${mine ? ' · ведущий' : ''}${mode === v.sl ? ' · ведомый' : ''}`),
            svg(inner, 112, `Режим ${mode}: выборка по ${q.edge === 'rise' ? 'нарастающему' : 'спадающему'} фронту`,
              text(0, 32, 'SCK', 'w-t', 'start'), text(0, mosi + 18, 'MOSI', 'w-t', 'start'),
              at.map((t) => line(X(t), 10, X(t), 92, mine && other ? 'w-dash w-e' : 'w-dash w-b')),
              trace(q.sck, L, dx, 14, 26, 'w-line'), path(d, 'w-line w-a w-thick'),
              at.map((t, i) => s('circle', { cx: X(t), cy: q.bits[i] ? mosi : mosi + ht, r: 4, class: mine && other ? 'w-fill-bad' : 'w-fill-ok' })),
              q.bits.map((b, i) => text(X(q.start + 2 * i + 1), 108, b, 'w-tt'))));
        };
        return [h('div', { class: wide ? 'w-grid2' : 'w-stack' }, [0, 1, 2, 3].map(card)),
          p('Точка — момент, когда приёмник читает бит. На карточке ведущего точки стоят там, где читает выбранный ведомый.')];
      });
    },
  },

  can: {
    title: 'Арбитраж CAN',
    about: 'Узлы начали передачу одновременно: идите по битам и смотрите, кто первым отпустит шину и почему меньший ID побеждает.',
    mount(el) {
      let n = 0;
      app(el, { a: hexf('Узел A, ID', 11, 0x65d), b: hexf('Узел B, ID', 11, 0x65a), c: hexf('Узел C, ID', 11, 0x67f), third: check('Узел C участвует', true) }, (v, ui) => {
        const ids = v.third ? [v.a, v.b, v.c] : [v.a, v.b], r = calc.can(ids), N = ['A', 'B', 'C'];
        const L = 46, dx = (ui.W - L) / 11, rowY = (i) => 24 + i * 34, bus = rowY(ids.length) + 8;
        const justLost = ids.map((_, i) => i).filter((i) => r.lostAt[i] === n - 1);
        if (!n) ui.say('info', 'Все узлы передали стартовый бит. Нажмите «Следующий бит».');
        else if (n === 11) ui.say(r.winners.length > 1 ? 'bad' : 'ok', r.winners.length > 1
          ? `У узлов ${r.winners.map((i) => N[i]).join(' и ')} один ID: арбитраж не различил их, дальше они испортят друг другу данные. ID в сети должны быть уникальны.`
          : `Победил узел ${N[r.winners[0]]} с наименьшим ID ${hex(ids[r.winners[0]], 12)}. Его кадр не пострадал, остальные повторят попытку сами.`);
        else if (justLost.length) ui.say('warn', `Бит ${11 - n}: ${justLost.map((i) => N[i]).join(' и ')} передаёт 1, а на шине 0 — кто-то другой важнее. Узел замолкает.`);
        else ui.say('info', `Бит ${11 - n}: на шине ${r.steps[n - 1].bus}. ${r.steps[n - 1].bus ? 'Все передают 1 (рецессивный).' : 'Хватает одного узла с 0 (доминантный).'} Расхождений нет.`);
        const cell = (x, y, b, cls) => [rect(x + 1, y, dx - 2, 26, cls), b === null ? null : text(x + dx / 2, y + 18, b, 'w-tt')];
        return svg(ui.W, bus + 34, 'Биты ID каждого узла и состояние шины',
          Array.from({ length: 11 }, (_, k) => text(L + (k + 0.5) * dx, 14, 10 - k)),
          ids.map((_, i) => [text(0, rowY(i) + 18, `${N[i]}${n && r.lostAt[i] !== null && r.lostAt[i] < n ? ' ✕' : ''}`, 'w-tt', 'start'),
            r.steps.map((q, k) => (k >= n ? cell(L + k * dx, rowY(i), null, 'w-cell') : cell(L + k * dx, rowY(i), q.sent[i],
              q.sent[i] === null ? 'w-cell-off' : r.lostAt[i] === k ? 'w-cell-bad' : q.sent[i] ? 'w-cell' : 'w-cell-on')))]),
          line(0, bus - 6, ui.W, bus - 6, 'w-grid'), text(0, bus + 18, 'Шина', 'w-tt', 'start'),
          r.steps.map((q, k) => cell(L + k * dx, bus, k < n ? q.bus : null, k < n && !q.bus ? 'w-cell-on' : 'w-cell')));
      }, [
        ['Следующий бит', (u) => { n = Math.min(11, n + 1); u.redraw(); }],
        ['До конца', (u) => { n = 11; u.redraw(); }],
        ['Сначала', (u) => { n = 0; u.redraw(); }],
      ]);
    },
  },

  structpad: {
    title: 'Раскладка структуры в памяти',
    about: 'Переставляйте поля: порядок меняет sizeof, хотя данные те же.',
    mount(el) {
      let id = 4;
      let list = [['a', 'uint8_t'], ['b', 'uint32_t'], ['c', 'uint8_t'], ['d', 'uint16_t']].map(([name, type]) => ({ name, type }));
      app(el, { packed: check('__attribute__((packed))', false) }, (v, ui) => {
        const r = calc.layout(list.map((f) => f.type), v.packed);
        const best = calc.layout(list.map((f) => f.type).sort((a, b) => TYPES[b] - TYPES[a])).size;
        const move = (i, d) => { [list[i], list[i + d]] = [list[i + d], list[i]]; ui.redraw(); };
        const odd = list.filter((f, i) => r.fields[i].off % TYPES[f.type]);
        if (v.packed) ui.say(odd.length ? 'warn' : 'info', odd.length ? `Пустот нет, но ${odd.map((f) => f.name).join(', ')} лежит по невыровненному адресу. Обращение через обычный указатель на Cortex-M0 даст HardFault.` : 'Пустот нет, все поля и так выровнены.');
        else if (r.size > best) ui.say('warn', `${r.pad} из ${r.size} байт — пустота. От больших типов к меньшим вышло бы ${best} байт.`);
        else ui.say('ok', r.pad ? `Меньше ${r.size} байт без packed не получится: хвост нужен, чтобы в массиве следующий элемент был выровнен.` : 'Пустот нет.');
        return [
          h('ol', { class: 'w-list' }, list.map((f, i) => h('li', null,
            h('select', { 'aria-label': `Тип поля ${f.name}`, 'data-k': `t${f.name}`, onchange: (e) => { f.type = e.target.value; ui.redraw(); } },
              Object.keys(TYPES).map((t) => h('option', { selected: t === f.type }, t))),
            h('b', null, f.name), h('span', { class: 'w-mut' }, `+${r.fields[i].off}`),
            btn('↑', () => move(i, -1), { 'aria-label': `Поле ${f.name} выше`, 'data-k': `u${f.name}`, disabled: i === 0 }),
            btn('↓', () => move(i, 1), { 'aria-label': `Поле ${f.name} ниже`, 'data-k': `d${f.name}`, disabled: i === list.length - 1 }),
            btn('✕', () => { list.splice(i, 1); ui.redraw(); }, { 'aria-label': `Удалить поле ${f.name}`, disabled: list.length === 1 })))),
          h('div', { class: 'w-mem', role: 'img', 'aria-label': `Память: ${r.size} байт, из них ${r.pad} пустых` },
            Array.from({ length: Math.ceil(r.size / 4) }, (_, row) => [h('span', { class: 'w-mut' }, `+${row * 4}`),
              r.bytes.slice(row * 4, row * 4 + 4).map((b, k) => h('span', {
                class: `w-byte${b < 0 ? ' w-byte-pad' : b % 2 ? ' w-byte-alt' : ''}`,
              }, b < 0 ? '—' : r.fields[b].size > 1 ? `${list[b].name}[${row * 4 + k - r.fields[b].off}]` : list[b].name)),
              Array(4 - r.bytes.slice(row * 4, row * 4 + 4).length).fill(0).map(() => h('span'))])),
          stats(['sizeof', `${r.size} байт`], ['Пустых байт', r.pad, r.pad ? 'warn' : 'ok'], ['Выравнивание', r.align], ['Массив из 1000', `${fmt(r.size * 1000)} байт`]),
        ];
      }, [
        ['Добавить поле', (u) => { if (list.length < 8) { list.push({ name: 'abcdefghijklmnopqrstuvwxyz'[id++ % 26], type: 'uint8_t' }); u.redraw(); } }],
        ['От больших к меньшим', (u) => { list.sort((a, b) => TYPES[b.type] - TYPES[a.type]); u.redraw(); }],
      ]);
    },
  },

  endian: {
    title: 'Порядок байтов',
    about: 'Запишите число одним порядком, прочитайте другим и посмотрите, что получит получатель.',
    mount(el) {
      let hit = 0;
      const ORD = [['le', 'little-endian (ARM, x86, ESP32)'], ['be', 'big-endian (сеть, Modbus)']];
      app(el, {
        x: hexf('Число', 32, 0x12345678), size: sel('Тип', [[4, 'uint32_t'], [2, 'uint16_t (младшие 16 бит)']], 4),
        from: sel('Кто записал', ORD, 'be'), to: sel('Кто читает', ORD, 'le'),
      }, (v, ui) => {
        const x = v.size === 4 ? v.x : v.x & 0xffff, bytes = calc.toBytes(x, v.size, v.from), got = calc.fromBytes(bytes, v.to);
        hit = Math.min(hit, v.size - 1);
        // hit — вес байта: 0 — младший.
        const memAt = (i) => (v.from === 'le' ? i : v.size - 1 - i), rdAt = (w) => (v.to === 'le' ? w : v.size - 1 - w);
        const cell = (b, on, label, k, fn) => btn([h('small', null, label), h('b', null, b.toString(16).toUpperCase().padStart(2, '0'))], fn, { class: `w-oct${on ? ' w-oct-on' : ''}`, 'data-k': k, 'aria-pressed': String(on), 'aria-label': `${label}: ${b.toString(16).toUpperCase().padStart(2, '0')}` });
        const row = (title, cells) => [h('div', { class: 'w-mut' }, title), h('div', { class: 'w-octs' }, cells)];
        const go = (w) => () => { hit = w; ui.redraw(); };
        const idx = Array.from({ length: v.size }, (_, i) => i);
        ui.say(got === x ? 'ok' : 'bad', got === x
          ? (v.from === v.to ? 'Порядок совпадает — число прочитано верно.' : 'Порядок разный, но число симметрично, и ошибка не видна. Такие значения плохо подходят для теста.')
          : `Прочитано ${hex(got, v.size * 8)} (${fmt(got)}) вместо ${hex(x, v.size * 8)} (${fmt(x)}). Нужен разворот байтов.`);
        return [
          row('Число, старший байт слева', idx.map((i) => { const w = v.size - 1 - i; return cell((x >>> (8 * w)) & 0xff, w === hit, w === v.size - 1 ? 'старший' : w === 0 ? 'младший' : `байт ${w}`, `n${w}`, go(w)); })),
          row('Память или провод, адреса растут вправо', idx.map((i) => cell(bytes[i], memAt(i) === hit, `+${i}`, `m${i}`, go(memAt(i))))),
          row('Что собрал получатель', idx.map((i) => { const a = rdAt(v.size - 1 - i); return cell(bytes[a], memAt(a) === hit, `из +${a}`, `r${i}`, go(memAt(a))); })),
          code(v.from === v.to ? `uint${v.size * 8}_t x;\nmemcpy(&x, buf, sizeof x);` : v.to === 'le'
            ? `uint${v.size * 8}_t x;\nmemcpy(&x, buf, sizeof x);\nx = ${v.size === 4 ? '__REV(x)' : '(uint16_t)__REV16(x)'};   /* CMSIS */`
            : `/* работает при любом порядке ядра */\nx = ${idx.map((i) => (i ? `(uint${v.size * 8}_t)buf[${i}] << ${8 * i}` : 'buf[0]')).join('\n  | ')};`),
        ];
      });
    },
  },

  ringbuf: {
    title: 'Кольцевой буфер',
    about: 'Пишите быстрее, чем читаете: head догонит tail, и данные начнут теряться.',
    mount(el) {
      let r = calc.ring(8), next = 0x41, last = null;
      const put1 = (v) => { calc.ringPut(r, next, v.over); next = next === 0x5a ? 0x41 : next + 1; };
      app(el, { over: check('При переполнении затирать старое', false) }, (v, ui) => {
        const n = r.data.length, count = calc.ringCount(r), cx = ui.W / 2, cy = 122, R = 78;
        const at = (i, rad) => { const a = (i / n) * 2 * Math.PI - Math.PI / 2; return [cx + rad * Math.cos(a), cy + rad * Math.sin(a)]; };
        if (r.lost && count === n - 1) ui.say('bad', `Буфер полон, потеряно байт: ${r.lost}. ${v.over ? 'Новые затирают самые старые, tail сдвигается сам.' : 'Новые байты отбрасываются.'}`);
        else if (count === n - 1) ui.say('warn', 'Полон: head стоит прямо перед tail. Одна ячейка всегда пустая — иначе «полон» не отличить от «пуст».');
        else if (!count) ui.say('info', 'head = tail — буфер пуст.');
        else ui.say('ok', `Прерывание двигает только head, основной цикл — только tail. В буфере ${count}.`);
        return [
          svg(ui.W, 244, `Кольцо из ${n} ячеек, занято ${count}`,
            r.data.map((x, i) => {
              const used = (i - r.tail + n) % n < count, [a, b] = at(i, R), [c, d] = at(i, R + 34);
              const mark = [r.head === i && 'head', r.tail === i && 'tail'].filter(Boolean);
              return [s('circle', { cx: a, cy: b, r: 20, class: used ? 'w-cell-on' : 'w-cell' }), text(a, b + 5, used ? String.fromCharCode(x) : '', 'w-tt w-big'),
                text(...at(i, R - 32).map((q, k) => q + 4 * k), i),
                mark.length ? text(c, d + 4, mark.length > 1 ? 'h+t' : mark[0], `w-tt ${mark[0] === 'head' ? 'w-ta' : 'w-tw'}`, Math.abs(c - cx) < 5 ? 'middle' : c > cx ? 'start' : 'end') : null];
            }),
            text(cx, cy + 5, `${count} из ${n - 1}`, 'w-tt')),
          code(`next = (head + 1) % ${n}; /* ${(r.head + 1) % n} */\nfull = next == tail;    /* ${(r.head + 1) % n === r.tail ? 'да' : 'нет'} */`),
          stats(['head', r.head], ['tail', r.tail], ['Прочитано последним', last === null ? '—' : String.fromCharCode(last)], ['Потеряно', r.lost, r.lost ? 'bad' : '']),
        ];
      }, [
        ['Записать байт', (u, v) => { put1(v); u.redraw(); }],
        ['Прочитать байт', (u) => { last = calc.ringGet(r) ?? last; u.redraw(); }],
        ['Пачка из 5', (u, v) => { for (let i = 0; i < 5; i++) put1(v); u.redraw(); }],
        ['Очистить', (u) => { r = calc.ring(8); last = null; next = 0x41; u.redraw(); }],
      ]);
    },
  },

  debounce: {
    title: 'Дребезг кнопки',
    about: 'Одно нажатие даёт пачку фронтов: подберите опрос и число совпадений так, чтобы осталось одно и задержка не мешала.',
    mount(el) {
      let seed = 3;
      app(el, {
        b: range('Длительность дребезга', 0, 20, 1, 8, (x) => `${x} мс`),
        t: range('Период опроса', 1, 10, 1, 1, (x) => `${x} мс`),
        n: range('Одинаковых опросов подряд', 1, 20, 1, 1),
      }, (v, ui) => {
        // Сетка 0,25 мс: нажатие на 10-й мс, помеха на 60-й, отпускание на 80-й.
        const rnd = rng(seed), raw = Array(480).fill(0), ON = 40, OFF = 320, len = v.b * 4;
        for (let i = ON; i < OFF + len; i++) raw[i] = i < OFF ? 1 : 0;
        for (const start of [ON, OFF]) for (let i = start + 1; i < start + len;) {
          const w = 1 + Math.floor(rnd() * 5), b = rnd() < 0.5 ? 0 : 1;
          for (let k = 0; k < w && i < start + len; k++) raw[i++] = b;
        }
        for (let i = 240; i < 243; i++) raw[i] = 0;
        const every = v.t * 4, polls = raw.filter((_, i) => i % every === 0), res = calc.debounce(polls, v.n);
        const clean = raw.map((_, i) => res[Math.floor(i / every)]), rises = calc.rises(res), first = clean.indexOf(1);
        const L = 10, dx = (ui.W - 2 * L) / raw.length, X = (ms) => L + ms * 4 * dx;
        const delay = first < 0 ? null : (first - ON) / 4, need = v.t * v.n;
        if (!rises) ui.say('bad', 'Нажатие не распознано: фильтр ждёт дольше, чем кнопку держат.');
        else if (rises > 1) ui.say('bad', `Программа насчитала нажатий: ${rises}. Кнопку нажали один раз. Увеличьте число совпадений или период.`);
        else if (delay > 30) ui.say('warn', `Нажатие одно, но задержка ${fmt(delay, 1)} мс уже заметна в быстром управлении.`);
        else ui.say(need > v.b ? 'ok' : 'warn', need > v.b ? `Одно нажатие, задержка ${fmt(delay, 1)} мс. Окно ${need} мс длиннее дребезга — так и нужно.` : `Одно нажатие, но окно ${need} мс не длиннее дребезга ${v.b} мс: повезло. Попробуйте «Нажать ещё раз».`);
        return [
          svg(ui.W, 158, 'Сырой сигнал кнопки и результат фильтра',
            text(L, 12, 'с вывода', 'w-t', 'start'), trace(raw, L, dx, 20, 34, 'w-line w-m'),
            polls.map((q, i) => (i * every * dx > ui.W ? null : s('circle', { cx: L + i * every * dx, cy: q ? 20 : 54, r: ui.W < 500 && v.t < 2 ? 1 : 1.8, class: 'w-fill-a' }))),
            text(L, 80, 'после фильтра', 'w-t', 'start'), trace(clean, L, dx, 88, 34, 'w-line w-a w-thick'),
            line(L, 136, ui.W - L, 136, 'w-grid'), [0, 20, 40, 60, 80, 100].map((m) => text(X(m), 152, m, 'w-t', m ? 'middle' : 'start')), text(ui.W - L, 152, 'мс', 'w-t', 'end')),
          stats(['Фронтов на выводе', calc.rises(raw)], ['Нажатий в программе', rises, rises === 1 ? 'ok' : 'bad'], ['Задержка', delay === null ? '—' : `${fmt(delay, 1)} мс`], ['Окно фильтра', `${need} мс`]),
        ];
      }, [['Нажать ещё раз', (u) => { seed++; u.redraw(); }], ['Включить фильтр: 5 мс × 4', (u) => u.set({ t: 5, n: 4 })]]);
    },
  },

  sched: {
    title: 'Планировщик и инверсия приоритетов',
    about: 'Удлиняйте среднюю задачу: без наследования она задерживает самую важную, хотя мьютекс ей не нужен.',
    mount(el) {
      app(el, {
        inherit: check('Наследование приоритетов', false),
        m: range('Работа задачи M', 0, 14, 1, 8, (x) => `${x} мс`),
        c: range('L держит мьютекс', 3, 8, 1, 4, (x) => `${x} мс`),
      }, (v, ui) => {
        const LIMIT = 12, r = calc.sched(v.c, v.m, v.inherit), len = r.L.log.length, total = 30;
        const L = 24, dx = (ui.W - L - 4) / total, X = (t) => L + t * dx, late = r.response > LIMIT;
        const alt = calc.sched(v.c, v.m, !v.inherit).response;
        const cls = { run: 'w-fill-a', crit: 'w-fill-warn', wait: 'w-fill-hatch', ready: 'w-fill-ready' };
        const row = (name, task, y) => {
          const out = [text(4, y + 20, name, 'w-tt', 'start'), line(L, y + 28, ui.W - 4, y + 28, 'w-grid')];
          for (let i = 0; i < len;) {
            let j = i;
            while (j < len && task.log[j] === task.log[i]) j++;
            if (cls[task.log[i]]) out.push(rect(X(i), task.log[i] === 'ready' ? y + 18 : y + 4, (j - i) * dx, task.log[i] === 'ready' ? 10 : 24, cls[task.log[i]]));
            i = j;
          }
          return out;
        };
        ui.say(late ? 'bad' : 'ok', late
          ? `H ждала слишком долго: ${r.response} мс при сроке ${LIMIT}. M не трогает мьютекс, но вытесняет L, а L не может его отдать. С наследованием было бы ${alt} мс.`
          : v.inherit ? `H закончила за ${r.response} мс. Пока H ждёт, L работает с её приоритетом, и M вклиниться не может. Без наследования — ${alt} мс.`
            : `H закончила за ${r.response} мс и уложилась, но только потому, что M короткая. Удлините M.`);
        return [
          svg(ui.W, 164, 'Временная диаграмма трёх задач',
            row('H', r.H, 18), row('M', r.M, 54), row('L', r.L, 90),
            line(X(r.H.at + LIMIT), 2, X(r.H.at + LIMIT), 126, 'w-line w-e w-dashed'), text(X(r.H.at + LIMIT) + 4, 12, 'срок H', 'w-t', 'start'),
            [0, 5, 10, 15, 20, 25].map((t) => text(X(t), 140, t)), text(ui.W - 4, 140, 'мс', 'w-t', 'end'),
            text(X(3), 158, '↑ H и M проснулись', 'w-t', 'start')),
          legend(['w-fill-a', 'работает'], ['w-fill-warn', 'работает с мьютексом'], ['w-fill-hatch', 'ждёт мьютекс'], ['w-fill-ready', 'готова, но вытеснена']),
          stats(['Ответ H', `${r.response} мс`, late ? 'bad' : 'ok'], ['Срок H', `${LIMIT} мс`], ['Приоритеты', 'H > M > L']),
        ];
      });
    },
  },

  battery: {
    title: 'Срок жизни батареи',
    about: 'Меняйте период пробуждения и ток сна: быстро видно, что именно съедает батарею и что бесполезно оптимизировать.',
    mount(el) {
      const ma = (x) => si(x / 1000, 'А');
      app(el, {
        cap: sel('Батарея', [[220, 'CR2032, ≈220 мА·ч'], [2500, '2 × AA последовательно, ≈2500 мА·ч'], [3000, '18650, ≈3000 мА·ч']], 2500),
        active: pick('Ток в работе', calc.e24(1, 500), 82, ma),
        ta: pick('Время работы', calc.e24(0.001, 30), 2, secs),
        period: pick('Просыпаться каждые', [1, 5, 10, 30, 60, 300, 600, 900, 1800, 3600, 7200, 21600, 43200, 86400], 600, span),
        sleep: pick('Ток сна', calc.e24(0.0005, 20), 0.01, ma),
        self: range('Саморазряд за год', 0, 20, 1, 2, (x) => `${x} %`),
      }, (v, ui) => {
        const r = calc.battery({ ...v, usable: 80 }), names = ['работа', 'сон', 'саморазряд'], cls = ['w-fill-a', 'w-fill-warn', 'w-fill-ready'];
        const top = r.parts.indexOf(Math.max(...r.parts)), share = r.parts.map((q) => (q / r.avg) * 100);
        let x = 0;
        const longer = calc.battery({ ...v, period: v.period * 2, usable: 80 }).hours / r.hours;
        if (v.ta >= v.period) ui.say('bad', 'Устройство не успевает заснуть: время работы не меньше периода.');
        else if (v.cap === 220 && v.active > 20) ui.say('bad', `CR2032 не отдаст ${ma(v.active)}: напряжение просядет и контроллер перезагрузится. Расчёт по ёмкости тут не годится.`);
        else ui.say('info', [`Главный расход — работа. Просыпайтесь вдвое реже — срок вырастет в ${fmt(longer, 1)} раза.`, `Главный расход — сон. Реже просыпаться почти бесполезно (в ${fmt(longer, 1)} раза), ищите, кто потребляет во сне.`, 'Главный расход — саморазряд: прошивкой уже ничего не выиграть.'][top]);
        return [
          h('p', { class: 'w-hero' }, span(r.hours * 3600)),
          svg(ui.W, 30, `Доли расхода: ${names.map((q, i) => `${q} ${fmt(share[i], 0)} %`).join(', ')}`,
            share.map((q, i) => { const w = (q / 100) * ui.W, node = rect(x, 2, w - 2, 26, cls[i]); x += w; return node; })),
          legend(...names.map((q, i) => [cls[i], `${q} ${fmt(share[i], 1)} %`])),
          stats(['Средний ток', ma(r.avg)], ['Доля времени в работе', `${sig(Math.min(1, v.ta / v.period) * 100)} %`], ['Расход за сутки', `${sig(r.avg * 24)} мА·ч`]),
          p('В расчёте используется 80 % паспортной ёмкости: остаток недоступен из-за порога питания и холода.'),
        ];
      });
    },
  },

  pid: {
    title: 'PID-регулятор',
    about: 'Держите обороты мотора: P даёт скорость, I убирает остаток, D гасит раскачку. На шестой секунде добавляется нагрузка.',
    mount(el) {
      app(el, {
        kp: range('P', 0, 15, 0.1, 2, (x) => fmt(x, 1)), ki: range('I', 0, 10, 0.1, 0, (x) => fmt(x, 1)), kd: range('D', 0, 3, 0.05, 0),
        load: range('Нагрузка с 6-й секунды', 0, 30, 1, 15, (x) => `${x} %`),
        antiwindup: check('Защита от накопления интеграла', true),
      }, (v, ui) => {
        const r = calc.pid(v);
        if (!v.kp && !v.ki) ui.say('warn', 'P и I на нуле: регулятор ничего не делает.');
        else if (r.swing > 6) ui.say('bad', 'Система раскачивается и не успокаивается: интеграл велик для такого P. Уменьшите I или поднимите P.');
        else if (r.overshoot > 5) ui.say('warn', `Перерегулирование ${fmt(r.overshoot, 0)} %. Поможет меньший I, а при большом P — D${v.antiwindup || !v.ki ? '' : '; ещё интеграл копится, пока выход упёрся в 100 %, — включите защиту'}.`);
        else if (Math.abs(r.error) > 1.5) ui.say('warn', `Остаётся ошибка ${fmt(r.error, 1)} об/с: чтобы держать обороты, P нужна ненулевая ошибка. Добавьте I.`);
        else ui.say('ok', `Цель достигнута${r.settle === null ? '' : ` за ${fmt(r.settle, 1)} с`}. Посмотрите, как регулятор справляется с нагрузкой после 6-й секунды.`);
        const thin = (a) => a.filter((_, i) => i % 5 === 0);
        return [
          plot(ui.W, 200, { x: [0, 12], y: [0, 120], label: 'Обороты мотора по времени', yunit: 'об/с',
            series: [{ pts: [[0, 60], [12, 60]], cls: 'w-line w-b w-dashed' }, { pts: thin(r.y), cls: 'w-line w-a w-thick' }],
            marks: (X, Y) => (v.load ? [line(X(6), Y(0), X(6), Y(120), 'w-dash'), text(X(6) + 4, Y(120) + 10, 'нагрузка', 'w-t', 'start')] : null) }),
          plot(ui.W, 100, { x: [0, 12], y: [0, 100], label: 'Выход регулятора по времени', xunit: 'с', yunit: '%', series: [{ pts: thin(r.u), cls: 'w-line w-c' }] }),
          legend(['w-line w-b w-dashed', 'цель'], ['w-line w-a', 'обороты'], ['w-line w-c', 'выход регулятора']),
          stats(['Перерегулирование', `${fmt(r.overshoot, 0)} %`, r.overshoot > 5 ? 'warn' : ''], ['Установилось (±5 %)', r.settle === null ? 'нет' : `${fmt(r.settle, 1)} с`, r.settle === null ? 'warn' : ''],
            ['Остаточная ошибка', `${fmt(r.error, 1)} об/с`], ['Выход на упоре', `${fmt(r.saturated, 1)} с`]),
        ];
      }, [
        ['Только P', (u) => u.set({ kp: 2, ki: 0, kd: 0 })], ['P + I', (u) => u.set({ kp: 4, ki: 3, kd: 0 })],
        ['P + I + D', (u) => u.set({ kp: 4, ki: 3, kd: 0.8 })], ['Раскачка', (u) => u.set({ kp: 1, ki: 5, kd: 0 })],
      ]);
    },
  },

  filter: {
    title: 'Фильтры шума',
    about: 'Добавьте выбросы и сравните фильтры: чем сильнее сглаживание, тем позже виден скачок сигнала.',
    mount(el) {
      let seed = 7;
      app(el, {
        kind: sel('Фильтр на графике', [['sma', 'Скользящее среднее'], ['ema', 'Экспоненциальный'], ['median', 'Медианный']], 'sma'),
        n: range('Окно N (среднее и медиана)', 1, 31, 2, 9), a: range('α экспоненциального', 0.02, 1, 0.02, 0.2),
        noise: range('Шум', 0, 15, 1, 5), spikes: range('Выбросы', 0, 15, 1, 4, (x) => `${x} %`),
      }, (v, ui) => {
        const rnd = rng(seed), N = 200, STEP = 80;
        const clean = Array.from({ length: N }, (_, i) => (i < STEP ? 30 : 70));
        const raw = clean.map((c) => {
          const g = rnd() + rnd() + rnd() + rnd() - 2, spike = rnd() * 100 < v.spikes, up = rnd() < 0.5;
          return spike ? (up ? 98 : 2) : c + g * 1.73 * v.noise;
        });
        const run = { sma: (x) => calc.sma(x, v.n), ema: (x) => calc.ema(x, v.a), median: (x) => calc.median(x, v.n) };
        const quiet = [...Array(STEP).keys()].slice(31);
        const row = ([k, name]) => {
          const y = run[k](raw), lag = run[k](clean).findIndex((q, i) => i >= STEP && q >= 50) - STEP;
          return { k, name, y, lag, err: calc.rms(quiet.map((i) => y[i]), quiet.map((i) => clean[i])) };
        };
        const rows = [['sma', 'Среднее'], ['ema', 'Экспоненциальный'], ['median', 'Медиана']].map(row), cur = rows.find((q) => q.k === v.kind);
        const rawErr = calc.rms(quiet.map((i) => raw[i]), quiet.map((i) => clean[i]));
        ui.say('info', { sma: 'Среднее размазывает каждый выброс на всё окно: вместо пика — ступенька. Нужна память на N отсчётов.',
          ema: 'Экспоненциальный помнит одно число. Выброс виден сразу и долго затухает; меньше α — глаже, но медленнее.',
          median: 'Медиана выбрасывает одиночные пики целиком и сохраняет крутой фронт, но требует сортировки окна.' }[v.kind]);
        const pts = (y) => y.map((q, i) => [i, q]);
        return [
          plot(ui.W, 220, { x: [0, N], y: [0, 100], xunit: 'отсчёт', label: `Сигнал и результат фильтра: ${cur.name}`,
            series: [{ pts: pts(raw), cls: 'w-line w-m w-thin' }, { pts: pts(clean), cls: 'w-line w-b w-dashed' }, { pts: pts(cur.y), cls: 'w-line w-a w-thick' }] }),
          legend(['w-line w-m w-thin', 'датчик'], ['w-line w-b w-dashed', 'на самом деле'], ['w-line w-a', 'после фильтра']),
          h('table', { class: 'w-table' }, h('thead', null, h('tr', null, ['Фильтр', 'Ошибка на ровном участке', 'Задержка скачка'].map((q) => h('th', { scope: 'col' }, q)))),
            h('tbody', null, h('tr', null, h('td', null, 'Без фильтра'), h('td', null, fmt(rawErr, 1)), h('td', null, '0')),
              rows.map((q) => h('tr', { class: q.k === v.kind ? 'w-tr-on' : undefined }, h('td', null, q.name), h('td', null, fmt(q.err, 1)), h('td', null, `${q.lag} отсч.`))))),
        ];
      }, [['Другой шум', (u) => { seed++; u.redraw(); }]]);
    },
  },

  linkbudget: {
    title: 'Бюджет радиолинии',
    about: 'Увеличивайте расстояние и частоту, пока принятый сигнал не опустится до чувствительности приёмника.',
    mount(el) {
      const db = (x) => `${fmt(x, 1)} дБ`;
      app(el, {
        tx: range('Мощность передатчика', -10, 30, 1, 14, (x) => `${fmt(x)} дБм (${si(10 ** (x / 10) / 1000, 'Вт')})`),
        g: range('Усиление каждой антенны', -5, 15, 1, 2, (x) => `${fmt(x)} дБи`),
        mhz: sel('Частота', [[433, '433 МГц'], [868, '868 МГц'], [2440, '2,4 ГГц'], [5500, '5,5 ГГц']], 868),
        km: pick('Расстояние', calc.e24(0.001, 100), 2, (x) => si(x * 1000, 'м')),
        loss: range('Стены, кабели, помехи', 0, 60, 1, 20, db),
        sens: range('Чувствительность приёмника', -140, -60, 1, -120, (x) => `${fmt(x)} дБм`),
      }, (v, ui) => {
        const fspl = calc.fspl(v.km, v.mhz), rx = v.tx + 2 * v.g - v.loss - fspl, margin = rx - v.sens;
        const reach = v.km * 10 ** ((margin - 10) / 20);
        const steps = [['Передатчик', v.tx, null], ['+ антенна', v.g], ['− стены и кабели', -v.loss], [`− путь ${si(v.km * 1000, 'м')}`, -fspl], ['+ антенна', v.g]];
        const lo = -170, hi = 50, L = ui.W < 480 ? 6 : 150, X = (d) => L + ((clamp(d, lo, hi) - lo) / (hi - lo)) * (ui.W - L - 6), narrow = L === 6, rh = narrow ? 34 : 24;
        let level = 0;
        const bars = steps.map(([name, d, first], i) => {
          const a = first === null ? lo : level, y = i * rh + (narrow ? 16 : 4);
          level = first === null ? d : level + d;
          const x1 = Math.min(X(a), X(level)), w = Math.max(2, Math.abs(X(level) - X(a)));
          return [text(narrow ? 6 : L - 8, narrow ? y - 3 : y + 12, narrow ? `${name}: ${fmt(d, 1)}` : name, 'w-t w-halo', narrow ? 'start' : 'end'),
            rect(x1, y, w, 14, first === null ? 'w-fill-ready' : d < 0 ? 'w-fill-bad' : 'w-fill-ok'),
            narrow ? null : text(x1 > ui.W - 60 ? x1 - 4 : x1 + w + 4 > ui.W - 50 ? x1 - 4 : x1 + w + 4, y + 12, fmt(d, 1), 'w-tt w-halo', x1 + w + 4 > ui.W - 50 ? 'end' : 'start')];
        });
        const y = steps.length * rh + (narrow ? 16 : 4), H = y + 40;
        ui.say(margin < 0 ? 'bad' : margin < 10 ? 'warn' : 'ok', margin < 0 ? `Связи нет: сигнал на ${db(-margin)} ниже чувствительности.`
          : margin < 10 ? `Запас всего ${db(margin)}. Отражения и дождь его съедят, закладывают хотя бы 10–20 дБ.`
            : `Запас ${db(margin)}. С запасом 10 дБ хватит примерно на ${si(reach * 1000, 'м', 2)}. Удвоение расстояния стоит 6 дБ.`);
        return [
          svg(ui.W, H, `Уровень сигнала на приёме ${fmt(rx, 1)} дБм`, line(X(v.sens), 0, X(v.sens), y + 18, 'w-line w-c w-dashed'), bars,
            text(narrow ? 6 : L - 8, narrow ? y - 3 : y + 12, narrow ? `Принято: ${fmt(rx, 1)} дБм` : 'Принято', 'w-tt w-halo', narrow ? 'start' : 'end'),
            rect(X(lo), y, X(rx) - X(lo), 14, margin < 0 ? 'w-fill-bad' : 'w-fill-a'),
            text(X(v.sens), y + 34, `чувствительность ${fmt(v.sens)}`, 'w-t', X(v.sens) < 80 ? 'start' : 'middle')),
          stats(['Потери на пути', db(fspl)], ['Принято', `${fmt(rx, 1)} дБм`], ['Запас', db(margin), margin < 0 ? 'bad' : margin < 10 ? 'warn' : 'ok']),
          p('Модель — свободное пространство: без земли, зданий и отражений. В городе дальность в разы меньше.'),
        ];
      });
    },
  },

  crc: {
    title: 'CRC по шагам',
    about: 'Идите по битам: из регистра выпала единица — делается XOR с полиномом. Затем испортите один бит и сравните итог.',
    mount(el) {
      let n = 0;
      const NAMES = Object.keys(CRCS);
      app(el, {
        algo: sel('Алгоритм', NAMES.map((q) => [q, q]), 'CRC-16/MODBUS'),
        msg: str('Сообщение', '123456789', 16, 'До 16 символов ASCII', (r) => /^[\x20-\x7e]*$/.test(r)),
        flip: check('Испортить один бит', false),
      }, (v, ui) => {
        const src = [...v.msg].map((c) => c.charCodeAt(0)), good = calc.crc(src, v.algo).crc;
        const bytes = v.flip && src.length ? [src[0] ^ 1, ...src.slice(1)] : src;
        const r = calc.crc(bytes, v.algo), { width, poly, init, reflected, xorout } = CRCS[v.algo], total = r.steps.length;
        n = Math.min(n, total);
        const q = n ? r.steps[n - 1] : null, reg = q ? q.after : init, done = n === total;
        const bits = (x, drop) => h('div', { class: 'w-regbits', style: `grid-template-columns:repeat(${Math.min(width, 16)},1fr)` },
          [...x.toString(2).padStart(width, '0')].map((b, i) => h('span', { class: `${b === '1' ? 'w-rb-on' : ''}${drop === i ? ' w-rb-drop' : ''}` }, b)));
        if (!total) ui.say('info', 'Введите сообщение.');
        else if (done) ui.say(v.flip ? 'warn' : 'ok', v.flip ? `Один бит изменился — CRC стал ${hex(r.crc, width)} вместо ${hex(good, width)}. Приёмник увидит расхождение и отбросит кадр.` : `Готово: ${hex(r.crc, width)}${xorout ? ' (после финального XOR с 0xFFFFFFFF)' : ''}.`);
        else if (!q) ui.say('info', `Регистр начинается с ${hex(init, width)}. Нажмите «Шаг: один бит».`);
        else ui.say('info', `Байт ${q.i + 1}, сдвиг ${q.bit + 1} из 8${q.bit ? '' : ' (перед ним байт добавлен в регистр через XOR)'}: выпал ${q.out}, ${q.out ? `поэтому XOR с ${hex(poly, width)}` : 'XOR не нужен'}.`);
        return [
          h('div', { class: 'w-bytes' }, bytes.map((b, i) => h('span', { class: `w-tag${q && !done && i === q.i ? ' w-tag-on' : i * 8 + 8 <= n ? ' w-tag-done' : ''}${v.flip && i === 0 ? ' w-tag-bad' : ''}` }, b.toString(16).toUpperCase().padStart(2, '0')))),
          q ? [h('div', { class: 'w-mut' }, `До сдвига ${reflected ? 'вправо' : 'влево'}, выпадает ${reflected ? 'младший' : 'старший'} бит`), bits(q.before, reflected ? width - 1 : 0)] : null,
          h('div', { class: 'w-mut' }, q ? (q.out ? 'После сдвига и XOR' : 'После сдвига') : 'Начальное значение'), bits(reg),
          h('progress', { class: 'w-prog', max: total || 1, value: n, 'aria-label': 'Обработано бит' }),
          stats(['Регистр', hex(reg, width)], ['Полином', hex(poly, width)], ['Шаг', `${n} из ${total}`], ['CRC', done && total ? hex(r.crc, width) : '…', done && total ? (v.flip ? 'warn' : 'ok') : '']),
        ];
      }, [
        ['Шаг: один бит', (u) => { n++; u.redraw(); }], ['Целый байт', (u) => { n = (Math.floor(n / 8) + 1) * 8; u.redraw(); }],
        ['До конца', (u) => { n = 1e9; u.redraw(); }], ['Сначала', (u) => { n = 0; u.redraw(); }],
      ]);
    },
  },
};

// Общие кирпичики для соседних файлов интерактивов.
export { h, svg, text, line, path, rect, stats, p, legend, fmt, range, sel, check, app };
