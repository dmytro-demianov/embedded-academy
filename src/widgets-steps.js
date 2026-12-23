// Пошаговые разборы: код с текущей строкой, состояние машины и одно предложение о том, что произошло.
// Сверено с PM0214 (2.3.7, 4.3.9), RM0390 (9.3, 25.6), port.c FreeRTOS (ARM_CM4F), startup_stm32f446xx.s, HAL UART.

const h = (tag, attrs, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  node.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
  return node;
};
const hex = (x) => '0x' + (x >>> 0).toString(16).toUpperCase().padStart(8, '0');

// ───────────── состояние ─────────────
/** [текст, что изменилось (объект или функция от состояния), вид] → полное состояние на каждом шаге. */
const run = (state, list) => list.map(([say, patch, kind = 'info']) =>
  (state = { ...state, cur: [], ...(typeof patch === 'function' ? patch(state) : patch), say, kind }));

// data-k — ключ значения: движок сравнивает его с прошлым шагом и подсвечивает изменившееся.
const regs = (...rows) => h('dl', { class: 'w-sp-regs' }, rows.map(([k, v, cls]) =>
  h('div', { class: cls && `w-sp-${cls}` }, h('dt', null, k), h('dd', { 'data-k': k }, String(v)))));
/** Память: старшие адреса сверху. Ниже sp — уже не стек, такие слова тусклые. */
const mem = (label, rows, { sp, mark = 'SP' } = {}) => h('table', { class: 'w-sp-mem', 'aria-label': label }, h('tbody', null,
  rows.map(([addr, value, name, cls]) => h('tr', { class: [sp > addr && 'w-sp-free', cls && `w-sp-${cls}`].filter(Boolean).join(' ') },
    h('td', { class: 'w-sp-ptr' }, sp === addr ? `${mark}→` : ''),
    h('td', null, hex(addr)),
    h('td', { 'data-k': `${label}${addr}` }, typeof value === 'number' ? hex(value) : value),
    h('td', null, name)))));
const cap = (text) => h('p', { class: 'w-sp-cap' }, text);

