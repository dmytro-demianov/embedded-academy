---
id: uart-cli
title: Командная строка по UART
level: 2
hours: 14
hardware: [Nucleo-F446RE, кабель USB]
skills: [c, stm32, uart, irq, ide, tests]
lessons: [c-pointers, c-arrays-strings, c-callbacks, c-ringbuf, mcu-gpio, mcu-irq, bus-uart, dbg-log]
summary: Консоль с командами для платы — приём в прерывании, кольцевой буфер, разбор строки и таблица команд.
---
## Что получится

Подключаете плату по USB, открываете терминал и управляете ей текстом:

```text
> help
help   список команд
led    led on|off|blink <мс>
uptime время с запуска
adc    напряжение питания и температура кристалла
reset  перезапуск
> led blink 200
OK
> led blink abc
ERR: ожидалось число
```

Такая консоль потом переезжает во все следующие проекты. Через неё настраивают датчики, читают статистику и запускают самопроверку на производстве. По смыслу это `bin/console` из Symfony, только в нескольких килобайтах flash.

## Железо и схема

Внешних деталей нет. ST-LINK на плате Nucleo сам создаёт виртуальный COM-порт и соединён с USART2.

| Вывод STM32 | Куда | Назначение |
|---|---|---|
| PA2 | ST-LINK RX | USART2_TX, плата передаёт |
| PA3 | ST-LINK TX | USART2_RX, плата принимает |
| PA5 | LD2 | зелёный светодиод |
| PC13 | B1 | кнопка, нажатие = 0 |

<svg viewBox="0 0 640 146" role="img" aria-label="USART2 соединён с ST-LINK внутри платы">
<rect x="10" y="10" width="190" height="126" rx="8" fill="none" stroke="currentColor"/>
<text x="105" y="32" font-size="14" font-weight="600" text-anchor="middle" fill="currentColor">STM32F446RE</text>
<rect x="440" y="10" width="190" height="126" rx="8" fill="none" stroke="currentColor"/>
<text x="535" y="32" font-size="14" font-weight="600" text-anchor="middle" fill="currentColor">ST-LINK → USB</text>
<path d="M200 58H440" stroke="var(--accent)" stroke-width="2" fill="none"/>
<text x="190" y="62" font-size="13" text-anchor="end" fill="currentColor">PA2 (TX)</text>
<text x="450" y="62" font-size="13" fill="currentColor">RX</text>
<text x="320" y="53" font-size="12" text-anchor="middle" fill="var(--muted)">ответы</text>
<path d="M200 86H440" stroke="var(--accent)" stroke-width="2" fill="none"/>
<text x="190" y="90" font-size="13" text-anchor="end" fill="currentColor">PA3 (RX)</text>
<text x="450" y="90" font-size="13" fill="currentColor">TX</text>
<text x="320" y="81" font-size="12" text-anchor="middle" fill="var(--muted)">команды</text>
<path d="M200 114H440" stroke="var(--muted)" stroke-width="2" fill="none"/>
<text x="190" y="118" font-size="13" text-anchor="end" fill="currentColor">GND</text>
<text x="450" y="118" font-size="13" fill="currentColor">GND</text>
</svg>

```wiring
{
  "title": "Nucleo к Mac одним кабелем",
  "board": "nucleo",
  "parts": [
    {"id": "mac", "type": "mac"}
  ],
  "wires": [
    ["USB", "mac.USB"]
  ]
}
```

Настройка порта: 115200 бод, 8 бит, без чётности, 1 стоп-бит. На Mac порт виден как `/dev/cu.usbmodem…`, открыть его можно так: `screen /dev/cu.usbmodemXXXX 115200`. Выход из `screen` — `Ctrl-A`, затем `K`.

:::warning
Не подключайте к PA2 и PA3 второй USB-UART: на них уже работает ST-LINK. Два передатчика на одной линии могут повредить выводы. Для второго порта возьмите USART1 (PA9, PA10).
:::

## Архитектура

