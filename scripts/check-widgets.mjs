// Проверка расчётов интерактивов на известных значениях: node scripts/check-widgets.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calc, widgets } from '../src/widgets.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`);
const ascii = (s) => [...s].map((c) => c.charCodeAt(0));

// Состав: ровно список из FORMAT.md.
const spec = readFileSync(new URL('../FORMAT.md', import.meta.url), 'utf8').split('## Интерактивы')[1].split('\n##')[0];
assert.deepEqual(Object.keys(widgets).sort(), [...spec.matchAll(/`([a-z0-9]+)`/g)].map((m) => m[1]).sort());
for (const w of Object.values(widgets)) assert.ok(w.title && w.about && w.mount);

// CRC: контрольные значения для «123456789».
for (const [name, want] of [['CRC-8', 0xf4], ['CRC-16/CCITT-FALSE', 0x29b1], ['CRC-16/MODBUS', 0x4b37], ['CRC-32', 0xcbf43926]]) {
  assert.equal(calc.crc(ascii('123456789'), name).crc, want, name);
}
assert.equal(calc.crc(ascii('123456789'), 'CRC-8').steps.length, 72);

// Таймер, ШИМ.
near(calc.timerFreq(84e6, 8399, 9999), 1);
for (const [clk, f] of [[84e6, 1], [16e6, 1000], [180e6, 7], [90e6, 1e6]]) {
  const b = calc.timerFit(clk, f);
  assert.ok(b.psc <= 65535 && b.arr <= 65535);
  near(calc.timerFreq(clk, b.psc, b.arr) / f, 1, 1e-6);
}
assert.deepEqual(calc.pwm(30, 9), { ccr: 3, duty: 30 });
assert.equal(calc.pwm(30, 3).duty, 25);

// Электрика.
near(calc.ledCurrent(3.3, 2, 330), 0.0039394, 1e-7);
assert.equal(calc.ledCurrent(1.8, 2, 330), 0);
assert.equal(calc.e24(10, 100).length, 25);
assert.ok(calc.e24(100, 1e6).includes(4700));
near(calc.divider(12, 30e3, 10e3), 3);
assert.equal(calc.adc(1.65, 3.3, 12), 2048);
assert.equal(calc.adc(5, 3.3, 12), 4095);
near(calc.rcCharge(1, 1, 1), 0.63212, 1e-5);
near(calc.rcDischarge(1, 1, 1), 0.36788, 1e-5);

// UART: 16 МГц и 115200 → BRR 0x8B, −0,08 %; 8N1 терпит чуть меньше ±5 % к концу кадра.
const u = calc.uartBrr(16e6, 115200);
assert.equal(u.brr, 0x8b);
near(u.err, -0.0799, 1e-3);
const U = calc.uartFrame(0x55, '8N1');
assert.deepEqual(U.map((b) => b.level), [0, 1, 0, 1, 0, 1, 0, 1, 0, 1]);
assert.equal(calc.uartFrame(0x43, '8E1')[9].level, 1);
assert.equal(calc.uartFrame(0x43, '8O1')[9].level, 0);
for (const e of [-4.5, 0, 4.5]) {
  const r = calc.uartReceive(U, e);
  assert.ok(r.byte === 0x55 && !r.framing, `ошибка ${e} %`);
}
assert.ok(calc.uartReceive(U, -8).framing);
assert.notEqual(calc.uartReceive(U, 8).byte, 0x55);
for (const f of ['8E1', '8O1']) assert.equal(calc.uartReceive(calc.uartFrame(0x43, f), 0).parity, false);

// I²C, SPI, CAN.
const rd = calc.i2c({ addr: 0x68, reg: 0x75, data: 0x68, read: true, present: true });
assert.deepEqual(rd.map((x) => x.byte ?? x.k), ['S', 0xd0, 0x75, 'Sr', 0xd1, 0x68, 'P']);
assert.equal(rd[5].ack, false);
assert.equal(calc.i2c({ addr: 0x68, reg: 0, data: 0, read: true, present: false }).length, 3);
assert.deepEqual([0, 1, 2, 3].map((m) => calc.spi(0, m).edge), ['rise', 'fall', 'fall', 'rise']);
for (const m of [0, 1, 2, 3]) {
  const { sck, samples, edge, start } = calc.spi(0xa5, m);
  for (const [i, t] of samples.entries()) {
    assert.ok(edge === 'rise' ? sck[t] > sck[t - 1] : sck[t] < sck[t - 1], `режим ${m}: выборка на нужном фронте`);
    assert.equal(t, start + 2 * i + 1, 'выборка в середине бита');
  }
}
assert.deepEqual([calc.spiMatch(0, 0), calc.spiMatch(0, 3), calc.spiMatch(0, 1)], ['ok', 'idle', 'race']);
assert.deepEqual(calc.can([0x65d, 0x65a, 0x67f]).winners, [1]);
assert.deepEqual(calc.can([0x65d, 0x65a, 0x67f]).lostAt, [8, null, 5]);
assert.deepEqual(calc.can([5, 5]).winners, [0, 1]);