// ───────────── движок ─────────────
/** cols — колонки; в колонке панели { title, code } или { title, draw(состояние) }. Метка §имя в конце строки кода — цель для cur. */
const player = (el, { label, cols, steps, foot }) => {
  let at = 0, timer = null;
  const codes = [], stages = [];

  const codePane = ({ title, code }) => {
    const lines = code.trim().split('\n').map((raw) => {
      const [, text, tag] = raw.match(/^(.*?)(?:\s*§(\w+))?$/);
      const c = text.search(/\/\//);
      return { tag, node: h('span', { class: 'w-sp-line' }, c < 0 ? text || ' ' : [text.slice(0, c), h('i', null, text.slice(c))]) };
    });
    const box = h('div', { class: 'w-sp-code', tabindex: 0, role: 'group', 'aria-label': title }, h('code', null, lines.map((l) => l.node)));
    codes.push({ lines, box });
    return [cap(title), box];
  };
  // Все шаги лежат в одной ячейке сетки, невидимые держат высоту: кнопки не прыгают.
  const statePane = ({ title, draw }) => {
    const views = steps.map((st) => h('div', { class: 'w-sp-view' }, draw(st)));
    views.forEach((v, i) => {
      if (!i) return;
      const was = new Map([...views[i - 1].querySelectorAll('[data-k]')].map((n) => [n.dataset.k, n.textContent]));
      for (const n of v.querySelectorAll('[data-k]')) if (was.has(n.dataset.k) && was.get(n.dataset.k) !== n.textContent) n.classList.add('w-sp-chg');
    });
    stages.push(views);
    return [cap(title), h('div', { class: 'w-sp-stage' }, views)];
  };

  const say = h('p', { role: 'status', class: 'w-sp-say' });
  const note = h('div', { class: 'w-note' }, steps.map((st) => h('p', { class: 'w-sp-say w-sp-ghost', 'aria-hidden': 'true' }, st.say)), say);
  const count = h('span', { class: 'w-sp-count' });

  const stop = () => { clearTimeout(timer); timer = null; auto.textContent = 'Авто'; };
  const arm = () => {
    timer = setTimeout(() => {
      if (!el.isConnected) return stop();
      go(at + 1);
      if (at < steps.length - 1) arm(); else stop();
    }, 1500 + steps[at].say.length * 45); // время на чтение предложения
  };
  const button = (text, fn, cls = '') => h('button', { type: 'button', class: `w-btn ${cls}`, onclick: () => { if (fn !== toggle) stop(); fn(); } }, text);
  const toggle = () => {
    if (timer) return stop();
    if (at === steps.length - 1) go(0);
    auto.textContent = 'Стоп';
    arm();
  };
  const next = button('Дальше', () => go(at + 1), 'w-sp-next');
  const back = button('Назад', () => go(at - 1));
  const auto = button('Авто', toggle, 'w-sp-auto');
  const first = button('Сначала', () => go(0));

  function go(i) {
    at = Math.min(steps.length - 1, Math.max(0, i));
    const st = steps[at];
    for (const views of stages) views.forEach((v, k) => v.classList.toggle('w-sp-on', k === at));
    for (const { lines, box } of codes) {
      let hit = null;
      for (const { tag, node } of lines) {
        const on = Boolean(tag) && st.cur.includes(tag);
        node.classList.toggle('w-sp-cur', on);
        node.classList.toggle('w-sp-cut', Boolean(tag) && (st.cut ?? []).includes(tag));
        if (on) { node.setAttribute('aria-current', 'step'); hit ??= node; } else node.removeAttribute('aria-current');
      }
      if (hit) box.scrollTop = hit.offsetTop - box.clientHeight / 3;
    }
    note.className = `w-note w-note-${st.kind}`;
    say.textContent = st.say;
    count.replaceChildren(h('span', null, 'Шаг '), `${at + 1} из ${steps.length}`);
    // Не disabled: у выключенной кнопки пропал бы фокус, а с ним и стрелки клавиатуры.
    for (const [b, off] of [[back, !at], [first, !at], [next, at === steps.length - 1]]) b.setAttribute('aria-disabled', String(off));
  }

  el.classList.add('w', 'w-sp');
  el.replaceChildren(h('div', {
    class: 'w-sp-box', tabindex: 0, role: 'group', 'aria-label': `${label}. Стрелки влево и вправо переключают шаги`,
    onkeydown: (e) => {
      const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!d || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      stop();
      go(at + d);
    },
  },
  h('div', { class: 'w-sp-cols' }, cols.map((col) => h('div', { class: 'w-sp-col' }, col.map((p) => (p.code ? codePane(p) : statePane(p)))))),
  h('div', { class: 'w-sp-dock' }, note, h('div', { class: 'w-actions' }, next, back, first, auto, count))),
  h('p', { class: 'w-p' }, foot));
  go(0);
};

// ───────────── step-stack ─────────────
const STACK = (() => {
  const LR = 0x2001fffc, R7 = 0x2001fff8, RET = 0x2001fff4, SPEED = 0x2001fff0, CELL = 0x2001ffec, LAST = 0x20000000;
  const steps = run({ sp: 0x20020000, lr: '?', r7: '?', ret: '?', speed: '?', cell: '?', who: 'пока ничьё', last: 0, fn: 'main' }, [
    ['Сейчас начнётся main: указатель стека SP стоит за последним байтом RAM, и ниже него в стеке ничего нет.', { cur: ['main'] }],
    ['Вход в main занял 16 байт: SP уменьшился, потому что стек растёт к младшим адресам, а в speed пока мусор.', { cur: ['main'], sp: SPEED, lr: '(адрес)', r7: 'старый R7', ret: 0 }],
    ['Число 100 записано в speed, то есть в ячейку 0x2001FFF0 внутри кадра main.', { cur: ['speed'], speed: 100 }],
    ['Вызов set добавил ниже ещё один кадр: в нём p, и лежит там не 100, а адрес speed.', { cur: ['callset', 'set'], fn: 'set', sp: CELL, cell: SPEED, who: 'set: p' }],
    ['Запись *p идёт по адресу из p, поэтому изменилась переменная чужого кадра — speed стала 250.', { cur: ['write'], speed: 250 }],
    ['set закончилась, SP вернулся вверх: байты p никто не стирал, но это уже свободное место.', { cur: ['callset'], fn: 'main', sp: SPEED, who: 'свободно' }],
    ['leak получила те же 4 байта, что были у p, и положила туда свою tmp = 7.', { cur: ['callleak', 'tmp'], fn: 'leak', sp: CELL, cell: 7, who: 'leak: tmp' }],
    ['Адрес tmp сохранён в глобальной last — пока leak работает, он правильный.', { cur: ['keep'], last: CELL }],
    ['leak вернулась, tmp больше нет, а last хранит её адрес: это висячий указатель, хотя число 7 там ещё лежит.', { cur: ['callleak'], fn: 'main', sp: SPEED, who: 'свободно' }, 'warn'],
    ['next заняла ту же ячейку под count, и теперь last показывает на чужую переменную.', { cur: ['callnext', 'count'], fn: 'next', sp: CELL, cell: 1, who: 'next: count' }, 'warn'],
    ['Запись через last испортила count: стало 99, хотя next свою переменную не трогала, и ошибки никто не показал.', { cur: ['hit'], cell: 99 }, 'bad'],
  ]);
  return {
    label: 'Стек вызовов', steps,
    foot: 'Кадры такие, как их строит clang для Cortex-M4 без оптимизации. set, leak и next никого не вызывают, поэтому их адрес возврата остаётся в регистре LR и в стек не попадает. С оптимизацией часть переменных исчезнет в регистрах, а запись через висячий указатель — неопределённое поведение: результат может быть любым.',
    cols: [[{ title: 'Код', code: `
int *last;

void set(int *p) §set
{
    *p = 250; §write
}

void leak(void)
{
    int tmp = 7; §tmp
    last = &tmp; §keep
}

void next(void)
{
    int count = 1; §count
    *last = 99; §hit
}

int main(void) §main
{
    int speed = 100; §speed
    set(&speed); §callset
    leak(); §callleak
    next(); §callnext
    for (;;) { }
}` }], [
      { title: 'Процессор', draw: (s) => regs(['Работает', s.fn], ['SP', hex(s.sp)]) },
      { title: 'Стек: старшие адреса сверху', draw: (s) => mem('Стек', [
        [LR, s.lr, 'main: LR'], [R7, s.r7, 'main: R7'], [RET, s.ret, 'main: итог'],
        [SPEED, s.speed === '?' ? '?' : `${s.speed}`, 'main: speed'],
        [CELL, s.cell === SPEED || s.cell === '?' ? s.cell : `${s.cell}`, s.who],
      ], { sp: s.sp }) },
      { title: 'Глобальная переменная', draw: (s) => mem('Глобальные', [[LAST, s.last, 'last', s.kind !== 'info' && 'bad']]) },
    ]],
  };
})();

// ───────────── step-irq ─────────────
const IRQ = (() => {
  const TOP = 0x2001fff0, HANDLER = 0x08000510, BACK = 0x080004a6;
  const saved = [['xPSR', 0x01000000], ['PC', BACK], ['LR', 0x080004a3], ['R12', 0], ['R3', 3], ['R2', 2], ['R1', 1], ['R0', 0x64]];
  const thread = { mode: 'Thread: main', pc: BACK, lr: 0x080004a3, sp: TOP, r0: 0x64 };
  const handler = { mode: 'Handler: IRQ 40', lr: 0xfffffff9, nvic: 'выполняется' };
  const steps = run({ ...thread, pr: 0, nvic: 'нет запроса', n: 0, frame: false }, [
    ['Процессор крутит main, в R0 лежит нужное ей число 0x64, запросов нет.', { cur: ['work'] }],
    ['Кнопку нажали: блок EXTI увидел спад на PC13 и сам поднял бит 13 в регистре PR.', { cur: ['work'], pr: 1 }],
    ['Запрос дошёл до NVIC и ждёт: прерывание 40 разрешено, а main слабее любого обработчика, значит, вход будет сейчас.', { cur: ['work'], nvic: 'ожидает' }],
    ['Процессор без единой строки кода положил в стек 8 слов: по младшему адресу R0, по старшему xPSR, SP уменьшился на 32 байта.', { cur: ['work'], mode: 'вход', frame: true, sp: TOP - 32 }],
    ['PC взят из таблицы векторов (смещение 0xE0), а в LR попал не адрес, а метка EXC_RETURN 0xFFFFFFF9: «вернись в main, кадр в MSP».', { cur: ['irq'], ...handler, pc: HANDLER }],
    ['Обработчик проверяет, его ли это линия, и спокойно портит R0: значение main уже сохранено в стеке.', { cur: ['check'], r0: 0x40013c00, pc: HANDLER + 6 }],
    ['Запись единицы в PR сбросила бит 13, и EXTI больше не просит прерывания.', { cur: ['clear'], pr: 0, pc: HANDLER + 14 }],
    ['Полезная работа — одно увеличение счётчика.', { cur: ['inc'], n: 1, pc: HANDLER + 24 }],
    ['Обработчик вышел по LR: процессор узнал EXC_RETURN, вернул 8 слов из стека, и main продолжилась с той же инструкции с прежним R0.', { cur: ['work'], ...thread, nvic: 'нет запроса', frame: false }, 'ok'],
    ['Теперь забудем строку сброса и нажмём кнопку ещё раз: вход прошёл точно так же.', { cur: ['irq'], cut: ['clear'], pr: 1, ...handler, pc: HANDLER, frame: true, sp: TOP - 32 }, 'warn'],
    ['Счётчик вырос, обработчик дошёл до конца, но бит 13 в PR всё ещё 1.', { cur: ['inc'], r0: 0x40013c00, n: 2, pc: HANDLER + 24 }, 'warn'],
    ['На выходе NVIC видит, что запрос не снят, и снова ставит прерывание в ожидание; кадр из стека даже не достают.', { cur: ['end'], nvic: 'ожидает', pc: HANDLER + 28 }, 'bad'],
    ['Обработчик запущен повторно на одно и то же нажатие, и так без конца: main стоит, снаружи это выглядит как зависание.', { cur: ['irq', 'inc'], n: 3, nvic: 'выполняется', pc: HANDLER + 24 }, 'bad'],
    ['Вернули строку сброса: запрос снят, и на выходе восстановить можно именно main — кадр всё это время ждал в стеке.', { cur: ['work'], cut: [], ...thread, pr: 0, n: 4, nvic: 'нет запроса', frame: false }, 'ok'],
  ]);
  return {
    label: 'Вход в прерывание и выход', steps,
    foot: 'Если прерванный код пользовался FPU, кадр больше: 26 слов вместо 8 (добавляются S0–S15, FPSCR и пустое слово), а EXC_RETURN равен 0xFFFFFFE9. Для выравнивания SP на 8 байт процессор иногда пропускает ещё одно слово. Регистры R4–R11 железо не трогает: если они нужны обработчику, их сохраняет код, созданный компилятором. Адреса кода и числа в регистрах условные.',
    cols: [[{ title: 'Код', code: `
static volatile uint32_t g_presses;

int main(void)
{
    button_irq_init();
    while (1) {
        work(); §work
    }
}

void EXTI15_10_IRQHandler(void) §irq
{
    if (EXTI->PR & EXTI_PR_PR13) { §check
        EXTI->PR = EXTI_PR_PR13; §clear
        g_presses++; §inc
    }
} §end` },
    { title: 'Запрос прерывания', draw: (s) => regs(['EXTI->PR, бит 13', s.pr, s.pr && 'hot'], ['NVIC, IRQ 40', s.nvic], ['g_presses', s.n]) }], [
      { title: 'Процессор', draw: (s) => regs(['Режим', s.mode], ['PC', hex(s.pc)], ['LR', hex(s.lr)], ['SP (MSP)', hex(s.sp)], ['R0', hex(s.r0)]) },
      { title: 'Стек: старшие адреса сверху', draw: (s) => mem('Стек', [
        [TOP, '…', 'данные main'],
        ...saved.map(([name, v], i) => [TOP - 4 * (i + 1), s.frame ? v : '—', name, s.frame && 'hw']),
      ], { sp: s.sp }) },
    ]],
  };
})();

// ───────────── step-dma ─────────────
const DMA = (() => {
  const N = 8;
  /** Приход байтов: DMA пишет по кругу и не смотрит, прочитано ли старое. */
  const feed = (text) => (s) => {
    const buf = [...s.buf], fresh = [...s.fresh];
    let { ndtr, lost } = s;
    for (const ch of text) {
      const i = N - ndtr;
      if (fresh[i]) lost++;
      buf[i] = ch; fresh[i] = true;
      ndtr = ndtr === 1 ? N : ndtr - 1;
    }
    return { buf, fresh, ndtr, lost, cpu: 'main: work()', cur: ['work'], ev: 'нет', size: '—', got: '—' };
  };
  /** Колбэк HAL: size — позиция в буфере, программа забирает всё от rx_old до неё. */
  const take = (size, ev, cpu, cur) => (s) => {
    const pos = size % N, part = [], fresh = [...s.fresh];
    for (let i = s.old; i !== pos; i = (i + 1) % N) { part.push(s.buf[i]); fresh[i] = false; }
    return { fresh, old: pos, size, ev, cpu, got: `«${part.map((c) => (c === '\n' ? '\\n' : c)).join('')}»`, cur: ['cb', ...cur, 'old'] };
  };
  const dmaIrq = 'IRQ DMA1_Stream5', uartIrq = 'IRQ USART2';
  const steps = run({ buf: Array(N).fill(''), fresh: Array(N).fill(false), ndtr: N, old: 0, lost: 0, ev: 'нет', size: '—', got: '—', cpu: 'main: настройка' }, [
    ['Процессор один раз дал задание: читать USART2->DR, писать в rx_buf, 8 элементов по кругу; NDTR = 8 — столько осталось до конца круга.', { cur: ['start'] }],
    ['Пришёл байт «T»: UART попросил DMA, тот сам переложил его в rx_buf[0] и уменьшил NDTR, а процессор в это время выполнял work().', feed('T')],
    ['Ещё два байта легли так же: место следующего всегда равно 8 − NDTR.', feed('=2')],
    ['Четвёртый байт заполнил половину буфера: DMA поднял флаг HTIF и впервые позвал процессор.', (s) => ({ ...feed('1')(s), ev: 'HTIF: половина', cpu: dmaIrq, cur: [] })],
    ['Колбэк получил позицию 4 и забрал 4 байта из первой половины, пока DMA готов писать во вторую.', take(4, 'HTIF: половина', dmaIrq, ['part'])],
    ['Пришёл перевод строки, сообщение закончилось, но DMA об этом не знает: для него это просто пятый байт.', feed('\n')],
    ['Линия молчит дольше кадра, и UART дал событие IDLE: позиция 5 минус прежняя 4 — забираем один новый байт.', take(5, 'IDLE: тишина', uartIrq, ['part'])],
    ['Второе сообщение дошло до конца буфера: флаг TCIF поднят, NDTR сам вернулся к 8, приём не прерывался.', (s) => ({ ...feed('T=2')(s), ev: 'TCIF: конец', cpu: dmaIrq, cur: [] })],
    ['Колбэк получил size = 8, то есть позицию 0, и забрал хвост буфера с 5-й ячейки по 7-ю.', take(8, 'TCIF: конец', dmaIrq, ['tail'])],
    ['Следующие байты пишутся с начала поверх старых «T» и «=» — это не страшно, их уже забрали.', feed('2\n')],
    ['Снова тишина и IDLE: программа забрала последние два байта, оба сообщения целы.', take(2, 'IDLE: тишина', uartIrq, ['part']), 'ok'],
    ['А теперь прерывания запретили на 0,9 мс, и за это время пришло 10 байт: DMA прошёл полный круг и затёр два непрочитанных.', (s) => ({ ...feed('T=23\nT=24\n')(s), cpu: 'прерывания запрещены', cur: ['work'], ev: 'никто не обработал' }), 'bad'],
  ]);
  const show = (c) => (c === '\n' ? '\\n' : c || '·');
  return {
    label: 'Приём UART через DMA', steps,
    foot: 'Буфер из 8 байт взят для наглядности: на 115200 бод круг длится 0,7 мс, в прошивке берут сотни байт. Один байт идёт 87 мкс — это около 15 600 тактов на 180 МГц, и при DMA они все достаются программе. О потере непрочитанных данных железо не сообщает.',
    cols: [[{ title: 'Код', code: `
static uint8_t  rx_buf[8];
static uint16_t rx_old;

void HAL_UARTEx_RxEventCallback(
    UART_HandleTypeDef *huart,
    uint16_t size)
{
    uint16_t pos = size % 8; §cb
    if (pos > rx_old) {
        on_bytes(&rx_buf[rx_old],
                 pos - rx_old); §part
    } else if (pos < rx_old) {
        on_bytes(&rx_buf[rx_old],
                 8 - rx_old); §tail
        if (pos > 0)
            on_bytes(rx_buf, pos);
    }
    rx_old = pos; §old
}

// в main:
HAL_UARTEx_ReceiveToIdle_DMA( §start
    &huart2, rx_buf, 8);
while (1) {
    work(); §work
}` }], [
      { title: 'rx_buf в SRAM: цветные байты программа ещё не забрала', draw: (s) => h('div', { class: 'w-sp-ring' }, s.buf.map((c, i) => h('div', null,
        h('small', null, i === N - s.ndtr ? 'DMA↓' : ''),
        h('b', { 'data-k': `b${i}`, class: s.fresh[i] ? 'w-sp-fresh' : '' }, show(c)),
        h('small', null, i),
        h('small', null, i === s.old ? '↑old' : '')))) },
      { title: 'DMA1, поток 5, канал 4', draw: (s) => regs(['NDTR', s.ndtr], ['Событие', s.ev]) },
      { title: 'Процессор', draw: (s) => regs(['Занят', s.cpu], ['size в колбэке', s.size], ['Забрано', s.got], ['rx_old', s.old], ['Потеряно байт', s.lost, s.lost && 'bad']) },
    ]],
  };
})();

// ───────────── step-switch ─────────────
const SWITCH = (() => {
  const A = 0x20001400, B = 0x20001900, HW = 32, SW = 36;
  const names = ['xPSR', 'PC', 'LR', 'R12', 'R3', 'R2', 'R1', 'R0', 'R14', 'R11', 'R10', 'R9', 'R8', 'R7', 'R6', 'R5', 'R4'];
  /** used — сколько слов занято: 0, 8 (кадр процессора) или 17 (ещё 9 слов от PendSV). */
  const stack = (id, top, used, marks) => h('div', null, cap(`Стек ${id}`),
    h('table', { class: 'w-sp-mem w-sp-tiny', 'aria-label': `Стек задачи ${id}` }, h('tbody', null, names.map((name, i) => {
      const addr = top - 4 * (i + 1), who = marks.filter(([, x]) => x === addr).map(([m]) => m);
      return h('tr', { class: i < used ? (i < 8 ? 'w-sp-hw' : 'w-sp-sw') : 'w-sp-free' },
        h('td', null, hex(addr).slice(2)), h('td', { 'data-k': `${id}${i}` }, i < used ? name : '—'), h('td', { class: 'w-sp-ptr' }, who.length ? `←${who.join(' ')}` : ''));
    }))));
  const EXC = '0xFFFFFFFD';
  const steps = run({ mode: 'задача A', psp: A, r0: 'данные A', r4: 'задачи A', lr: 'адрес в A', tcb: 'A', topA: 'устарел', topB: B - HW - SW, a: 0, b: 17, stA: 'Running', stB: 'Blocked' }, [
    ['Работает задача A на своём стеке (PSP), а B спит в vTaskDelay: все её регистры лежат в её стеке, 17 слов.', { cur: [] }],
    ['Пришёл SysTick: процессор сам положил 8 слов в стек задачи A, а обработчик пошёл работать на общем стеке MSP.', { cur: ['tick'], mode: 'SysTick', a: 8, psp: A - HW, lr: EXC, r0: 'занят ядром' }],
    ['Срок сна B истёк, она важнее A, поэтому SysTick просит PendSV — сам он задачи не переключает.', { cur: ['inc', 'pend'], stB: 'Ready' }],
    ['У PendSV низший приоритет: он ждёт конца всех прерываний и стартует сразу за SysTick, кадр A остаётся на месте.', { cur: ['pendsv'], mode: 'PendSV', lr: EXC }],
    ['В R0 взяли PSP — вершину стека A, а из pxCurrentTCB узнали, чья это задача.', { cur: ['mrs', 'tcb'], r0: hex(A - HW) }],
    ['Железо сохранило не всё, поэтому код дописывает R4–R11 и R14: 9 слов, R4 по младшему адресу; двигается R0, а PSP пока прежний.', { cur: ['save'], a: 17, r0: hex(A - HW - SW) }],
    ['Новая вершина стека записана в первое поле TCB задачи A — по ней A потом найдут и продолжат.', { cur: ['store'], topA: A - HW - SW }],
    ['vTaskSwitchContext выбрала готовую задачу с наибольшим приоритетом: pxCurrentTCB теперь указывает на B.', { cur: ['pick'], tcb: 'B', stA: 'Ready', stB: 'Running', lr: 'адрес возврата bl' }],
    ['Из TCB задачи B взяли её вершину стека: дальше те же действия в обратном порядке.', { cur: ['load'], r0: hex(B - HW - SW) }],
    ['Из стека B подняты R4–R11 и R14, и в R14 снова метка 0xFFFFFFFD: «вернись в задачу, кадр в PSP».', { cur: ['restore'], b: 8, r4: 'задачи B', lr: EXC, r0: hex(B - HW) }],
    ['PSP переставлен на стек B — с этого момента процессор считает прерванной именно её.', { cur: ['psp'], psp: B - HW }],
    ['Выход из PendSV: процессор сам достал оставшиеся 8 слов, и B продолжила с места, где уснула, а A ждёт со всеми регистрами в стеке.', { cur: ['bx'], mode: 'задача B', b: 0, psp: B, r0: 'данные B', lr: 'адрес в B', topB: 'устарел' }, 'ok'],
  ]);
  return {
    label: 'Переключение задач FreeRTOS', steps,
    foot: 'Код сокращён из port.c для ARM_CM4F: пропущены барьеры isb и dsb, запись basepri вокруг выбора задачи и ветка FPU. Если задача пользовалась FPU, её кадр от процессора — 26 слов вместо 8, а PendSV дописывает ещё S16–S31, 16 слов. Адреса стеков условные.',
    cols: [[{ title: 'Код ядра, сокращён', code: `
void xPortSysTickHandler(void) §tick
{
    if (xTaskIncrementTick()) §inc
        ICSR = PENDSVSET; §pend
}

xPortPendSVHandler: §pendsv
  mrs   r0, psp §mrs
  ldr   r3, =pxCurrentTCB
  ldr   r2, [r3] §tcb
  stmdb r0!, {r4-r11, r14} §save
  str   r0, [r2] §store
  stmdb sp!, {r0, r3}
  bl    vTaskSwitchContext §pick
  ldmia sp!, {r0, r3}
  ldr   r1, [r3]
  ldr   r0, [r1] §load
  ldmia r0!, {r4-r11, r14} §restore
  msr   psp, r0 §psp
  bx    r14 §bx` },
    { title: 'Ядро FreeRTOS', draw: (s) => regs(['pxCurrentTCB', s.tcb], ['A', s.stA], ['B', s.stB],
      ['TCB A: вершина', typeof s.topA === 'number' ? hex(s.topA) : s.topA], ['TCB B: вершина', typeof s.topB === 'number' ? hex(s.topB) : s.topB]) }], [
      { title: 'Процессор', draw: (s) => regs(['Работает', s.mode], ['PSP', hex(s.psp)], ['R0', s.r0], ['R4–R11', s.r4], ['LR (R14)', s.lr]) },
      { title: 'Стеки задач: старшие адреса сверху, hex', draw: (s) => {
        const marks = [['PSP', s.psp], ['R0', Number(s.r0)]];
        return h('div', { class: 'w-sp-two' }, stack('A', A, s.a, marks), stack('B', B, s.b, marks));
      } },
    ]],
  };
})();

// ───────────── step-boot ─────────────
const BOOT = (() => {
  const steps = run({ pc: '—', sp: '—', vtor: 0, fpu: 'закрыт', ram: ['мусор', 'мусор', 'мусор', 'мусор'] }, [
    ['Питание подано: во Flash прошивка целая, а в SRAM случайные числа, потому что её никто не заполнял.', {}],
    ['Процессор сам прочитал первое слово таблицы векторов и положил его в указатель стека MSP — это конец SRAM.', { cur: ['v0'], sp: 0x20020000, src: 0 }],
    ['Второе слово — адрес Reset_Handler: он попал в PC, а единица в младшем бите означает только набор инструкций Thumb.', { cur: ['v1'], pc: 'Reset_Handler', src: 1 }],
    ['Первая инструкция ещё раз ставит SP тем же числом: это нужно, если сюда пришли не через сброс.', { cur: ['sp'], src: null }],
    ['SystemInit открыла доступ к FPU и записала адрес таблицы векторов; .data ещё не готова, поэтому глобальным переменным здесь верить нельзя.', { cur: ['init'], pc: 'SystemInit', fpu: 'открыт', vtor: 0x08000000 }],
    ['Начался цикл копирования: слово 50 из Flash переписано в SRAM, и speed получила своё начальное значение.', { cur: ['data'], pc: 'Reset_Handler', ram: [50, 'мусор', 'мусор', 'мусор'], src: 2 }],
    ['Цикл дошёл до _edata: скопирована и baud, вся секция .data готова.', { cur: ['data'], ram: [50, 115200, 'мусор', 'мусор'], src: 3 }],
    ['Второй цикл залил нулями .bss от _sbss до _ebss: во Flash эти нули не хранятся, известны только границы.', { cur: ['bss'], ram: [50, 115200, 0, 0], src: null }],
    ['__libc_init_array вызвала конструкторы глобальных объектов C++: память для них уже готова.', { cur: ['libc'], pc: '__libc_init_array' }],
    ['Только теперь вызвана main(): переменные на местах, стек есть, частота пока 16 МГц от внутреннего генератора.', { cur: ['main'], pc: 'main' }, 'ok'],
  ]);
  const val = (v) => (typeof v === 'number' ? `${v}` : v);
  return {
    label: 'От сброса до main()', steps,
    foot: 'Порядок взят из startup_stm32f446xx.s: SystemInit идёт до копирования .data, а не после. Процессор читает слова по адресам 0x00000000 и 0x00000004 — при BOOT0 = 0 там видна Flash с адреса 0x08000000. Адреса функций и переменных условные, начало Flash, SRAM и вершина стека — настоящие.',
    cols: [[{ title: 'startup_stm32f446xx.s, сокращён', code: `
g_pfnVectors:
  .word _estack §v0
  .word Reset_Handler §v1
  // …остальные обработчики

Reset_Handler:
  ldr  sp, =_estack §sp
  bl   SystemInit §init

CopyDataInit:       // .data
  ldr  r4, [r2, r3]
  str  r4, [r0, r3] §data
  adds r3, r3, #4
  // повторять до _edata

FillZerobss:        // .bss
  str  r3, [r2] §bss
  adds r2, r2, #4
  // повторять до _ebss

  bl   __libc_init_array §libc
  bl   main §main` }], [
      { title: 'Процессор', draw: (s) => regs(['PC', s.pc], ['SP (MSP)', typeof s.sp === 'number' ? hex(s.sp) : s.sp], ['VTOR', hex(s.vtor)], ['FPU', s.fpu]) },
      { title: 'SRAM', draw: (s) => mem('SRAM', [
        [0x2000000c, val(s.ram[3]), '.bss: errors'], [0x20000008, val(s.ram[2]), '.bss: ticks'],
        [0x20000004, val(s.ram[1]), '.data: baud'], [0x20000000, val(s.ram[0]), '.data: speed']]) },
      { title: 'Flash', draw: (s) => mem('Flash', [
        [0x08001a34, '115200', 'образ baud', s.src === 3 && 'hot'], [0x08001a30, '50', 'образ speed', s.src === 2 && 'hot'],
        [0x08000004, 0x080004c1, 'вектор сброса', s.src === 1 && 'hot'], [0x08000000, 0x20020000, '_estack', s.src === 0 && 'hot']]) },
    ]],
  };
})();

// ───────────── step-raii ─────────────
const RAII = (() => {
  const steps = run({ cpp: '1 — свободен', c: '1 — свободен', obj: 'нет', cppRet: '—', cRet: '—', duty: 'ещё не нужен', bus: 'свободна' }, [
    ['Обе функции читают датчик по SPI: пока CS в единице, датчик не слушает шину.', { cur: ['fn'] }],
    ['CS опущен: в C++ это сделал конструктор объекта cs, в C — обычный вызов.', { cur: ['take'], cpp: '0 — выбран', c: '0 — выбран', obj: 'жив', duty: 'программист', bus: 'читаем датчик' }],
    ['Первый обмен удался, обе функции идут дальше.', { cur: ['one'] }],
    ['Второй обмен не удался, и обе функции выходят раньше времени через return.', { cur: ['two', 'exit'], cppRet: 'false', cRet: 'false' }, 'warn'],
    ['В C++ при выходе из блока вызван деструктор, и CS поднялся сам; в C перед этим return строку с CS забыли.', { cur: ['exit', 'dtor'], cpp: '1 — свободен', obj: 'уничтожен', duty: 'никто' }, 'bad'],
    ['Программа обращается к другому чипу: в версии на C датчик всё ещё выбран и отвечает одновременно с ним, данные на MISO испорчены.', { cur: [], bus: 'второй чип' }, 'bad'],
    ['Без ошибок обе версии ведут себя одинаково, поэтому утечку легко не заметить: в C++ CS поднимает деструктор, в C — последний gpio_write.', { cur: ['ok', 'dtor', 'give'], cpp: '1 — свободен', c: '1 — свободен', cppRet: 'true', cRet: 'true', duty: 'программист', bus: 'свободна' }, 'ok'],
  ]);
  const leak = (s) => s.duty === 'никто' && 'bad';
  return {
    label: 'Время жизни объекта и CS', steps,
    foot: 'С мьютексом то же самое: xSemaphoreTake в конструкторе, xSemaphoreGive в деструкторе. Забытый Give на раннем return означает, что следующая задача, которая ждёт с portMAX_DELAY, не проснётся никогда.',
    cols: [[{ title: 'C++: объект владеет CS', code: `
ChipSelect::~ChipSelect() §dtor
{ gpio_write(pin_, true); }

bool read_id(uint8_t &id) §fn
{
    ChipSelect cs(PIN_CS); §take
    if (!spi_transfer(0xF5, id)) §one
        return false;

    // новая проверка
    if (!spi_transfer(0x00, id)) §two
        return false; §exit

    return id == 0x68; §ok
}` },
    { title: 'Состояние', draw: (s) => regs(['CS датчика', s.cpp], ['Объект cs', s.obj], ['Кто поднимет CS', s.obj === 'жив' ? 'деструктор' : '—'], ['Результат', s.cppRet], ['Шина SPI', s.bus]) }],
    [{ title: 'C: всё вручную', code: `
bool read_id(uint8_t *id) §fn
{
    gpio_write(PIN_CS, false); §take
    if (!spi_transfer(0xF5, id)) { §one
        gpio_write(PIN_CS, true);
        return false;
    }

    // новая проверка
    if (!spi_transfer(0x00, id)) §two
        return false; §exit

    gpio_write(PIN_CS, true); §give
    return *id == 0x68; §ok
}` },
    { title: 'Состояние', draw: (s) => regs(['CS датчика', s.c, leak(s)], ['Объект cs', 'в C его нет'], ['Кто поднимет CS', s.duty, leak(s)], ['Результат', s.cRet], ['Шина SPI', leak(s) && s.bus === 'второй чип' ? 'отвечают двое' : s.bus, leak(s) && s.bus === 'второй чип' && 'bad']) }]],
  };
})();

const HOW = ' Листайте кнопками или стрелками клавиатуры.';
const widget = (title, about, spec) => ({ title, about: about + HOW, mount: (el) => player(el, spec) });

export const widgets = {
  'step-stack': widget('Стек вызовов и указатели', 'Кадры функций появляются и исчезают, а адрес локальной переменной остаётся.', STACK),
  'step-irq': widget('Вход в прерывание и выход', 'Что процессор сохраняет сам, как возвращается и что будет, если не сбросить флаг.', IRQ),
  'step-dma': widget('Приём UART через DMA', 'Байты ложатся в кольцевой буфер без процессора, а он узнаёт о половине, конце и тишине.', DMA),
  'step-switch': widget('Переключение задач FreeRTOS', 'SysTick, PendSV, два стека и указатель, который переставляют с одного на другой.', SWITCH),
  'step-boot': widget('От сброса до main()', 'Как появляются стек, начальные значения и нули глобальных переменных.', BOOT),
  'step-raii': widget('Время жизни объекта: C++ и C', 'Одна и та же ошибка на шине в двух версиях функции.', RAII),
};
