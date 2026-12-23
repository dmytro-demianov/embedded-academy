// 3D-интерактивы на three.js. calc3d — расчёты без DOM (проверяет scripts/check-widgets-3d.mjs).
import {
  AmbientLight, BoxGeometry, Color, ConeGeometry, CylinderGeometry, DirectionalLight, EdgesGeometry, ExtrudeGeometry, GridHelper, Group,
  LineBasicMaterial, LineSegments, Mesh, MeshLambertMaterial, Object3D, PerspectiveCamera, Scene, Shape, Vector3, WebGLRenderer,
} from 'three';
import { app, check, fmt, h, legend, line, p, path, range, rect, sel, stats, svg, text } from './widgets.js';

const RAD = Math.PI / 180;
const mod = (x, n) => ((x % n) + n) % n;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const mul = ([aw, ax, ay, az], [bw, bx, by, bz]) => [
  aw * bw - ax * bx - ay * by - az * bz, aw * bx + ax * bw + ay * bz - az * by,
  aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw,
];

// Куда втекает (+) и откуда вытекает (−) ток. Microchip AN885, таблица 4 (против часовой), начиная с её строки 2.
const STEPS = [['A', 'B'], ['A', 'C'], ['B', 'C'], ['B', 'A'], ['C', 'A'], ['C', 'B']];

export const calc3d = {
  STEPS,
  /** Углы в градусах → кватернион [w, x, y, z]: X вперёд, Y влево, Z вверх; крен, затем тангаж, затем рыскание. */
  quat(roll, pitch, yaw) {
    const half = (a) => [Math.cos((a * RAD) / 2), Math.sin((a * RAD) / 2)];
    const [cr, sr] = half(roll), [cp, sp] = half(pitch), [cy, sy] = half(yaw);
    return mul(mul([cy, 0, 0, sy], [cp, 0, sp, 0]), [cr, sr, 0, 0]);
  },
  /** Показания акселерометра в покое, g: сила опоры (вверх) в осях платы. */
  accel: ([w, x, y, z]) => [2 * (x * z - w * y), 2 * (y * z + w * x), w * w - x * x - y * y + z * z],
  /** Формулы урока. У вертикали (тангаж ±90°) крен не определён: Y и Z — нули. */
  tilt: ([ax, ay, az]) => ({
    roll: Math.hypot(ay, az) < 1e-3 ? null : Math.atan2(ay, az) / RAD,
    pitch: Math.atan2(-ax, Math.hypot(ay, az)) / RAD,
  }),
  /** Показания гироскопа, °/с: поворот от a к b в осях платы, делённый на время. */
  gyro([aw, ax, ay, az], b, dt) {
    const d = mul([aw, -ax, -ay, -az], b), sign = d[0] < 0 ? -1 : 1;
    const n = Math.hypot(d[1], d[2], d[3]);
    return n < 1e-9 ? [0, 0, 0] : d.slice(1).map((c) => (sign * c * 2 * Math.atan2(n, Math.abs(d[0]))) / n / RAD / dt);
  },
  /** Угол вала в градусах, пары полюсов → состояние мотора. Электрический ноль — начало шага 1. */
  bldc(mech, pairs) {
    const elec = mod(mech * pairs, 360), step = Math.floor(elec / 60), [plus, minus] = STEPS[step];
    const sign = { A: 0, B: 0, C: 0, [plus]: 1, [minus]: -1 };
    const sum = (f) => sign.A * f(0) + sign.B * f(120 * RAD) + sign.C * f(240 * RAD);
    const field = mod(Math.atan2(sum(Math.sin), sum(Math.cos)) / RAD, 360), rotor = mod(elec - 150, 360);
    const lead = mod(field - rotor, 360);
    return { elec, step, plus, minus, sign, field, rotor, lead, torque: Math.sin(lead * RAD) };
  },
};

// ───────────── сцена ─────────────
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Сцена с камерой, которую вращают мышью, пальцем и стрелками; Z — вверх.
 * WebGL-контекст живёт, только пока блок виден: ушёл с экрана или из DOM — отдан обратно.
 * build(kit) наполняет сцену и возвращает update(state); tick(dt, now) → true, если нужен следующий кадр.
 */