// Раскладка по ARM EABI.
const size = (t, packed) => calc.layout(t, packed).size;
assert.equal(size(['uint8_t', 'uint32_t', 'uint8_t', 'uint16_t']), 12);
assert.equal(size(['uint32_t', 'uint16_t', 'uint8_t', 'uint8_t']), 8);
assert.equal(size(['uint8_t', 'uint64_t']), 16);
assert.equal(size(['uint8_t', 'void *']), 8);
assert.equal(size(['uint8_t', 'uint64_t'], true), 9);
assert.equal(calc.layout(['uint32_t', 'uint8_t']).pad, 3);

// Порядок байтов.
assert.deepEqual(calc.toBytes(0x12345678, 4, 'le'), [0x78, 0x56, 0x34, 0x12]);
assert.equal(calc.fromBytes(calc.toBytes(0xfedcba98, 4, 'be'), 'le'), 0x98badcfe);

// Кольцевой буфер.
const r = calc.ring(4);
assert.deepEqual([1, 2, 3, 4].map((x) => calc.ringPut(r, x, false)), [true, true, true, false]);
assert.deepEqual([calc.ringCount(r), r.lost, calc.ringGet(r)], [3, 1, 1]);
assert.ok(calc.ringPut(r, 5, false));
calc.ringPut(r, 6, true);
assert.deepEqual([calc.ringGet(r), calc.ringGet(r), calc.ringGet(r), calc.ringGet(r)], [3, 5, 6, null]);

// Дребезг.
assert.deepEqual(calc.debounce([0, 1, 0, 1, 1, 1, 0, 1], 3), [0, 0, 0, 0, 0, 1, 1, 1]);
assert.equal(calc.rises([0, 1, 0, 1, 1]), 2);

// Планировщик: без наследования ответ H растёт вместе с M, с наследованием — нет.
const resp = (m, inh) => calc.sched(4, m, inh).response;
assert.equal(resp(10, false) - resp(2, false), 8);
assert.equal(resp(10, true), resp(0, true));
assert.equal(resp(0, true), 6); // 1 до мьютекса + 2 остатка L + 2 + 1
for (const c of [3, 8]) for (const m of [0, 14]) for (const inh of [true, false]) {
  const q = calc.sched(c, m, inh);
  const busy = (x) => x.log.filter((s) => s === 'run' || s === 'crit').length;
  assert.deepEqual([busy(q.H), busy(q.M), busy(q.L)], [4, m, c + 2]);
}

// Батарея: 1 мА постоянно от 1000 мА·ч — 1000 часов.
near(calc.battery({ cap: 1000, active: 1, ta: 1, period: 1, sleep: 0 }).hours, 1000, 1e-6);
near(calc.battery({ cap: 1000, active: 10, ta: 1, period: 10, sleep: 0 }).avg, 1);

// PID: ошибка P-регулятора = цель / (1 + 2P); интеграл её убирает; защита уменьшает выброс.
near(calc.pid({ kp: 1, ki: 0, kd: 0, target: 60 }).error, 20, 0.1);
near(calc.pid({ kp: 4, ki: 3, kd: 0.8 }).error, 0, 0.1);
assert.ok(calc.pid({ kp: 8, ki: 0, kd: 1.5 }).overshoot < calc.pid({ kp: 8, ki: 0, kd: 0 }).overshoot);
assert.ok(calc.pid({ kp: 2, ki: 4, kd: 0, antiwindup: false }).overshoot > calc.pid({ kp: 2, ki: 4, kd: 0 }).overshoot);
assert.ok(calc.pid({ kp: 1, ki: 5, kd: 0 }).swing > 6);

// Фильтры.
assert.deepEqual(calc.sma([3, 6, 9, 12], 3), [3, 4.5, 6, 9]);
assert.deepEqual(calc.ema([0, 10, 10], 0.5), [0, 5, 7.5]);
assert.deepEqual(calc.median([5, 5, 99, 5, 5], 3), [5, 5, 5, 5, 5]);
near(calc.rms([0, 0], [3, 3]), 3);

// Радио: 1 км на 2440 МГц — 100,19 дБ.
near(calc.fspl(1, 2440), 100.19, 0.01);
near(calc.fspl(2, 868) - calc.fspl(1, 868), 6.02, 0.01);

// Биты.
assert.equal(calc.bits(0, 'set', 31, 1, 0).next, 0x80000000);
assert.equal(calc.bits(0xffffffff, 'clear', 31, 1, 0).next, 0x7fffffff);
assert.equal(calc.bits(0xa8000000, 'write', 10, 2, 1).next, 0xa8000400);
assert.equal(calc.bits(0xa8000000, 'write', 10, 2, 1).code, 'REG = (REG & ~(0x3u << 10))\n    | (0x1u << 10);');
assert.equal(calc.bits(0xa8000000, 'read', 30, 2, 0).result, 2);

console.log('Интерактивы: расчёты верны');
