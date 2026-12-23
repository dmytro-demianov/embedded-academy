---
id: mcu-hal
title: HAL, LL или регистры
minutes: 35
skills: [stm32, baremetal, ide, c, cortexm]
summary: Научитесь осознанно выбирать уровень доступа к железу, читать исходники HAL и находить причину его отказов.
---
На форумах спорят: «HAL для новичков, настоящие инженеры пишут на регистрах». В вакансиях просят и то и другое. На проекте вы увидите смесь: инициализация на HAL, [[горячий обработчик :: Код, который выполняется очень часто. В нём каждый лишний такт умножается на тысячи вызовов в секунду.]] на регистрах.

Вопрос не в чистоте жанра, а в цене: сколько стоит вызов, кто поддерживает код и что делать, когда функция вернула ошибку.

## Три уровня

| | Регистры (CMSIS) | LL | HAL |
|---|---|---|---|
| Что это | имена адресов и битов | тонкие `inline`-функции | драйверы с состоянием |
| Пример | `GPIOA->BSRR = 1U << 5;` | `LL_GPIO_SetOutputPin(…)` | `HAL_GPIO_WritePin(…)` |
| Проверка ошибок и тайм-ауты | сами | сами | есть |
| Прерывания и DMA | сами | сами | готовые схемы и колбэки |
| Перенос на другой STM32 | переписывать | частично | в основном сохраняется |

CMSIS — общий стандарт Arm: заголовок `stm32f446xx.h` с регистрами и функции ядра вроде `NVIC_EnableIRQ`. HAL и LL построены поверх него. Поэтому уровни совместимы в одном проекте.

:::analogy
Регистры — чистый SQL, LL — построитель запросов, HAL — Doctrine. ORM экономит недели, пока не нужен необычный запрос, и плох, если не понимаешь, какой SQL он породил. Аналогия ломается на масштабе: лишний запрос стоит миллисекунду сервера, а лишние 100 тактов в обработчике могут означать потерянный байт.
:::

## Одна нога, три способа

```c
void led_on_registers(void)
{
    GPIOA->BSRR = GPIO_BSRR_BS5;
}

void led_on_hal(void)
{
    HAL_GPIO_WritePin(GPIOA, GPIO_PIN_5, GPIO_PIN_SET);
}
```

```c
#include "stm32f4xx_ll_gpio.h"

void led_on_ll(void)
{
    LL_GPIO_SetOutputPin(GPIOA, LL_GPIO_PIN_5);
}
```

Я собрал их компилятором clang [[с `-Os` :: Уровень оптимизации «меньше размер». На нём часто собирают прошивки для выпуска.]] для Cortex-M4. Регистры и LL дали **одинаковый** машинный код: четыре инструкции и возврат. Вариант HAL — вызов отдельной функции с проверкой аргумента, ещё около пяти инструкций.

Разница — десяток тактов, меньше 0,1 мкс при 180 МГц. Для светодиода это ноль. Для [[программной шины :: Bit-banging: код сам дёргает ноги, изображая SPI или I²C. На 5 МГц между фронтами всего 18 тактов ядра.]] на 5 МГц — провал.

## Где HAL действительно тяжёлый

Размер отдельных функций при тех же настройках (`-Os`, HAL 1.8.6, без проверок параметров):

| Функция | Размер, байт |
|---|---|
| `HAL_GPIO_Init` | 408 |
| `HAL_RCC_OscConfig` | 864 |
| `HAL_UART_Transmit` | 162 |
| `HAL_UART_IRQHandler` | 696 |

Числа вашего GCC будут другими, порядок сохранится. При 512 КБ Flash это мелочь. На чипе с 16 КБ — уже аргумент.