const stage3d = ({ label, az, el, dist, build, fallback, tick = () => false }) => {
  const home = { az, el }, eye = { ...home };
  const box = h('div', { class: 'w3-stage', tabindex: 0, role: 'img', 'aria-label': `${label} Стрелки на клавиатуре вращают камеру.` });
  let gl = null, state = null, raf = 0, last = 0, seen = false, broken = false;

  const request = () => { if (!raf && seen) raf = requestAnimationFrame(frame); };
  const frame = (now) => {
    raf = 0;
    const more = tick(last ? Math.min(0.1, (now - last) / 1000) : 0, now);
    last = more ? now : 0;
    if (gl && state) render();
    if (more) request();
  };

  const open = () => {
    const canvas = h('canvas');
    const context = canvas.getContext('webgl2', { alpha: true, antialias: true });
    if (!context) {
      broken = true;
      box.classList.add('w3-off');
      box.removeAttribute('tabindex');
      box.setAttribute('role', 'group');
      box.setAttribute('aria-label', label);
      box.replaceChildren(h('p', null, 'Браузер не дал WebGL, поэтому вместо 3D — неподвижная схема. Числа и таблица ниже работают. Включите аппаратное ускорение в настройках браузера или откройте страницу в другом.'), fallback());
      return;
    }
    const css = getComputedStyle(box), color = (name) => new Color(css.getPropertyValue(`--${name}`).trim());
    const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    const scene = new Scene(), camera = new PerspectiveCamera(32, 1, 0.1, 100), sun = new DirectionalLight(0xffffff, 2), labels = [];
    camera.up.set(0, 0, 1);
    scene.add(new AmbientLight(0xffffff, 1.9), sun);
    const kit = {
      scene, color,
      paint: (c, opts) => new MeshLambertMaterial({ color: typeof c === 'string' ? color(c) : c, ...opts }),
      add(parent, geometry, material, x = 0, y = 0, z = 0) {
        const m = new Mesh(geometry, material);
        m.position.set(x, y, z);
        parent.add(m);
        return m;
      },
      /** Стрелка вдоль +X родителя. */
      arrow(parent, length, material, thick = 0.035) {
        const g = new Group(), head = thick * 6;
        const rod = kit.add(g, new CylinderGeometry(thick, thick, length - head, 12), material, (length - head) / 2);
        const tip = kit.add(g, new ConeGeometry(thick * 2.6, head, 16), material, length - head / 2);
        rod.rotation.z = tip.rotation.z = -Math.PI / 2;
        parent.add(g);
        return g;
      },
      /** Подпись, привязанная к точке родителя. */
      label(parent, str, c, x, y, z) {
        const at = new Object3D(), node = h('span', { class: 'w3-lb', 'data-c': c, 'aria-hidden': 'true' }, str);
        at.position.set(x, y, z);
        parent.add(at);
        box.append(node);
        labels.push({ at, node });
        return node;
      },
    };
    box.append(canvas);
    gl = { renderer, scene, camera, sun, labels, canvas, update: build(kit) };
    resize();
  };
  const close = () => {
    if (!gl) return;
    gl.scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    gl.renderer.dispose();
    gl.renderer.forceContextLoss();
    gl = null;
    box.replaceChildren();
  };
  const resize = () => {
    if (!gl || !box.clientWidth) return;
    gl.renderer.setSize(box.clientWidth, box.clientHeight);
    gl.camera.aspect = box.clientWidth / box.clientHeight;
    gl.camera.updateProjectionMatrix();
    request();
  };
  const at = new Vector3();
  const render = () => {
    const { renderer, scene, camera, sun, labels, update } = gl, a = eye.az * RAD, e = eye.el * RAD;
    update(state);
    const d = dist * Math.max(1, 1.25 / camera.aspect);
    camera.position.set(d * Math.cos(e) * Math.cos(a), d * Math.cos(e) * Math.sin(a), d * Math.sin(e));
    camera.lookAt(0, 0, 0);
    sun.position.copy(camera.position).add(at.set(0, 0, 6));
    renderer.render(scene, camera);
    const W = box.clientWidth, H = box.clientHeight;
    for (const { at: point, node } of labels) {
      point.getWorldPosition(at).project(camera);
      const w = node.offsetWidth / 2, ht = node.offsetHeight / 2;
      const x = clamp(((at.x + 1) / 2) * W, w + 2, W - w - 2), y = clamp(((1 - at.y) / 2) * H, ht + 2, H - ht - 2);
      node.style.transform = `translate(${x - w}px, ${y - ht}px)`;
    }
  };

  const turn = (da, de) => { eye.az = mod(eye.az + da, 360); eye.el = clamp(eye.el + de, -10, 89); request(); };
  let grab = null;
  box.addEventListener('pointerdown', (e) => { if (!broken && e.button === 0) { grab = [e.clientX, e.clientY]; box.setPointerCapture(e.pointerId); } });
  box.addEventListener('pointermove', (e) => {
    if (!grab) return;
    turn((grab[0] - e.clientX) * 0.5, (e.clientY - grab[1]) * 0.5);
    grab = [e.clientX, e.clientY];
  });
  for (const type of ['pointerup', 'pointercancel']) box.addEventListener(type, () => { grab = null; });
  box.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] }[e.key];
    if (d && !broken) { e.preventDefault(); turn(...d); }
  });

  // Удаление из DOM браузер тоже сообщает как «не видно», поэтому отдельная уборка не нужна.
  const theme = new MutationObserver(() => { if (gl) { close(); open(); } });
  new IntersectionObserver(([...list]) => {
    seen = list.at(-1).isIntersecting;
    if (seen) {
      if (!gl && !broken) open();
      theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
      request();
    } else {
      cancelAnimationFrame(raf);
      raf = last = 0;
      theme.disconnect();
      close();
    }
  }).observe(box);
  new ResizeObserver(resize).observe(box);

  return { box, request, draw(v) { state = v; request(); }, reset() { Object.assign(eye, home); request(); } };
};