<svg viewBox="0 0 680 84" role="img" aria-label="Путь команды от прерывания до ответа">
<rect x="2" y="8" width="114" height="66" rx="8" fill="none" stroke="var(--accent)"/>
<text x="59" y="37" font-size="13" text-anchor="middle" fill="currentColor">Прерывание</text>
<text x="59" y="55" font-size="13" text-anchor="middle" fill="currentColor">USART2</text>
<path d="M119 41H139M133 36L139 41L133 46" stroke="var(--muted)" stroke-width="2" fill="none"/>
<rect x="142" y="8" width="114" height="66" rx="8" fill="none" stroke="currentColor"/>
<text x="200" y="37" font-size="13" text-anchor="middle" fill="currentColor">Кольцевой</text>
<text x="200" y="55" font-size="13" text-anchor="middle" fill="currentColor">буфер</text>
<path d="M260 41H280M274 36L280 41L274 46" stroke="var(--muted)" stroke-width="2" fill="none"/>
<rect x="283" y="8" width="114" height="66" rx="8" fill="none" stroke="currentColor"/>
<text x="340" y="37" font-size="13" text-anchor="middle" fill="currentColor">Редактор</text>
<text x="340" y="55" font-size="13" text-anchor="middle" fill="currentColor">строки</text>
<path d="M400 41H420M414 36L420 41L414 46" stroke="var(--muted)" stroke-width="2" fill="none"/>
<rect x="423" y="8" width="114" height="66" rx="8" fill="none" stroke="currentColor"/>
<text x="480" y="37" font-size="13" text-anchor="middle" fill="currentColor">Таблица</text>
<text x="480" y="55" font-size="13" text-anchor="middle" fill="currentColor">команд</text>
<path d="M541 41H561M555 36L561 41L555 46" stroke="var(--muted)" stroke-width="2" fill="none"/>
<rect x="564" y="8" width="114" height="66" rx="8" fill="none" stroke="var(--accent)"/>
<text x="621" y="37" font-size="13" text-anchor="middle" fill="currentColor">Ответ</text>
<text x="621" y="55" font-size="13" text-anchor="middle" fill="currentColor">в UART</text>
</svg>

Правило одно: в прерывании только положить байт в буфер. Разбор строки, печать и выполнение команд идут в главном цикле. Обработчик занимает доли микросекунды и не мешает остальным.

## Этап 1. Эхо через прерывание

