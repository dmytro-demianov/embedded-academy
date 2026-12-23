// Проверка монтажных схем обязана ловить то, что сожжёт плату: каждая неверная схема должна дать свою ошибку.
import assert from 'node:assert/strict'
import { model, renderWiring } from './wiring.mjs'

const pot = { type: 'pot', id: 'pot', at: 'h4' }
const bme = { board: 'nucleo', rows: 9, use: { D15: 'I2C1_SCL', D14: 'I2C1_SDA' }, parts: [{ id: 'bme', type: 'bme280', at: 'h3' }],
  wires: [['3V3', 'L+1'], ['GND', 'L-2'], ['L+3', 'f3'], ['L-4', 'f4'], ['D15', 'f5'], ['D14', 'f6'], ['L+7', 'f7'], ['L-8', 'f8']] }
const wires = (...list) => ({ board: 'nucleo', rows: 12, wires: list })
const swap = (from, to) => ({ ...bme, wires: bme.wires.map(w => w.map(x => x === from ? to : x)) })
const drop = i => ({ ...bme, wires: bme.wires.toSpliced(i, 1) })

assert.deepEqual(model(bme).errors, [])
const page = []
assert.match(renderWiring(JSON.stringify({ title: 'BME280', ...bme }), page), /Питание — последним: провода 1, 3 и 7/)
assert.deepEqual(page, [])

for (const [want, spec] of [
  [/короткое замыкание/, wires(['3V3', 'a1'], ['GND', 'b1'])],
  [/два источника/, wires(['3V3', 'a1'], ['5V', 'b1'])],
  [/BME280 VCC: питание 5 В/, swap('3V3', '5V')],
  [/PA5 терпит до 3,6 В, а в цепи 5 В/, { ...wires(['5V', 'a1'], ['D13', 'b1']), use: { D13: 'GPIO вход' } }],
  [/PA0 терпит до 3,6 В, а в цепи 5 В/, { ...wires(['5V', 'f4'], ['A0', 'f5'], ['GND', 'f6'], ['5V', 'g5']), use: { A0: 'ADC1_IN0' }, parts: [pot] }],
  [/GPIO4 терпит до 3,6 В, а в цепи 5 В/, { ...wires(['5V', 'a1'], ['GPIO4', 'b5']), board: 'esp32', use: { GPIO4: 'GPIO вход' }, parts: [{ id: 'R1', type: 'resistor', pins: ['c1', 'c5'] }] }],
  [/выход .* соединён с питанием или землёй/, { ...wires(['GND', 'a1'], ['D7', 'b1']), use: { D7: 'GPIO выход' } }],
  [/два выхода на одном проводе/, { ...wires(['D7', 'D8']), use: { D7: 'GPIO выход', D8: 'USART1_TX' } }],
  [/не трогать/, { ...wires(['PA13', 'a1']), use: { PA13: 'GPIO вход' } }],
  [/не трогать/, { ...wires(['GPIO35', 'a1']), board: 'esp32', use: { GPIO35: 'GPIO вход' } }],
  [/функции I2C1_SCL у вывода PA8 нет/, { ...wires(['D7', 'a1']), use: { D7: 'I2C1_SCL' } }],
  [/«PB11» — ни вывод/, wires(['PB11', 'a1'])],
  [/занято дважды/, wires(['3V3', 'a1'], ['5V', 'a1'])],
  [/GND: нет соединения с землёй/, drop(3)],
  [/CSB: вывод висит/, drop(6)],
  [/нет резистора/, { ...wires(['3V3', 'a1'], ['GND', 'a5']), parts: [{ id: 'D1', type: 'led', pins: ['c1', 'c5'] }] }],
  [/полоска должна/, { ...wires(['3V3', 'a1'], ['GND', 'a5']), parts: [{ id: 'D1', type: 'diode', pins: ['c1', 'c5'] }] }],
  [/плюс — к питанию/, { ...wires(['3V3', 'a1'], ['GND', 'a5']), parts: [{ id: 'C1', type: 'ecap', pins: ['c5', 'c1'] }] }],
]) {
  const { errors } = model(spec)
  assert.ok(errors.some(e => want.test(e)), `${want} не поймана, есть: ${errors.join('; ') || 'ошибок нет'}`)
}
console.log('Монтажные схемы: неверные соединения ловятся')