/** Сектор кольца толщиной height, по центру плоскости Z = 0. */
const sector = (r0, r1, from, to, height) => {
  const shape = new Shape().absarc(0, 0, r1, from, to, false).absarc(0, 0, r0, to, from, true);
  return new ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 48 }).translate(0, 0, -height / 2);
};

// ───────────── IMU ─────────────
const imuScene = ({ scene, color, paint, add, arrow, label }) => {
  const grid = new GridHelper(6, 12, color('muted'), color('line'));
  grid.rotation.x = Math.PI / 2;
  grid.position.z = -1.9;
  scene.add(grid);
  const zero = arrow(scene, 2.2, paint('muted'), 0.02);
  zero.position.z = -1.88;
  label(scene, 'рыскание 0°', 'muted', 2.5, 0, -1.88);

  const board = new Group();
  scene.add(board);
  const pcb = new BoxGeometry(2.8, 1.9, 0.12);
  add(board, pcb, paint(color('accent').lerp(color('card'), 0.35)));
  board.add(new LineSegments(new EdgesGeometry(pcb), new LineBasicMaterial({ color: color('text') })));
  const chip = add(board, new BoxGeometry(0.62, 0.62, 0.2), paint(color('text').lerp(color('muted'), 0.35)), 0, 0, 0.16);
  add(chip, new CylinderGeometry(0.05, 0.05, 0.02, 16), paint('card'), 0.2, 0.2, 0.105).rotation.x = Math.PI / 2;
  for (const y of [-0.6, -0.3, 0, 0.3, 0.6]) add(board, new BoxGeometry(0.22, 0.16, 0.26), paint('warn'), -1.22, y, 0.1);
  for (const [c, name, rot, at] of [
    ['bad', 'X вперёд', [0, 0, 0], [2.3, 0, 0]],
    ['ok', 'Y влево', [0, 0, Math.PI / 2], [0, 1.95, 0]],
    ['accent', 'Z вверх', [0, -Math.PI / 2, 0], [0, 0, 1.75]],
  ]) {
    arrow(board, Math.max(...at) - 0.2, paint(c)).rotation.set(...rot);
    label(board, name, c, ...at);
  }

  // Сила опоры и ось рыскания — одна и та же вертикаль, она с платой не вращается.
  const up = arrow(scene, 2.35, paint('warn'), 0.05);
  up.rotation.y = -Math.PI / 2;
  add(scene, new CylinderGeometry(0.018, 0.018, 1.9, 8), paint('warn'), 0, 0, -0.95).rotation.x = Math.PI / 2;
  label(scene, 'сила опоры 1 g', 'warn', 0, 0, 2.5);
  return ({ q: [w, x, y, z] }) => board.quaternion.set(x, y, z, w);
};

