// Проверка расчётов 3D-интерактивов: node scripts/check-widgets-3d.mjs
import assert from 'node:assert/strict';
import { Euler, Quaternion, Vector3 } from 'three';
import { calc3d } from '../src/widgets-3d.js';

const RAD = Math.PI / 180;
const near = (a, b, eps = 1e-9, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} ≠ ${b}`);
const all = (a, b, eps) => a.forEach((x, i) => near(x, b[i], eps));
const { quat, accel, tilt, gyro, bldc, STEPS } = calc3d;

// Числа из урока ctrl-imu.
all(accel(quat(0, 0, 0)), [0, 0, 1]);
all(accel(quat(30, 0, 0)), [0, 0.5, Math.cos(30 * RAD)]);
near(tilt([0, -0.34, 0.94]).roll, -20, 0.2);
near(tilt([-0.5, 0, 0.866]).pitch, 30, 0.01);

// Формулы урока возвращают заданные углы; рыскание на акселерометр не влияет; поворот тот же, что у three.
for (let r = -170; r <= 170; r += 10) for (let p = -85; p <= 85; p += 5) for (const y of [-120, 0, 77]) {
  const q = quat(r, p, y), a = accel(q), t = tilt(a);
  near(t.roll, r, 1e-6); near(t.pitch, p, 1e-6); near(Math.hypot(...a), 1);
  all(a, accel(quat(r, p, 0)));
  const three = new Quaternion().setFromEuler(new Euler(r * RAD, p * RAD, y * RAD, 'ZYX'));
  near(Math.abs(three.dot(new Quaternion(q[1], q[2], q[3], q[0]))), 1);
  all(new Vector3(0, 0, 1).applyQuaternion(three.invert()).toArray(), a);
}

// Знаки: крен + поднимает левый край (Y), тангаж + опускает нос (X), рыскание + ведёт нос влево.
const turn = (v, r, p, y) => { const q = quat(r, p, y); return new Vector3(...v).applyQuaternion(new Quaternion(q[1], q[2], q[3], q[0])); };
assert.ok(turn([0, 1, 0], 20, 0, 0).z > 0 && turn([1, 0, 0], 0, 20, 0).z < 0 && turn([1, 0, 0], 0, 0, 20).y > 0);

// Тангаж ±90°: крен не определён, положение зависит только от разности (суммы) крена и рыскания.
for (const s of [1, -1]) {
  assert.equal(tilt(accel(quat(40, 90 * s, 10))).roll, null);
  near(tilt(accel(quat(40, 90 * s, 10))).pitch, 90 * s, 1e-6);
  all(quat(40, 90 * s, 10), quat(55, 90 * s, 10 + 15 * s));
}

// Гироскоп: оси, знак и согласие с quat_step из урока.
all(gyro(quat(0, 0, 0), quat(0, 0, 9), 0.2), [0, 0, 45], 1e-6);
all(gyro(quat(0, 90, 0), quat(0, 90, 9), 0.2), [-45, 0, 0], 1e-6);
all(gyro(quat(30, 0, 0), quat(30, 0, 9), 0.2), [0, 45 * Math.sin(30 * RAD), 45 * Math.cos(30 * RAD)], 1e-6);
all(gyro(quat(179, 0, 0), quat(-179, 0, 0), 0.1), [20, 0, 0], 1e-6);
let q = quat(20, -35, 60);
const goal = quat(28, -30, 71), w = gyro(q, goal, 1).map((x) => x * RAD), n = 20000;
for (let i = 0; i < n; i++) {
  const k = 0.5 / n, [a, x, y, z] = q, [gx, gy, gz] = w;
  const next = [a + k * (-x * gx - y * gy - z * gz), x + k * (a * gx + y * gz - z * gy), y + k * (a * gy - x * gz + z * gx), z + k * (a * gz + x * gy - y * gx)];
  q = next.map((c) => c / Math.hypot(...next));
}
all(q, goal, 1e-6);

// BLDC: таблица 4 из Microchip AN885 (против часовой), её строка 2 — наш шаг 1.
const an885 = ['0-+', '+-0', '+0-', '0+-', '-+0', '-0+'];
const row = ([plus, minus]) => ['A', 'B', 'C'].map((f) => (f === plus ? '+' : f === minus ? '-' : '0')).join('');
assert.deepEqual(STEPS.map(row), [...an885.slice(1), an885[0]]);
for (const pairs of [1, 2, 3, 4, 7]) for (let mech = 0.25; mech < 360; mech += 0.5) {
  const m = bldc(mech, pairs);
  near(m.elec, (mech * pairs) % 360, 1e-9);
  assert.equal(m.step, Math.floor(m.elec / 60));
  assert.ok(m.lead >= 60 - 1e-9 && m.lead <= 120 + 1e-9, 'поле впереди ротора на 60–120°');
  near(m.field, (330 + 60 * m.step) % 360, 1e-9);
  assert.ok(m.torque > 0.866);
}
near(bldc(30, 1).lead, 90);
STEPS.forEach(([p1, m1], i) => { const [p2, m2] = STEPS[(i + 1) % 6]; assert.equal((p1 !== p2) + (m1 !== m2), 1, 'за шаг меняется один ключ'); });

console.log('3D-интерактивы: расчёты верны');