Важнее размер пути в обработчике. `HAL_UART_IRQHandler` на каждый байт проверяет все возможные события и ошибки. На 115 200 бод это незаметно. На 2 Мбод байт приходит каждые 5 мкс, и накладные расходы становятся главным потребителем. Там берут [DMA](#/l/mcu-dma) или пишут свой обработчик.

## Как устроен HAL

Поняв одну схему, вы прочитаете любой его драйвер.

1. **Дескриптор** — структура вроде `UART_HandleTypeDef`: адрес периферии, настройки, состояние, указатели на буферы.
2. **`HAL_xxx_Init()`** раскладывает настройки по регистрам и вызывает **`HAL_xxx_MspInit()`**. Там ваша, [[зависящая от платы часть :: Msp — MCU specific package: место, где HAL просит вас подключить блок к конкретным ногам и тактам.]]: такты, ноги, DMA, NVIC.
3. **Три варианта операций**: блокирующий, `_IT` с прерываниями, `_DMA`.
4. **Обработчик** `HAL_xxx_IRQHandler()` разбирается с флагами и вызывает **колбэк** — [слабую функцию](#/l/mcu-boot/слабые-обработчики), которую вы переопределяете.
5. **Результат**: `HAL_OK`, `HAL_ERROR`, `HAL_BUSY`, `HAL_TIMEOUT`.

<svg viewBox="0 0 600 274" role="img" aria-label="Слева путь вниз: ваш код вызывает HAL_UART_Transmit_IT, та включает прерывание TXE в USART2. Справа путь вверх: прерывание, USART2_IRQHandler, HAL_UART_IRQHandler, ваш колбэк" font-family="sans-serif" font-size="13" fill="currentColor">
<defs><marker id="hal-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs>
<text x="5" y="20" fill="var(--muted)">ваш код</text>
<text x="5" y="102" fill="var(--muted)">HAL</text>
<text x="5" y="250" fill="var(--muted)">железо</text>
<rect x="75" y="8" width="200" height="40" rx="6" fill="none" stroke="var(--accent)" stroke-width="2.5"/>
<text x="175" y="33" text-anchor="middle">send_good()</text>
<rect x="75" y="90" width="200" height="40" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="175.0" y="114.5" text-anchor="middle">HAL_UART_Transmit_IT()</text>
<path d="M175 48V88" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#hal-a)"/>
<rect x="355" y="8" width="235" height="40" rx="6" fill="none" stroke="var(--accent)" stroke-width="2.5"/>
<text x="472" y="33" text-anchor="middle">HAL_UART_TxCpltCallback()</text>
<rect x="355" y="90" width="235" height="40" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="472.5" y="114.5" text-anchor="middle">HAL_UART_IRQHandler()</text>
<rect x="355" y="164" width="235" height="40" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="472.5" y="188.5" text-anchor="middle">USART2_IRQHandler()</text>
<path d="M472 164V132" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#hal-a)"/>
<path d="M472 90V50" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#hal-a)"/>
<rect x="75" y="232" width="515" height="36" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="332.5" y="254.5" text-anchor="middle">регистры USART2</text>
<path d="M175 130V230" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#hal-a)"/>
<path d="M472 232V206" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#hal-a)"/>
<text x="480" y="223" fill="var(--muted)">прерывание</text>
<text x="480" y="74" fill="var(--muted)">передано всё</text>
<text x="183" y="185" fill="var(--muted)">включает</text>
<text x="183" y="202" fill="var(--muted)">прерывание TXE</text>
<text x="183" y="74" fill="var(--muted)">вернёт OK или BUSY</text>
</svg>

Функция `HAL_Init()` тоже делает немало: включает кеши и предвыборку Flash, отдаёт все биты приоритета вытеснению, запускает SysTick на 1 мс и вызывает `HAL_MspInit()`.

:::note
Пишите код между метками `USER CODE BEGIN` и `USER CODE END`. Всё за их пределами CubeMX сотрёт при следующей генерации. Свою логику лучше держать в отдельных файлах, а сгенерированный `main.c` оставить тонким.
:::

## Когда HAL вернул ошибку

Самая частая плохая привычка — не смотреть на результат:

```c
void send_bad(const uint8_t *data, uint16_t n)
{
    HAL_UART_Transmit_IT(&huart2, data, n);    /* ответ выброшен */
}

HAL_StatusTypeDef send_good(const uint8_t *data, uint16_t n)
{
    HAL_StatusTypeDef st = HAL_UART_Transmit_IT(&huart2, data, n);
    if (st == HAL_ERROR) {
        printf("uart: err=0x%08lx state=%lu\r\n",
               (unsigned long)HAL_UART_GetError(&huart2),
               (unsigned long)HAL_UART_GetState(&huart2));
    }
    return st;                                 /* HAL_BUSY решает вызывающий */
}
```

Первый вариант теряет сообщения, если предыдущее ещё уходит: функция возвращает `HAL_BUSY` и не делает ничего.

:::more Почему HAL не ставит сообщение в очередь?
Он не копирует данные, а запоминает только указатель и длину. Для очереди нужна память, и библиотека не знает, сколько её выделить и что делать при переполнении: ждать, выбросить старое или новое. Это решение зависит от изделия, поэтому оставлено вам.

Обычный выход — [кольцевой буфер](#/l/c-ringbuf/встраиваем-в-приём-uart): код складывает туда сообщения, а `HAL_UART_TxCpltCallback` запускает отправку следующего куска.
:::

План разбора:

1. Посмотрите код возврата, затем `ErrorCode` в дескрипторе.
2. Перейдите в исходник функции и найдите, какая ветка вернула ошибку. Это обычный C в папке `Drivers`.
3. Сравните регистры в отладчике с описанием в [Reference Manual](#/l/mcu-docs).
4. Проверьте errata.

Начинающие боятся открывать исходники HAL. Напрасно: это лучший бесплатный пример того, в каком порядке трогать регистры.

## Смешивать можно, но аккуратно

Рабочий приём: инициализация на HAL, горячий путь на регистрах.

```c
static volatile uint8_t  rx_ring[256];
static volatile uint32_t rx_head;
static volatile uint32_t rx_errors;

/* USART2 настроен через MX_USART2_UART_Init() */
void uart_rx_fast_start(void)
{
    USART2->CR1 |= USART_CR1_RXNEIE;
    HAL_NVIC_SetPriority(USART2_IRQn, 5, 0);
    HAL_NVIC_EnableIRQ(USART2_IRQn);
}

void USART2_IRQHandler(void)          /* вместо HAL_UART_IRQHandler */
{
    uint32_t sr = USART2->SR;
    if (sr & (USART_SR_RXNE | USART_SR_ORE)) {
        uint8_t b = (uint8_t)USART2->DR;     /* SR, затем DR: сброс флагов */
        if (sr & (USART_SR_ORE | USART_SR_FE | USART_SR_NE)) {
            rx_errors++;
        }
        if (sr & USART_SR_RXNE) {
            rx_ring[rx_head % sizeof rx_ring] = b;
            rx_head++;
        }
    }
}
```

Правило: **у каждой операции один хозяин**. Приём здесь полностью ваш, поэтому `HAL_UART_Receive_IT` вызывать нельзя: у HAL своё представление о состоянии, и он о вашем коде не знает. Блокирующий `HAL_UART_Transmit` при этом работает.

## Как выбирать

| Ситуация | Разумный выбор |
|---|---|
| Прототип, сложная периферия: USB, Ethernet, SD | HAL |
| Обычное изделие на STM32 | HAL, горячие места на LL или регистрах |
| Чип с малой Flash | LL или регистры |
| Обработчик с жёстким временем | регистры |
| Несколько производителей чипов | свой слой поверх или [Zephyr](#/l/rtos-zephyr) |
| Собеседование и поиск ошибок | надо понимать регистры |

Сначала измерьте, потом оптимизируйте. Счётчик тактов ядра DWT покажет цену вызова (помните про [такты ожидания Flash](#/l/mcu-clock/перед-разгоном-flash-и-питание): первый вызов медленнее):

```c
uint32_t cycles_of_hal_write(void)
{
    CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
    DWT->CYCCNT = 0;
    DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;

    uint32_t start = DWT->CYCCNT;
    HAL_GPIO_WritePin(GPIOA, GPIO_PIN_5, GPIO_PIN_SET);
    return DWT->CYCCNT - start;
}
```

:::analogy
Это профилировщик вроде Blackfire, только встроенный в процессор и с точностью до такта. Отличие: он мерит всё подряд, включая прерывания, попавшие в интервал. Поэтому берите минимум из многих замеров, а не один.
:::

## Свой тонкий слой

Логика изделия не должна знать ни о HAL, ни о регистрах. Пусть она вызывает `led_set(true)`, а внутри — что угодно:

```c
/* board.h: договор с платой */
void     led_set(bool on);
uint32_t time_ms(void);

/* board_nucleo.c: реализация */
void led_set(bool on)
{
    HAL_GPIO_WritePin(GPIOA, GPIO_PIN_5, on ? GPIO_PIN_SET : GPIO_PIN_RESET);
}

uint32_t time_ms(void)
{
    return HAL_GetTick();
}
```

Выигрыш двойной: логику можно проверять [тестами на компьютере](#/l/dbg-unit) с поддельной платой, а смена чипа затронет один файл. Для бэкендера это обычная инверсия зависимостей.

## Типичные ошибки

- **`HAL_Delay` и блокирующие вызовы в прерывании.** Тайм-аут HAL считает по SysTick, а тот может быть заблокирован.
- **Тайм-аут `HAL_MAX_DELAY` повсюду.** Отвалился датчик — навсегда повисла программа.
- **Копия чужого кода инициализации.** Другая плата, другие ноги и другая частота.
- **Правка файлов в `Drivers`.** Потеряется при обновлении пакета.
- **Одинаковый код с разных серий.** У F4 регистр данных UART один, `DR`, у G4 и H7 — `RDR` и `TDR`. Уровень регистров не переносится.

:::task Измерить, а не спорить (нужна плата Nucleo, шаг 1 — без неё)
1. Откройте `HAL_GPIO_WritePin` и `HAL_UART_Transmit` в папке `Drivers`. Выпишите все причины, по которым вторая может вернуть не `HAL_OK`.
2. Измерьте через DWT три способа включить светодиод, по 100 замеров, возьмите минимум. Сравните `-O0` и `-Os`.
3. Замените `HAL_UART_IRQHandler` обработчиком из урока и сравните число тактов на байт.

Готово, когда у вас есть таблица с числами и вы можете назвать место в своём проекте, где разница важна. Если такого нет, это тоже ответ. Код на железе автором не прогонялся.
:::

:::answer Причины отказа HAL_UART_Transmit
- `HAL_BUSY` — передача уже идёт, состояние не `READY`.
- `HAL_ERROR` — указатель на данные `NULL` или длина 0.
- `HAL_TIMEOUT` — флаг `TXE` или `TC` не появился за отведённое время. Обычно выключен такт периферии или включён [[аппаратный контроль потока :: Ещё два провода, RTS и CTS: ими приёмник разрешает или запрещает передачу. Без разрешения передатчик ждёт.]], а собеседник молчит.
:::

## Проверьте себя

```quiz
[
{"q":"Чем LL_GPIO_SetOutputPin отличается от записи в BSRR при -Os?","options":["Добавляет проверку параметров и тайм-аут","Практически ничем: код тот же","Работает через прерывание порта"],"answer":1,"why":"Это inline-функция из одной записи. Сборка с -Os дала одинаковые инструкции."},
{"q":"HAL_UART_Transmit_IT вызвали дважды подряд, второе сообщение пропало. Почему?","options":["Второй вызов вернул HAL_BUSY, ответ не проверили","Второе сообщение перезаписало первое в общем буфере","HAL объединил два коротких сообщения в одно"],"answer":0,"why":"Пока идёт передача, HAL отказывает. Нужна очередь или повтор."},
{"q":"Где настраивать ноги и DMA, если проект использует HAL и CubeMX?","options":["Внутри файлов в папке Drivers","В каждом колбэке перед началом обмена","В HAL_xxx_MspInit для этой периферии"],"answer":2,"why":"MspInit придуман для части, зависящей от платы. Его вызывает HAL_xxx_Init."},
{"q":"Свой обработчик принимает байты через регистры. Что произойдёт при вызове HAL_UART_Receive_IT?","options":["Два хозяина приёма начнут мешать друг другу","HAL заметит чужой код и сразу вернёт HAL_ERROR","Скорость приёма вырастет примерно вдвое"],"answer":0,"why":"HAL ждёт, что байты заберёт его обработчик, и меняет те же биты. Об обходном пути он не знает."}
]
```

## Источники

- [Исходники HAL и LL для STM32F4](https://github.com/STMicroelectronics/stm32f4xx_hal_driver) — версия 1.8.6, по ней сделаны примеры и измерения размера.
- [Заголовки CMSIS для STM32F4](https://github.com/STMicroelectronics/cmsis_device_f4) — имена регистров и битов.
- [PM0214](https://www.st.com/resource/en/programming_manual/pm0214-stm32-cortexm4-mcus-and-mpus-programming-manual-stmicroelectronics.pdf) — ядро Cortex-M4 и его регистры.