const imuPicture = () => svg(300, 210, 'Плата с датчиком и осями: X вперёд, Y влево, Z вверх',
  path('M60 130L150 95L240 130L150 165Z', 'w-part'), path('M132 130L150 123L168 130L150 137Z', 'w-fill-ready'),
  path('M150 130L252 170M243 161L252 170L240 171', 'w-line w-thick w-e'), text(262, 188, 'X вперёд', 'w-tt'),
  path('M150 130L262 86M250 85L262 86L254 95', 'w-line w-thick w-b'), text(262, 76, 'Y влево', 'w-tt'),
  path('M150 130V28M144 39L150 28L156 39', 'w-line w-thick w-a'), text(150, 18, 'Z вверх, 1 g', 'w-tt'));

const SPIN = 45; // °/с

const imu = (el) => {
  const deg = (x) => `${fmt(Math.round(x) || 0, 0)}°`;
  let gyro = [0, 0, 0], q = null, seenQ = null, past = [], dir = 1, ui;
  const view = stage3d({
    label: 'Плата с датчиком, оси X, Y, Z и вертикальная сила опоры.', az: -40, el: 24, dist: 10.5, build: imuScene, fallback: imuPicture,
    tick(dt, now) {
      const { move } = v0;
      if (move !== 'none' && dt) {
        let a = v0[move] + dir * SPIN * dt;
        if (move === 'pitch') {
          if (Math.abs(a) > 90) { dir = -Math.sign(a); a = clamp(a, -90, 90); }
        } else if (a > 180) a -= 360;
        ui.set({ [move]: a });
      }
      // Скорость — по окну 0,2 с: шаги ползунка целые, по соседним кадрам числа прыгали бы.
      if (!dt) past = [{ t: now - 200, q: seenQ ?? q }];
      past.push({ t: now, q });
      while (past.length > 2 && past[1].t <= now - 200) past.shift();
      seenQ = q;
      const next = calc3d.gyro(past[0].q, q, (now - past[0].t) / 1000);
      const moving = next.some((x) => Math.abs(x) > 0.05);
      if (!moving) next.fill(0);
      if (next.some((x, i) => x !== gyro[i])) { gyro = next; ui.redraw(); }
      return moving || move !== 'none';
    },
  });
  let v0 = null;
  ui = app(el, {
    roll: range('Крен (вокруг X)', -180, 180, 1, 30, deg),
    pitch: range('Тангаж (вокруг Y)', -90, 90, 1, 0, deg),
    yaw: range('Рыскание, курс (вокруг Z)', -180, 180, 1, 0, deg),
    move: sel('Движение', [['none', 'Нет, кручу ползунками'], ['roll', `Крен, ${SPIN} °/с`], ['pitch', `Тангаж, ${SPIN} °/с`], ['yaw', `Рыскание, ${SPIN} °/с`]], 'none'),
  }, (v, u) => {
    v0 = v;
    q = calc3d.quat(v.roll, v.pitch, v.yaw);
    view.draw({ q });
    if (v.move !== 'pitch') dir = 1;
    const a = calc3d.accel(q), t = calc3d.tilt(a), yz = Math.hypot(a[1], a[2]);
    if (t.roll === null) {
      u.say('bad', `Плата стоит вертикально: ось X легла на вертикаль. Крен и рыскание теперь крутят её вокруг одной и той же линии — это gimbal lock. Y и Z показывают 0, крен из акселерометра не вычислить.${v.move === 'yaw' ? ' Гироскоп видит рыскание на оси X.' : ''}`);
    } else if (yz < 0.18) {
      u.say('warn', `Почти вертикаль: на Y и Z осталось мало. Шум всего 0,01 g сдвигает крен до ${fmt(Math.atan(0.01 / yz) / RAD, 0)}°. Доведите тангаж до ${v.pitch > 0 ? '' : '−'}90°.`);
    } else if (v.move === 'yaw') {
      u.say('info', 'Плата поворачивается, а числа акселерометра стоят: вертикаль для неё не сместилась. Поворот видит только гироскоп.');
    } else if (v.move !== 'none') {
      u.say('info', 'Гироскоп показывает скорость, пока плата движется. Акселерометр показывает новое положение вертикали.');
    } else u.say('info', 'Подвигайте крен и тангаж — 1 g перетекает между осями. Подвигайте рыскание — акселерометр не изменится.');
    const row = (name, i) => h('tr', null, h('td', null, name), h('td', null, fmt(Math.abs(a[i]) < 5e-4 ? 0 : a[i], 3)), h('td', null, fmt(Math.round(gyro[i]) || 0, 0)));
    return [
      h('table', { class: 'w-table w3-num' },
        h('thead', null, h('tr', null, h('th', null, 'Ось'), h('th', null, 'Акселерометр, g'), h('th', null, 'Гироскоп, °/с'))),
        h('tbody', null, row('X', 0), row('Y', 1), row('Z', 2))),
      stats(['Крен = atan2(ay, az)', t.roll === null ? 'не определён' : deg(t.roll), t.roll === null ? 'bad' : ''],
        ['Тангаж = atan2(−ax, √(ay² + az²))', deg(t.pitch)], ['Рыскание по акселерометру', 'не видно', 'warn']),
      p('Плюс — по правилу правой руки: крен поднимает левый край, тангаж опускает нос, рыскание поворачивает влево. Акселерометр показан без ускорений от самого движения.'),
    ];
  }, [
    ['Нос вниз на 90°', (u) => u.set({ pitch: 90, move: 'none' })],
    ['Ровно', (u) => u.set({ roll: 0, pitch: 0, yaw: 0, move: 'none' })],
    ['Вернуть камеру', () => view.reset()],
  ]);
  el.querySelector('.w-out').before(view.box);
};

