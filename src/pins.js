// Выводы плат и деталей: источник для карт выводов (widgets-pins.js) и проверки монтажных схем (scripts/wiring.mjs).
// Nucleo-F446RE: UM1724 Rev 17 (рис. 24, табл. 10, 19, 29), DS10693 Rev 11 (табл. 10, 11, 13, 17), схема MB1136 C-05.
// ESP32-S3-DevKitC-1: руководства v1.0 и v1.1, схема v1.1, даташит ESP32-S3 v2.2 (табл. 2-4, 2-8, 3-1, 5-4), даташит WROOM-1.

const words = (s) => s.trim().split(/\s+/);

// ───────────── Nucleo-F446RE ─────────────
/** «функция:AF»; без номера — аналоговая, включается режимом analog. */
const STM = {
  PA0: 'ADC1_IN0 TIM2_CH1:1 TIM5_CH1:2 USART2_CTS:7 UART4_TX:8',
  PA1: 'ADC1_IN1 TIM2_CH2:1 TIM5_CH2:2 USART2_RTS:7 UART4_RX:8',
  PA2: 'ADC1_IN2 TIM2_CH3:1 TIM5_CH3:2 TIM9_CH1:3 USART2_TX:7',
  PA3: 'ADC1_IN3 TIM2_CH4:1 TIM5_CH4:2 TIM9_CH2:3 USART2_RX:7',
  PA4: 'ADC1_IN4 DAC_OUT1 SPI1_NSS:5 SPI3_NSS:6',
  PA5: 'ADC1_IN5 DAC_OUT2 TIM2_CH1:1 TIM8_CH1N:3 SPI1_SCK:5',
  PA6: 'ADC1_IN6 TIM3_CH1:2 SPI1_MISO:5 TIM13_CH1:9',
  PA7: 'ADC1_IN7 TIM1_CH1N:1 TIM3_CH2:2 TIM8_CH1N:3 SPI1_MOSI:5 TIM14_CH1:9',
  PA8: 'TIM1_CH1:1 I2C3_SCL:4 MCO1:0',
  PA9: 'TIM1_CH2:1 SPI2_SCK:5 USART1_TX:7',
  PA10: 'TIM1_CH3:1 USART1_RX:7',
  PA11: 'TIM1_CH4:1 USART1_CTS:7 CAN1_RX:9 OTG_FS_DM:10',
  PA12: 'USART1_RTS:7 CAN1_TX:9 OTG_FS_DP:10',
  PA13: 'SWDIO:0',
  PA14: 'SWCLK:0',
  PA15: 'TIM2_CH1:1 SPI1_NSS:5 SPI3_NSS:6 JTDI:0',
  PB0: 'ADC1_IN8 TIM1_CH2N:1 TIM3_CH3:2 TIM8_CH2N:3',
  PB1: 'ADC1_IN9 TIM1_CH3N:1 TIM3_CH4:2 TIM8_CH3N:3',
  PB2: 'TIM2_CH4:1',
  PB3: 'SWO:0 TIM2_CH2:1 I2C2_SDA:4 SPI1_SCK:5 SPI3_SCK:6',
  PB4: 'TIM3_CH1:2 I2C3_SDA:4 SPI1_MISO:5 SPI3_MISO:6 NJTRST:0',
  PB5: 'TIM3_CH2:2 SPI1_MOSI:5 SPI3_MOSI:6 CAN2_RX:9',
  PB6: 'TIM4_CH1:2 I2C1_SCL:4 USART1_TX:7 CAN2_TX:9',
  PB7: 'TIM4_CH2:2 I2C1_SDA:4 USART1_RX:7',
  PB8: 'TIM4_CH3:2 TIM10_CH1:3 I2C1_SCL:4 CAN1_RX:9',
  PB9: 'TIM4_CH4:2 TIM11_CH1:3 I2C1_SDA:4 SPI2_NSS:5 CAN1_TX:9',
  PB10: 'TIM2_CH3:1 I2C2_SCL:4 SPI2_SCK:5 USART3_TX:7',
  PB12: 'SPI2_NSS:5 CAN2_RX:9',
  PB13: 'TIM1_CH1N:1 SPI2_SCK:5 USART3_CTS:7 CAN2_TX:9',
  PB14: 'TIM1_CH2N:1 TIM8_CH2N:3 SPI2_MISO:5 USART3_RTS:7 TIM12_CH1:9',
  PB15: 'TIM1_CH3N:1 TIM8_CH3N:3 SPI2_MOSI:5 TIM12_CH2:9',
  PC0: 'ADC1_IN10',
  PC1: 'ADC1_IN11 SPI3_MOSI:5 SPI2_MOSI:7',
  PC2: 'ADC1_IN12 SPI2_MISO:5',
  PC3: 'ADC1_IN13 SPI2_MOSI:5',
  PC4: 'ADC1_IN14',
  PC5: 'ADC1_IN15 USART3_RX:7',
  PC6: 'TIM3_CH1:2 TIM8_CH1:3 USART6_TX:8',
  PC7: 'TIM3_CH2:2 TIM8_CH2:3 SPI2_SCK:5 USART6_RX:8',
  PC8: 'TIM3_CH3:2 TIM8_CH3:3',
  PC9: 'TIM3_CH4:2 TIM8_CH4:3 I2C3_SDA:4 MCO2:0',
  PC10: 'SPI3_SCK:6 USART3_TX:7 UART4_TX:8',
  PC11: 'SPI3_MISO:6 USART3_RX:7 UART4_RX:8',
  PC12: 'I2C2_SDA:4 SPI3_MOSI:6 UART5_TX:8',
  PC13: '', PC14: '', PC15: '', PH0: '', PH1: '',
  PD2: 'UART5_RX:8',
};
/** [совет, чем занят, пояснение]; чего здесь нет — свободен. */
const STM_NOTES = {
  PA2: ['stop', 'ST-LINK UART (USART2_TX)', 'Занят консолью. К контакту D1 и к CN10-35 по умолчанию не подведён: площадка SB63 разомкнута. Для второго порта берите USART1: PA9 и PA10.'],
  PA3: ['stop', 'ST-LINK UART (USART2_RX)', 'Занят консолью: на этой линии уже есть передатчик ST-LINK. К контакту D0 и к CN10-37 по умолчанию не подведён: площадка SB62 разомкнута.'],
  PA4: ['care', '', 'Только до 3,3 В в любом режиме.'],
  PA5: ['care', 'светодиод LD2', 'Любой сигнал на этом выводе виден на LD2, а светодиод немного нагружает линию. Только до 3,3 В в любом режиме.'],
  PA13: ['stop', 'отладка SWD (SWDIO)', 'Через него ST-LINK прошивает чип. Займёте — потеряете связь с отладчиком.'],
  PA14: ['stop', 'отладка SWD (SWCLK)', 'Через него ST-LINK прошивает чип. Займёте — потеряете связь с отладчиком.'],
  PA15: ['care', '', 'После сброса это линия JTAG с подтяжкой к питанию. При отладке по SWD её можно занять.'],
  PB2: ['care', '', 'Это ещё и BOOT1: читается при старте, если на BOOT0 единица.'],
  PB3: ['care', 'SWO — вывод трассировки в ST-LINK', 'Свободен, если вы не пользуетесь SWO.'],
  PB4: ['care', '', 'После сброса это линия JTAG с подтяжкой к питанию. При отладке по SWD её можно занять.'],
  PC13: ['care', 'кнопка B1', 'Нажатие соединяет вывод с землёй, поэтому выходом его не делайте. Нагрузка — не больше 3 мА.'],
  PC14: ['stop', 'кварц 32 кГц', 'На платах MB1136 C-02 и новее до разъёма не доведён.'],
  PC15: ['stop', 'кварц 32 кГц', 'На платах MB1136 C-02 и новее до разъёма не доведён.'],
  PH0: ['stop', 'такты 8 МГц от ST-LINK', 'На платах MB1136 C-02 и новее сюда приходит частота для чипа.'],
  PH1: ['stop', '', 'На платах MB1136 C-02 и новее до разъёма не доведён.'],
};
const STM_POWER = {
  '3V3': { kind: 'src', v: 3.3, level: 'care', note: 'Выход 3,3 В для датчиков и модулей. От USB вся плата вместе с модулями может брать не больше 300 мА. Своё напряжение сюда не подавайте.' },
  '5V': { kind: 'src', v: 5, level: 'care', note: 'Выход 5 В. Мотор отсюда не питайте. Случайно коснётесь соседнего вывода — 5 В попадут в чип.' },
  GND: { kind: 'gnd', level: 'ok', note: 'Земля. Все GND на плате соединены. Земли всех устройств схемы соединяют вместе.' },
  AGND: { kind: 'gnd', level: 'ok', note: 'Аналоговая земля, на плате соединена с GND.' },
  VIN: { kind: 'in', level: 'stop', note: 'Вход внешнего питания 7–12 В. Нужна перестановка перемычки JP5. При питании от USB не трогайте.' },
  E5V: { kind: 'in', level: 'stop', note: 'Вход внешних 5 В. Нужна перестановка перемычки JP5. При питании от USB не трогайте.' },
  U5V: { kind: 'src', v: 5, level: 'stop', note: '5 В прямо с USB, до ограничителя. Берите 5V.' },
  VDD: { kind: 'src', v: 3.3, level: 'stop', note: 'Питание самого чипа. Для модулей берите 3V3.' },
  AVDD: { kind: 'src', v: 3.3, level: 'stop', note: 'Питание аналоговой части чипа (контакт AREF). Ничего сюда не подавайте.' },
  VBAT: { kind: 'src', v: 3.3, level: 'stop', note: 'Питание часов чипа, на плате соединено с VDD.' },
  IOREF: { kind: 'src', v: 3.3, level: 'care', note: 'Сообщает платам расширения уровень логики: 3,3 В. Для питания берите 3V3.' },
  RESET: { kind: 'ctl', level: 'care', note: 'Сброс чипа (NRST). Замкнёте на землю — программа начнётся заново. Напряжение не подавайте.' },
  BOOT0: { kind: 'ctl', level: 'stop', note: 'Единица при старте запускает заводской загрузчик вместо вашей программы.' },
  NC: { kind: 'nc', level: 'stop', note: 'Ни с чем не соединён.' },
};
const ARDUINO = {
  PA0: 'A0', PA1: 'A1', PA4: 'A2', PB0: 'A3', PC1: 'A4', PC0: 'A5',
  PA3: 'D0', PA2: 'D1', PA10: 'D2', PB3: 'D3', PB5: 'D4', PB4: 'D5', PB10: 'D6', PA8: 'D7',
  PA9: 'D8', PC7: 'D9', PB6: 'D10', PA7: 'D11', PA6: 'D12', PA5: 'D13', PB9: 'D14', PB8: 'D15', AVDD: 'AREF',
};
const CN7 = [
  words('PC10 PC12 VDD BOOT0 NC NC PA13 PA14 PA15 GND PB7 PC13 PC14 PC15 PH0 PH1 VBAT PC2 PC3'),
  words('PC11 PD2 E5V GND NC IOREF RESET 3V3 5V GND GND VIN NC PA0 PA1 PA4 PB0 PC1 PC0'),
];
const CN10 = [
  words('PC9 PB8 PB9 AVDD GND PA5 PA6 PA7 PB6 PC7 PA9 PA8 PB10 PB4 PB5 PB3 PA10 PA2 PA3'),
  words('PC8 PC6 PC5 U5V NC PA12 PA11 PB12 NC GND PB2 PB1 PB15 PB14 PB13 AGND PC4 NC NC'),
];
const VOLT_FT = 'Терпит 5 В, но только как цифровой вход без внутренней подтяжки и при включённой плате. В аналоговом режиме (ADC) — до 3,3 В.';
const VOLT_33 = 'Не терпит 5 В: только до 3,3 В.';