Включите в CubeMX USART2 и его прерывание. Приём запускайте по одному байту, в колбэке кладите байт в [кольцевой буфер](#/l/c-ringbuf) и сразу перезапускайте приём.

```c
static uint8_t rx_byte;
static ringbuf_t rx;   /* ваш буфер из урока c-ringbuf */
static volatile uint32_t rx_lost;

void HAL_UART_RxCpltCallback(UART_HandleTypeDef *h)
{
    if (h->Instance == USART2) {
        if (!rb_push(&rx, rx_byte)) rx_lost++;
        HAL_UART_Receive_IT(h, &rx_byte, 1);
    }
}

void HAL_UART_ErrorCallback(UART_HandleTypeDef *h)
{
    /* после overrun HAL останавливает приём, его надо запустить снова */
    if (h->Instance == USART2) HAL_UART_Receive_IT(h, &rx_byte, 1);
}
```

- [ ] **Этап 1. Эхо.** Возвращайте каждый принятый байт обратно из главного цикла. **Готово, когда** вставка в терминал текста на 2000 символов возвращается без потерь, а счётчик `rx_lost` остаётся нулём. Нужна плата.

## Этап 2. Редактор строки

Соберите байты в строку. Обработайте `\r` и `\n` как конец ввода, `0x08` и `0x7F` как Backspace, остальные управляющие символы отбросьте. Длина строки ограничена, лишнее не пишется за границу массива.

- [ ] **Этап 2. Строка.** **Готово, когда** Backspace стирает символ и на экране, и в буфере, а строка из 500 символов не портит память и заканчивается сообщением об ошибке.

## Этап 3. Таблица команд

Разбор и поиск команды не зависят от железа. Их можно собрать и проверить на компьютере.

```c
// cli.h
#ifndef CLI_H
#define CLI_H
#define CLI_MAX_ARGS 6

typedef int (*cli_fn)(int argc, char **argv);

typedef struct {
    const char *name;
    const char *help;
    cli_fn fn;
} cli_cmd_t;

enum { CLI_OK = 0, CLI_EMPTY = 1, CLI_UNKNOWN = -1, CLI_TOO_MANY = -2 };

int cli_run(const cli_cmd_t *cmds, int count, char *line);
int cli_parse_u32(const char *s, unsigned long max, unsigned long *out);
#endif
```

```c
// cli.c
#include "cli.h"
#include <errno.h>
#include <stdlib.h>
#include <string.h>

/* Режет строку на месте: пробелы заменяются на '\0', копий и кучи нет. */
static int split(char *line, char **argv)
{
    int argc = 0;
    char *p = line;
    for (;;) {
        while (*p == ' ' || *p == '\t') p++;
        if (*p == '\0') return argc;
        if (argc == CLI_MAX_ARGS) return CLI_TOO_MANY;
        argv[argc++] = p;
        while (*p != '\0' && *p != ' ' && *p != '\t') p++;
        if (*p != '\0') *p++ = '\0';
    }
}

int cli_run(const cli_cmd_t *cmds, int count, char *line)
{
    char *argv[CLI_MAX_ARGS];
    int argc = split(line, argv);
    if (argc < 0) return argc;
    if (argc == 0) return CLI_EMPTY;
    for (int i = 0; i < count; i++) {
        if (strcmp(cmds[i].name, argv[0]) == 0) return cmds[i].fn(argc, argv);
    }
    return CLI_UNKNOWN;
}

/* 1 — успех. Отвергает пустую строку, минус, хвост и выход за предел. */
int cli_parse_u32(const char *s, unsigned long max, unsigned long *out)
{
    char *end;
    if (*s < '0' || *s > '9') return 0;
    errno = 0;
    unsigned long v = strtoul(s, &end, 10);
    if (*end != '\0' || errno != 0 || v > max) return 0;
    *out = v;
    return 1;
}
```

Таблицу объявляйте `static const`: тогда она лежит во flash и не занимает RAM.

- [ ] **Этап 3. Команды.** Реализуйте `help`, `led`, `uptime`, `adc`, `reset`. Для `reset` подойдёт `NVIC_SystemReset()`. **Готово, когда** тесты `cli.c` проходят на Mac, `help` строится из таблицы сам, а во время `led blink 200` консоль отвечает без задержек.

## Этап 4. Передача без ожидания

`HAL_UART_Transmit` держит процессор, пока не уйдёт последний байт. На 115200 бод один байт занимает около 87 мкс, а строка в 80 символов — почти 7 мс. Сделайте второй кольцевой буфер на передачу и выталкивайте его по прерыванию или через [DMA](#/l/mcu-dma).

- [ ] **Этап 4. Неблокирующий вывод.** Поднимите вывод GPIO перед печатью и опустите после, посмотрите импульс анализатором или осциллографом. **Готово, когда** печать строки в 80 символов занимает у главного цикла меньше 100 мкс. Нужны плата и анализатор; без анализатора измерьте счётчиком `DWT->CYCCNT`.

## Типичные проблемы

- **В терминале мусор.** Скорость не совпала или неверно указана частота кварца. Проверьте реальную частоту APB1: USART2 тактируется от неё.
- **Приём умирает после быстрой вставки.** Сработал overrun, а приём не перезапущен. Нужен `HAL_UART_ErrorCallback`.
- **Команда не находится, хотя выглядит правильно.** В конце строки остался `\r`. Напечатайте её байты в шестнадцатеричном виде.
- **Плата зависает при вводе.** Печатаете из прерывания блокирующей функцией. Перенесите печать в главный цикл.

## Как усложнить

- История команд по стрелкам: терминал шлёт `ESC [ A`, нужен маленький [автомат](#/l/c-fsm).
- Автодополнение по Tab.
- Приём через DMA с кольцевым режимом и событием IDLE.
- Команда `mem <адрес>` с проверкой диапазона, чтобы не поймать HardFault.
- Доступ по паролю для сервисных команд и подсчёт неудачных попыток.

## Что показать в README

- Запись сессии в терминале.
- Схему потока данных: прерывание → буфер → разбор → команда.
- Размер прошивки до и после (`arm-none-eabi-size`).
- Измерение загрузки процессора при непрерывном вводе.
- Как добавить свою команду: одна строка в таблице и одна функция.

:::note Что проверено
Код проекта сверен с документацией, но на реальной плате не запускался. Если что-то не собирается или ведёт себя иначе — сверяйтесь с документацией вашей версии HAL или ESP-IDF.
:::