// ───────────── BLDC ─────────────
const PHASES = ['A', 'B', 'C'];
const COLOR = { 1: 'bad', '-1': 'accent', 0: 'muted' };
const mark = (s) => (s > 0 ? '+' : s < 0 ? '−' : 'откл.');

const bldcScene = (pairs) => ({ scene, color, paint, add, arrow, label }) => {
  const teeth = 3 * pairs, steel = paint(color('muted').lerp(color('card'), 0.5)), high = 1.3;
  const wide = Math.min(1.35, ((2 * Math.PI * 2) / teeth) * 0.7);
  const coil = PHASES.map(() => paint('muted')), names = [];
  // Корпус вырезан со стороны камеры, чтобы были видны обмотки.
  add(scene, sector(3.05, 3.2, 0.1, 1.5 * Math.PI - 0.1, 1.9), paint('line'));
  add(scene, sector(2.7, 3.05, 0, 2 * Math.PI - 1e-3, high), steel);
  for (let i = 0; i < teeth; i++) {
    const g = new Group(), half = (Math.PI / teeth) * 0.86;
    g.rotation.z = (2 * Math.PI * i) / teeth;
    scene.add(g);
    add(g, new BoxGeometry(1.1, wide * 0.5, high), steel, 2.25);
    add(g, sector(1.62, 1.78, -half, half, high), steel);
    for (const x of [1.93, 2.13, 2.33, 2.53]) add(g, new BoxGeometry(0.16, wide * 0.86, high + 0.36), coil[i % 3], x);
    names.push(label(g, '', 'muted', 2.35, 0, high / 2 + 0.45));
  }

  const rotor = new Group();
  scene.add(rotor);
  add(rotor, sector(0.2, 1.2, 0, 2 * Math.PI - 1e-3, high), steel);
  add(rotor, new CylinderGeometry(0.2, 0.2, 2.1, 24), paint('text'), 0, 0, -0.2).rotation.x = Math.PI / 2;
  const half = Math.PI / (2 * pairs), north = paint('ok'), south = paint(color('muted').lerp(color('text'), 0.25));
  for (let i = 0; i < 2 * pairs; i++) {
    const a = 2 * half * i;
    add(rotor, sector(1.2, 1.54, a - half * 0.94, a + half * 0.94, high), i % 2 ? south : north);
    label(rotor, i % 2 ? 'S' : 'N', i % 2 ? 'muted' : 'ok', 1.38 * Math.cos(a), 1.38 * Math.sin(a), high / 2 + 0.05);
  }
  const mine = arrow(rotor, 1.2, north, 0.06);
  mine.position.z = 0.95;
  const field = arrow(scene, 1.65, paint('warn'), 0.06);
  field.position.z = 1.1;
  return ({ m, mech }) => {
    const start = -150 / pairs;
    rotor.rotation.z = (mech + start) * RAD;
    field.rotation.z = (mech + start + m.lead / pairs) * RAD;
    PHASES.forEach((f, i) => { const c = COLOR[m.sign[f]]; coil[i].color.copy(color(c)); });
    names.forEach((node, i) => {
      const f = PHASES[i % 3], s = m.sign[f];
      node.textContent = s ? f + mark(s) : f;
      node.dataset.c = COLOR[s];
    });
  };
};