const nucleo = {
  name: 'Nucleo-F446RE',
  pins: {
    ...STM_POWER,
    ...Object.fromEntries(Object.entries(STM).map(([id, f]) => {
      const [level = 'ok', busy = '', note = ''] = STM_NOTES[id] ?? [];
      const ft = !/^(PA[45])$/.test(id);
      return [id, { kind: 'io', funcs: words(f).filter(Boolean).map((x) => { const [name, af] = x.split(':'); return { name, af }; }), level, busy, note, max: ft ? 5.5 : 3.6, volt: ft ? VOLT_FT : VOLT_33 }];
    })),
  },
  /** Места на разъёмах: col — столбец слева направо, row — ряд от USB вниз (дробный: ряд Arduino сдвинут на полшага). */
  places: [
    ...CN7.flatMap((list, c) => list.map((id, i) => ({ at: `CN7-${2 * i + 1 + c}`, id, col: c, row: i }))),
    ...CN7[1].slice(4, 12).map((id, i) => ({ at: `CN6-${i + 1}`, id, col: 2, row: i + 4 })),
    ...CN7[1].slice(13).map((id, i) => ({ at: `CN8-${i + 1}`, id, col: 2, row: i + 13 })),
    ...CN10[0].slice(1, 11).map((id, i) => ({ at: `CN5-${10 - i}`, id, col: 3, row: i + 0.5 })),
    ...CN10[0].slice(11).map((id, i) => ({ at: `CN9-${8 - i}`, id, col: 3, row: i + 11 })),
    ...CN10.flatMap((list, c) => list.map((id, i) => ({ at: `CN10-${2 * i + 1 + c}`, id, col: 4 + c, row: i }))),
  ],
  rows: 19,
  alias: ARDUINO,
};
for (const [id, a] of Object.entries(ARDUINO)) nucleo.pins[id].ard = a;

// ───────────── ESP32-S3-DevKitC-1 ─────────────
const J1 = words('3V3 3V3 RST 4 5 6 7 15 16 17 18 8 3 46 9 10 11 12 13 14 5V GND');
const J3 = words('GND TX RX 1 2 42 41 40 39 38 37 36 35 0 45 48 47 21 20 19 GND GND');
const ESP_ADC = { 1: '1_CH0', 2: '1_CH1', 3: '1_CH2', 4: '1_CH3', 5: '1_CH4', 6: '1_CH5', 7: '1_CH6', 8: '1_CH7', 9: '1_CH8', 10: '1_CH9', 11: '2_CH0', 12: '2_CH1', 13: '2_CH2', 14: '2_CH3', 15: '2_CH4', 16: '2_CH5', 17: '2_CH6', 18: '2_CH7', 19: '2_CH8', 20: '2_CH9' };
const ESP_F = { 43: 'U0TXD', 44: 'U0RXD', 17: 'U1TXD', 18: 'U1RXD', 10: 'FSPICS0', 11: 'FSPID', 12: 'FSPICLK', 13: 'FSPIQ', 19: 'USB_D−', 20: 'USB_D+', 39: 'MTCK', 40: 'MTDO', 41: 'MTDI', 42: 'MTMS' };
const ESP_NOTES = {
  0: ['care', 'кнопка BOOT, strapping', 'Ноль при старте переводит чип в режим загрузки по USB или UART. Не подтягивайте к земле.'],
  3: ['care', 'strapping', 'При старте может влиять на выбор источника JTAG. Внешнюю подтяжку без нужды не ставьте.'],
  45: ['care', 'strapping', 'При старте может задавать напряжение памяти: подтянете к питанию — плата может не запуститься. Не занимайте без нужды.'],
  46: ['care', 'strapping', 'При старте управляет режимом загрузки и сообщениями. Не подтягивайте к питанию.'],
  43: ['stop', 'USB-UART (консоль)', 'Соединён с мостом USB-UART на плате: сюда идут лог и прошивка. Для второго порта берите свободные GPIO.'],
  44: ['stop', 'USB-UART (консоль)', 'На этой линии уже есть передатчик моста USB-UART. Второй передатчик подключать нельзя.'],
  19: ['stop', 'разъём USB', 'Линия данных второго USB-разъёма платы: прошивка и отладка.'],
  20: ['stop', 'разъём USB', 'Линия данных второго USB-разъёма платы: прошивка и отладка.'],
};
export const ESP_BOARDS = [['1.1', 'v1.1 — RGB на GPIO38'], ['1.0', 'v1.0 — RGB на GPIO48']];
export const ESP_MODULES = [['oct', 'N8R8, N16R8 — октальная PSRAM'], ['quad', 'N8, N8R2 — без октальной памяти'], ['18v', 'N32R16V (WROOM-2)']];
/** Состояние выводов ESP зависит от версии платы и модуля; без аргументов — плата курса: v1.1, N16R8. */
export const espPin = (n, board = '1.1', module = 'oct') => {
  let [level = 'ok', busy = '', note = ''] = ESP_NOTES[n] ?? [];
  const add = (l, b, t) => { level = l === 'stop' || level === 'stop' ? 'stop' : l; busy = [busy, b].filter(Boolean).join(', '); note = [note, t].filter(Boolean).join(' '); };
  if (n >= 35 && n <= 37) {
    if (module === 'quad') add('care', '', 'Свободен только на модулях без октальной памяти. На платах N8R8, N16R8 и N32R16V занят памятью.');
    else add('stop', 'память модуля (Octal SPI)', 'Через него чип общается со своей памятью. Подключите что-то — программа перестанет запускаться.');
  }
  if (n === (board === '1.1' ? 38 : 48)) add('care', 'RGB-светодиод', 'К выводу подключён адресный светодиод: он может вспыхивать от вашего сигнала.');
  if (n === 38 || n === 48) add(level, '', `У версии ${board === '1.1' ? '1.0' : '1.1'} светодиод на GPIO${board === '1.1' ? 48 : 38}: сверьте версию своей платы.`);
  if ((n === 47 || n === 48) && module === '18v') add('stop', 'уровень 1,8 В', 'На этом модуле вывод работает с уровнем 1,8 В, а не 3,3 В.');
  if (n >= 39 && n <= 42) note = 'Может служить внешним JTAG. Обычно отладка идёт по USB, и вывод свободен.';
  if (n >= 11 && n <= 18) note = [note, 'ADC2 не работает одновременно с Wi-Fi: для измерений берите GPIO1–10.'].filter(Boolean).join(' ');
  return {
    kind: 'io', level, busy, note, max: 3.6, volt: VOLT_33, matrix: true, print: n === 43 ? 'TX' : n === 44 ? 'RX' : String(n),
    funcs: [ESP_F[n], ESP_ADC[n] && `ADC${ESP_ADC[n]}`].filter(Boolean).map((name) => ({ name })),
  };
};
const espId = (x) => (x === 'TX' ? 'GPIO43' : x === 'RX' ? 'GPIO44' : /^\d+$/.test(x) ? `GPIO${x}` : x);
export const espBoard = (board, module) => ({
  name: 'ESP32-S3-DevKitC-1',
  pins: {
    '3V3': { kind: 'src', v: 3.3, level: 'care', note: 'При питании от USB — выход 3,3 В для датчиков и модулей. Своё напряжение сюда не подавайте.' },
    '5V': { kind: 'src', v: 5, level: 'care', note: 'При питании от USB здесь около 5 В. Свой источник 5 В подключайте только при отключённых USB: это взаимоисключающие способы питания.' },
    GND: { kind: 'gnd', level: 'ok', note: 'Земля, на плате подписана G. Земли всех устройств схемы соединяют вместе.' },
    RST: { kind: 'ctl', level: 'care', note: 'Сброс чипа. Замкнёте на землю — программа начнётся заново. Напряжение не подавайте.' },
    ...Object.fromEntries([...J1, ...J3].filter((x) => /^(\d+|TX|RX)$/.test(x)).map((x) => [espId(x), espPin(+espId(x).slice(4), board, module)])),
  },
  places: [J1, J3].flatMap((list, c) => list.map((x, i) => ({ at: `${c ? 'J3' : 'J1'}-${i + 1}`, id: espId(x), col: c ? 5 : 0, row: i }))),
  rows: 22,
  alias: {},
});