/** Шаг 1 при одной паре полюсов: поле под −30°, ротор — под −120°. */
const bldcPicture = () => {
  const at = (r, deg) => [150 + r * Math.cos(deg * RAD), 125 - r * Math.sin(deg * RAD)];
  const ray = (r, deg, cls) => {
    const [x, y] = at(r, deg), [x1, y1] = at(r - 11, deg + 8), [x2, y2] = at(r - 11, deg - 8);
    return path(`M150 125L${x} ${y}M${x1} ${y1}L${x} ${y}L${x2} ${y2}`, `w-line w-thick ${cls}`);
  };
  const ring = (r, cls) => path(`M${150 - r} 125a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`, cls);
  return svg(300, 250, 'Разрез мотора на шаге 1: ток входит в A и выходит из B, поле статора опережает ротор на 90 градусов',
    ring(112, 'w-part'), ring(58, 'w-line w-m'),
    [['A+', 0, 'w-fill-bad'], ['B−', 120, 'w-fill-a'], ['C', 240, 'w-fill-ready']].map(([name, deg, cls]) => {
      const [x, y] = at(85, deg);
      return [rect(x - 19, y - 15, 38, 30, 'w-part'), rect(x - 19, y - 15, 38, 5, cls), text(x, y + 9, name, 'w-tt')];
    }),
    ray(54, -30, 'w-c'), ray(54, -120, 'w-b'), text(212, 168, 'поле', 'w-t'), text(128, 162, 'N', 'w-tt', 'end'), line(150, 125, 150, 125, 'w-line'));
};