// ───────────── платы, которые нужны только монтажным схемам ─────────────
// Raspberry Pi: raspberrypi.com, GPIO header. nRF52840 DK: devicetree Zephyr (i2c0), места на разъёмах не сверены — только имена.
const RPI = words('3V3 5V GPIO2 5V GPIO3 GND GPIO4 GPIO14 GND GPIO15 GPIO17 GPIO18 GPIO27 GND GPIO22 GPIO23 3V3 GPIO24 GPIO10 GND GPIO9 GPIO25 GPIO11 GPIO8 GND GPIO7 GPIO0 GPIO1 GPIO5 GND GPIO6 GPIO12 GPIO13 GND GPIO19 GPIO16 GPIO26 GPIO20 GND GPIO21');
const io = (...f) => ({ kind: 'io', level: 'ok', busy: '', note: '', max: 3.6, volt: VOLT_33, funcs: f.map((name) => ({ name })) });
const rpi = {
  name: 'Raspberry Pi',
  pins: {
    ...Object.fromEntries(RPI.filter((x) => x.startsWith('GPIO')).map((x) => [x, io()])),
    '3V3': { kind: 'src', v: 3.3, level: 'care', note: '' }, '5V': { kind: 'src', v: 5, level: 'stop', note: 'Рядом с 3V3: не перепутайте.' }, GND: { kind: 'gnd', level: 'ok', note: '' },
    GPIO2: io('I2C1_SDA'), GPIO3: io('I2C1_SCL'), GPIO14: io('UART_TXD'), GPIO15: io('UART_RXD'),
    GPIO0: { ...io(), level: 'stop', note: 'Занят памятью плат HAT.' }, GPIO1: { ...io(), level: 'stop', note: 'Занят памятью плат HAT.' },
  },
  places: RPI.map((id, i) => ({ at: `контакт ${i + 1}`, id, col: 4 + (i % 2), row: i >> 1 })),
  rows: 20,
  alias: {},
};
const nrf = {
  name: 'nRF52840 DK',
  pins: { VDD: { kind: 'src', v: 3, level: 'care', note: '' }, GND: { kind: 'gnd', level: 'ok', note: '' }, 'P0.26': io('I2C0_SDA'), 'P0.27': io('I2C0_SCL') },
  places: ['VDD', 'GND', 'P0.26', 'P0.27'].map((id, i) => ({ at: 'по подписи', id, col: 5, row: 2 + i * 2 })),
  rows: 10,
  alias: {},
};