const bldc = (el) => {
  const TURN = 72; // электрических градусов в секунду
  let v0 = null, ui, shown = null, wait = 0;
  const holder = h('div'); // сцена зависит от числа пар полюсов: меняется число — собираем её заново
  const jump = (n) => {
    const step = Math.floor((v0.mech * v0.pairs) / 60 + 1e-9) + n;
    return mod(((step + 0.5) * 60) / v0.pairs, 360);
  };
  const tick = (dt) => {
    if (!v0.auto) return false;
    if (still()) {
      wait += dt;
      if (wait >= 1) { wait = 0; ui.set({ mech: jump(1) }); }
    } else if (dt) ui.set({ mech: mod(v0.mech + (TURN * dt) / v0.pairs, 360) });
    return true;
  };
  const scenes = (pairs) => stage3d({
    label: 'Мотор в разрезе: снаружи обмотки фаз A, B, C, внутри ротор с магнитами, стрелки полей статора и ротора.',
    az: -45, el: 58, dist: 12.5, build: bldcScene(pairs), fallback: bldcPicture, tick,
  });
  let view = null;
  ui = app(el, {
    mech: range('Угол вала (механический)', 0, 360, 1, 15, (x) => `${fmt(x, 0)}°`),
    pairs: range('Пары полюсов ротора', 1, 4, 1, 2, (n) => `${n} (магнитов ${2 * n}, катушек ${3 * n})`),
    auto: check('Вращать', false),
  }, (v, u) => {
    v0 = v;
    if (shown !== v.pairs) { shown = v.pairs; view = scenes(v.pairs); holder.replaceChildren(view.box); }
    const m = calc3d.bldc(v.mech, v.pairs), off = PHASES.find((f) => !m.sign[f]);
    view.draw({ m, mech: v.mech });
    u.say('info', v.auto
      ? 'Поле статора стоит на месте 60 электрических градусов, ротор его догоняет. Затем переключается одна из фаз, и поле снова уходит вперёд.'
      : `Шаг ${m.step + 1}: ток входит в ${m.plus} и выходит из ${m.minus}, фаза ${off} отключена. Поле статора впереди ротора на ${fmt(m.lead, 0)}° электрических, поэтому ротор тянется против часовой стрелки.`);
    const cell = (s) => h('td', { class: s > 0 ? 'w3-plus' : s < 0 ? 'w3-minus' : 'w-mut' }, mark(s));
    return [
      legend(['w-fill-bad', 'фаза +: ток входит'], ['w-fill-a', 'фаза −: ток выходит'], ['w-fill-ready', 'фаза отключена'],
        ['w-fill-warn', 'поле статора'], ['w-fill-ok', 'поле ротора, магнит N']),
      stats(['Электрический угол', `${fmt(m.elec, 0)}°`], ['Механический угол', `${fmt(v.mech, 0)}°`],
        ['Между полями', `${fmt(m.lead, 0)}° эл. = ${fmt(m.lead / v.pairs, 0)}° мех.`], ['Момент, % от наибольшего', `${fmt(m.torque * 100, 0)} %`]),
      h('table', { class: 'w-table w3-steps' },
        h('thead', null, h('tr', null, ['Шаг', 'Эл. угол', ...PHASES].map((x) => h('th', null, x)))),
        h('tbody', null, STEPS.map(([plus, minus], i) => h('tr', i === m.step ? { class: 'w-tr-on', 'aria-current': 'step' } : null,
          h('td', null, i + 1), h('td', null, `${i * 60}–${i * 60 + 60}°`), PHASES.map((f) => cell(f === plus ? 1 : f === minus ? -1 : 0)))))),
      p(`За оборот вала шесть шагов повторяются ${v.pairs === 1 ? '1 раз' : `${v.pairs} раза`}: электрический угол = механический × ${v.pairs}. Ноль отсчёта — начало шага 1. Модель упрощена: на пару полюсов три катушки, у настоящих моторов бывает иначе.`),
    ];
  }, [
    ['Следующий шаг', (u) => u.set({ mech: jump(1), auto: false })],
    ['Предыдущий шаг', (u) => u.set({ mech: jump(-1), auto: false })],
    ['Вернуть камеру', () => view.reset()],
  ]);
  el.querySelector('.w-out').before(holder);
};

export const widgets = {
  '3d-imu': {
    title: 'Крен, тангаж, рыскание',
    about: 'Наклоняйте плату ползунками и смотрите, что показывают акселерометр и гироскоп. Саму сцену вращайте мышью или пальцем.',
    mount: imu,
  },
  '3d-bldc': {
    title: 'Бесколлекторный мотор: шесть шагов',
    about: 'Переключайте шаги и смотрите, как поле обмоток уходит вперёд, а ротор его догоняет. Саму сцену вращайте мышью или пальцем.',
    mount: bldc,
  },
};