export const BOARDS = { nucleo, esp32: espBoard('1.1', 'oct'), rpi, nrf52840dk: nrf };

// ───────────── модули и детали для монтажных схем ─────────────
// kind: pwr — питание (min…max В), gnd, src — источник, in / out / bus — сигнал (max — что терпит вход), pass — без проверки уровня.
// must — вывод нельзя оставлять висеть.
const pwr = (min, max) => ({ kind: 'pwr', min, max, must: true });
const gnd = { kind: 'gnd', must: true };
const inp = { kind: 'in', max: 3.6 }, out = { kind: 'out', v: 3.3 }, bus = { kind: 'bus', max: 3.6 };
const must = (x) => ({ ...x, must: true });
export const PARTS = {
  // BST-BME280-DS002: питание до 3,6 В, SDO и CSB не должны висеть
  bme280: { name: 'BME280', pins: { VCC: pwr(1.71, 3.6), GND: gnd, SCL: must(bus), SDA: must(bus), CSB: must(inp), SDO: must(bus) } },
  // ROHM BH1750FVI Rev.D: питание 2,4–3,6 В; ADDR на земле — адрес 0x23
  bh1750: { name: 'BH1750', pins: { VCC: pwr(2.4, 3.6), GND: gnd, SCL: must(bus), SDA: must(bus), ADDR: must(inp) } },
  // SLOS346: питание 3–3,6 В; D — вход, R — выход
  can: { name: 'SN65HVD230', sub: 'трансивер CAN', pins: { VCC: pwr(3, 3.6), GND: gnd, CTX: must(inp), CRX: must(out), CANH: must({ kind: 'pass' }), CANL: must({ kind: 'pass' }) } },
  // MAX3485AE: питание 3–3,6 В, вход «1» от 2 В; SP3485: 3,3 В ±5 %. RE = 1 отключает RO: на приёме нужна подтяжка
  rs485: { name: 'MAX3485', sub: 'модуль RS-485 на 3,3 В', pins: { VCC: pwr(3, 3.6), GND: gnd, DI: must(inp), DE: must(inp), RE: must(inp), RO: must(out), A: must({ kind: 'pass' }), B: must({ kind: 'pass' }) } },
  usb485: { name: 'USB — RS-485', sub: 'адаптер, к Mac', pins: { A: must({ kind: 'pass' }), B: must({ kind: 'pass' }), GND: gnd } },
  sd: { name: 'microSD', sub: 'модуль без стабилизатора', pins: { '3V3': pwr(2.7, 3.6), GND: gnd, CS: must(inp), SCK: must(inp), MISO: must(out), MOSI: must(inp) } },
  usbuart: { name: 'USB — UART 3,3 В', sub: 'адаптер, к Mac', pins: { RX: must(inp), TX: must(out), GND: gnd } },
  // Даташит Toshiba TB6612FNG: VCC 2,7–5,5 В, VM 2,5–13,5 В
  tb6612: { name: 'TB6612FNG', sub: 'драйвер мотора', pins: { VCC: pwr(2.7, 5.5), GND: gnd, PWMA: must(inp), AIN1: must(inp), AIN2: must(inp), STBY: must(inp), VM: pwr(2.5, 13.5), AO1: must({ kind: 'pass' }), AO2: must({ kind: 'pass' }) } },
  motor: { name: 'Мотор', pins: { 'M+': must({ kind: 'pass' }), 'M−': must({ kind: 'pass' }) } },
  encoder: { name: 'Энкодер мотора', pins: { VCC: pwr(3, 5.5), GND: gnd, A: must(out), B: must(out) } },
  // Intel 4-Wire PWM Controlled Fans 1.3: 1 GND, 2 +12 В ±5 %, 3 тахометр (открытый коллектор), 4 PWM с подтяжкой внутри до 5,25 В
  fan4: { name: 'Вентилятор 12 В', sub: 'четырёхпроводной', pins: { '1 GND': gnd, '2 +12V': pwr(11.4, 12.6), '3 TACH': must({ kind: 'bus', max: 13 }), '4 PWM': must({ kind: 'pullup', v: 5 }) } },
  canbus: { name: 'Второй узел', sub: 'другая плата', pins: { CANH: must({ kind: 'pass' }), CANL: must({ kind: 'pass' }), GND: gnd } },
  psu5: { name: 'Источник 5 В', sub: 'отдельный блок', pins: { '+': { kind: 'src', v: 5 }, '−': gnd } },
  psu6: { name: 'Источник 6 В', sub: 'с ограничением тока', pins: { '+': { kind: 'src', v: 6 }, '−': gnd } },
  psu12: { name: 'Блок 12 В', sub: 'с защитой от КЗ', pins: { '+': { kind: 'src', v: 12 }, '−': gnd } },
  mac: { name: 'Mac', pins: { USB: { kind: 'usb' } } },
  // AO3400A: Vgs до ±12 В, Vds до 30 В
  mosfet: { name: 'AO3400A', sub: 'на переходнике', pins: { G: must({ kind: 'in', max: 12 }), S: must({ kind: 'pass' }), D: must({ kind: 'pass' }) } },
  pot: { name: 'Потенциометр', sub: '10 кОм', pins: { 'край 1': must({ kind: 'pass' }), 'середина': must({ kind: 'pass' }), 'край 2': must({ kind: 'pass' }) } },
};
