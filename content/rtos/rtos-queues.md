---
id: rtos-queues
title: Очереди и события
minutes: 45
skills: [rtos, freertos]
summary: Научитесь передавать данные между задачами через очередь и выбирать между очередью, уведомлением, группой событий и потоковым буфером.
---
Задача датчика меряет температуру, задача логов пишет её в UART. Самый простой обмен — глобальная структура: одна пишет, другая читает. Через неделю в логе появляется строка, где время от одного замера, а температура от другого. Задачу вытеснили между двумя присваиваниями.

Общую переменную можно защитить, но чаще лучше не иметь общей переменной вовсе. Данные передают через очередь: ядро копирует их целиком и само будит получателя.

## Очередь

Очередь (queue) — кольцевой буфер фиксированного размера внутри ядра. Элементы одинаковой длины, порядок «первым пришёл — первым вышел».

```c
QueueHandle_t q = xQueueCreate(8, sizeof(sample_t));  /* 8 мест */

xQueueSend(q, &s, ticks_to_wait);      /* копирует s внутрь очереди */
xQueueReceive(q, &s, ticks_to_wait);   /* копирует наружу           */
```

Три свойства, на которых всё держится:

1. **Копирование.** После `xQueueSend` локальную `s` можно менять и выбрасывать. Очередь хранит свою копию.
2. **Блокировка получателя.** Очередь пуста — задача переходит в Blocked и не тратит процессор. Данные пришли — просыпается.
3. **Блокировка отправителя.** Очередь полна — отправитель тоже может подождать.

<svg viewBox="0 0 600 172" role="img" aria-label="sensor_task копирует s в очередь на 8 мест, log_task получает копию самого старого элемента" font-family="sans-serif" font-size="13" fill="currentColor">
<defs><marker id="q-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs>
<rect x="5" y="40" width="110" height="56" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="60" y="63" text-anchor="middle">sensor_task</text>
<text x="60" y="82" text-anchor="middle">s</text>
<rect x="485" y="40" width="110" height="56" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="540" y="63" text-anchor="middle">log_task</text>
<text x="540" y="82" text-anchor="middle">s</text>
<rect x="172" y="48" width="32" height="40" fill="none" stroke="currentColor" stroke-width="1.5"/>
<rect x="204" y="48" width="32" height="40" fill="none" stroke="currentColor" stroke-width="1.5"/>
<rect x="236" y="48" width="32" height="40" fill="none" stroke="currentColor" stroke-width="1.5"/>
<rect x="268" y="48" width="32" height="40" fill="none" stroke="currentColor" stroke-width="1.5"/>
<rect x="300" y="48" width="32" height="40" fill="none" stroke="currentColor" stroke-width="1.5"/>
<rect x="332" y="48" width="32" height="40" fill="var(--accent)" fill-opacity=".25" stroke="var(--accent)" stroke-width="1.5"/>
<rect x="364" y="48" width="32" height="40" fill="var(--accent)" fill-opacity=".25" stroke="var(--accent)" stroke-width="1.5"/>
<rect x="396" y="48" width="32" height="40" fill="var(--accent)" fill-opacity=".25" stroke="var(--accent)" stroke-width="1.5"/>
<text x="348" y="73" text-anchor="middle">3</text>
<text x="380" y="73" text-anchor="middle">2</text>
<text x="412" y="73" text-anchor="middle">1</text>
<path d="M115 68H170" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#q-a)"/>
<path d="M428 68H483" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#q-a)"/>
<text x="143" y="60" text-anchor="middle">копия</text>
<text x="456" y="60" text-anchor="middle">копия</text>
<text x="300" y="30" text-anchor="middle">очередь samples, 8 мест</text>
<text x="135" y="122" text-anchor="middle" fill="var(--muted)">мест нет: отправитель ждёт</text>
<text x="135" y="139" text-anchor="middle" fill="var(--muted)">или сразу получает отказ</text>
<text x="460" y="122" text-anchor="middle" fill="var(--muted)">пусто: получатель спит</text>
<text x="460" y="139" text-anchor="middle" fill="var(--muted)">в Blocked до данных</text>
<text x="300" y="164" text-anchor="middle" fill="var(--muted)">1 — самый старый, он выйдет первым</text>
</svg>

Последний аргумент — сколько тиков ждать: `0` — не ждать, `portMAX_DELAY` — ждать всегда (при `INCLUDE_vTaskSuspend`, равном 1). Обе функции возвращают `pdPASS` при успехе, и этот результат надо проверять.

:::analogy
Это маленькая RabbitMQ внутри чипа: производитель и потребитель не знают друг о друге, пик нагрузки сглаживает буфер. Но сообщения живут в RAM и пропадают при сбросе, подтверждений и повторов нет. Мест не «сколько влезет на диск», а восемь. Что делать при переполнении, решаете вы в той же строке кода.
:::

## Рабочий пример

Файл `sensor.c` для [стенда из прошлого урока](#/l/rtos-tasks/запуск-на-mac), запуск — `make APP=sensor`:

```c
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include "FreeRTOS.h"
#include "task.h"
#include "queue.h"

typedef struct {
    uint32_t tick;
    int16_t  temp_c10;      /* десятые доли градуса */
} sample_t;

static QueueHandle_t samples;
static uint32_t dropped;

static void sensor_task(void *arg)
{
    (void)arg;
    int16_t t = 215;
    TickType_t wake = xTaskGetTickCount();
    for (;;) {
        sample_t s = { .tick = xTaskGetTickCount(), .temp_c10 = t++ };
        if (xQueueSend(samples, &s, 0) != pdPASS) {
            dropped++;
        }
        xTaskDelayUntil(&wake, pdMS_TO_TICKS(100));
    }
}

static void log_task(void *arg)
{
    (void)arg;
    sample_t s;
    for (unsigned n = 0; n < 5; n++) {
        if (xQueueReceive(samples, &s, pdMS_TO_TICKS(1000)) == pdPASS) {
            printf("%4lu мс: %d.%d C, потеряно %lu\n", (unsigned long)s.tick,
                   s.temp_c10 / 10, s.temp_c10 % 10, (unsigned long)dropped);
        } else {
            printf("датчик молчит секунду\n");
        }
    }
    exit(0);
}

int main(void)
{
    samples = xQueueCreate(8, sizeof(sample_t));
    configASSERT(samples != NULL);
    xTaskCreate(sensor_task, "sensor", 256, NULL, 2, NULL);
    xTaskCreate(log_task, "log", 256, NULL, 1, NULL);
    vTaskStartScheduler();
    return 1;
}
```

Обратите внимание на решения, а не на вызовы. Датчик отправляет с нулевым ожиданием: ритм измерений важнее одной потерянной строки лога. Потери считаются, а не проглатываются. Получатель ждёт секунду, а не вечно: так заметно, что датчик умолк.

## Сколько мест нужно

Глубина очереди — это запас на время, пока получатель занят. Если байты приходят каждые [[87 мкс :: Байт в UART — 10 бит со стартовым и стоповым: 10 / 115 200 с.]] (UART на 115200), а получатель может отвлечься на 10 мс, накопится около 115 байт. Нужна очередь больше, плюс запас.

:::more Как выбрать запас?
Расчёт прост: `время, на которое получатель может отвлечься / период прихода`. Здесь `10 мс / 87 мкс ≈ 115`.

Слабое место — первое число. Берите не обычную паузу, а худшую: самую долгую работу всех задач с более высоким приоритетом плюс самый длинный захват общего замка. Если вы её не мерили, начните с двойного размера и посмотрите на максимум заполнения в реальной работе.
:::

Глубокая очередь не спасает, если получатель **в среднем** медленнее отправителя. Она лишь отодвигает переполнение. Тогда уменьшают поток или ускоряют обработку.

Есть и обратная крайность: очередь на тысячу записей «чтобы точно хватило». Она съест память и скроет беду. Данные доедут, но с опозданием на секунды, а для регулятора старое измерение хуже пропущенного. Для показаний, где важно только последнее, берут очередь длиной 1 с перезаписью.

Глубину проверяют замером. `uxQueueMessagesWaiting()` возвращает число элементов в очереди; запоминайте максимум и выводите его в диагностике. Если пик за сутки — три из восьми, запас есть. Если восемь из восьми — вы уже теряете данные или задерживаете отправителя.

## Большие данные

Копировать кадр в 1 КБ дважды расточительно. Тогда в очередь кладут [[указатель на буфер :: 4 байта адреса вместо килобайта данных. Сами данные остаются на месте.]]. С ним появляется вопрос владения, и правило простое: отправил — больше не трогаешь. Буфер возвращают в [[пул :: Набор одинаковых буферов, выделенных один раз. Их берут и возвращают, а не создают заново.]] через вторую очередь, «свободные»:

```c
frame_t *f;
xQueueReceive(free_frames, &f, portMAX_DELAY);   /* взять пустой   */
fill(f);
xQueueSend(full_frames, &f, portMAX_DELAY);      /* отдать полный  */
/* f дальше не использовать */
```

<svg viewBox="0 0 600 190" role="img" aria-label="Указатель на буфер ходит по кругу: из очереди free_frames его берёт отправитель, заполняет и кладёт в full_frames, получатель разбирает и возвращает в free_frames" font-family="sans-serif" font-size="13" fill="currentColor">
<defs><marker id="own-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs>
<rect x="215" y="8" width="170" height="40" rx="6" fill="var(--accent)" fill-opacity=".25" stroke="var(--accent)" stroke-width="1.5"/>
<text x="300.0" y="32.5" text-anchor="middle">full_frames</text>
<rect x="215" y="140" width="170" height="40" rx="6" fill="var(--accent)" fill-opacity=".25" stroke="var(--accent)" stroke-width="1.5"/>
<text x="300.0" y="164.5" text-anchor="middle">free_frames</text>
<rect x="20" y="70" width="150" height="48" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="95.0" y="90.0" text-anchor="middle">отправитель</text>
<text x="95.0" y="107.0" text-anchor="middle">fill(f)</text>
<rect x="430" y="70" width="150" height="48" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="505.0" y="90.0" text-anchor="middle">получатель</text>
<text x="505.0" y="107.0" text-anchor="middle">разбирает кадр</text>
<path d="M95 70V28H213" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#own-a)"/>
<path d="M385 28H505V68" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#own-a)"/>
<path d="M505 118V160H387" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#own-a)"/>
<path d="M215 160H95V120" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#own-a)"/>
<text x="300" y="86" text-anchor="middle">ходит только указатель,</text>
<text x="300" y="103" text-anchor="middle">сам кадр 1 КБ на месте</text>
<text x="103" y="56" fill="var(--muted)">отдать полный</text>
<text x="497" y="56" text-anchor="end" fill="var(--muted)">взять полный</text>
<text x="497" y="138" text-anchor="end" fill="var(--muted)">вернуть пустой</text>
<text x="103" y="138" fill="var(--muted)">взять пустой</text>
</svg>

Обратите внимание на `&f`: копируется сам указатель, поэтому элемент очереди — `sizeof(frame_t *)`.

## Когда очередь лишняя

**Уведомление задачи** (task notification). У каждой задачи уже есть встроенное 32-битное значение, отдельный объект создавать не нужно. Годится как быстрый семафор, счётчик или набор флагов, если получатель ровно один.

```c
#define EV_BUTTON (1u << 0)
#define EV_ALARM  (1u << 1)

/* отправитель */
xTaskNotify(ui, EV_BUTTON, eSetBits);

/* получатель */
uint32_t ev = 0;
xTaskNotifyWait(0, UINT32_MAX, &ev, portMAX_DELAY);  /* на выходе сбросить биты */
if (ev & EV_BUTTON) { /* … */ }
if (ev & EV_ALARM)  { /* … */ }
```

Проверяйте все биты, а не через `else if`: за одно пробуждение могло прийти несколько событий. И помните: два нажатия подряд [[сольются в один бит :: Бит — это «было или не было». Поставить единицу второй раз ничего не меняет.]]. Нужен счёт — берите `xTaskNotifyGive()` и `ulTaskNotifyTake()`.

**Группа событий** (event group) — набор битов, которого могут ждать несколько задач, в том числе «все биты сразу»: сеть поднята И время получено.

**Потоковый буфер** (stream buffer) — поток байтов произвольной длины, удобен для UART. Рассчитан на одного писателя и одного читателя.

| Нужно | Инструмент |
|---|---|
| Передать структуры, писателей несколько | Очередь |
| Разбудить одну задачу | Уведомление |
| Дождаться нескольких условий, ждут несколько задач | Группа событий |
| Поток байтов, один писатель и один читатель | Потоковый буфер |
| Хранить только последнее значение | Очередь длиной 1 и `xQueueOverwrite()` |

## Типичные ошибки

- **Не проверить результат отправки.** Потери становятся невидимыми.
- **`portMAX_DELAY` везде.** Если отправитель сломался, получатель молча висит. Таймаут превращает тишину в диагностику.
- **Отправить указатель на локальную переменную.** Получатель прочитает чужой стек.
- **Ждать на двух очередях по очереди.** Пока задача спит на первой, вторая полнится. Сделайте одну очередь с полем «тип события».
- **Вызвать `xQueueSend` из прерывания.** Там нужен вариант с `FromISR`, о нём [урок про прерывания](#/l/rtos-isr/правило-fromisr).

:::task Устроить переполнение
Железо не нужно.

1. Запустите `sensor.c` как есть.
2. Замедлите получателя: добавьте после `printf` вызов `vTaskDelay(pdMS_TO_TICKS(300))` и увеличьте число строк до 20.
3. По периодам 100 и 300 мс посчитайте, на какой секунде появятся потери. Проверьте запуском.
4. Поменяйте политику: пусть при полной очереди выбрасывается **старый** замер, а новый остаётся.

Готово, когда расчёт сошёлся с точностью до пары замеров, а после четвёртого шага получатель видит свежие данные.
:::

:::answer Расчёт и решение
За 300 мс приходит три замера и уходит один, очередь растёт на два. Восемь мест заполнятся примерно за 1,2 с. Выбросить старый:

```c
if (xQueueSend(samples, &s, 0) != pdPASS) {
    sample_t old;
    if (xQueueReceive(samples, &old, 0) == pdPASS) {
        dropped++;
    }
    xQueueSend(samples, &s, 0);
}
```

Это верно, пока отправитель один. С несколькими место между вызовами может занять другой.
:::

## Проверка себя

```quiz
[
{"q":"После xQueueSend(q, &s, 0) == pdPASS задача сразу меняет s. Что увидит получатель?","options":["Старое значение","Новое значение","Зависит от приоритетов"],"answer":0,"why":"Элемент скопирован в очередь в момент отправки. Дальнейшие изменения s на копию не влияют."},
{"q":"Данные приходят 100 раз в секунду, обработка занимает 12 мс. Поможет ли очередь на 1000 элементов?","options":["Да, запаса хватит на 10 секунд работы","Нет, переполнится позже, но всё равно переполнится","Да, если поднять приоритет отправителя"],"answer":1,"why":"Обработка даёт около 83 элементов в секунду, приходит 100. Очередь растёт всегда, её размер меняет только срок."},
{"q":"Прерывание сообщает единственной задаче «данные готовы». Что легче всего по памяти?","options":["Очередь на один элемент","Группа событий","Уведомление задачи"],"answer":2,"why":"Место под уведомление уже есть в TCB, отдельный объект не создаётся."},
{"q":"Кнопку нажали дважды, пока задача была занята. Событие передали битом через eSetBits. Что узнает задача?","options":["Что кнопку нажимали","Что кнопку нажали два раза","Ничего, второй бит сотрёт первый"],"answer":0,"why":"Бит либо установлен, либо нет. Число событий он не хранит."}
]
```

## Источники

- [Mastering the FreeRTOS Real Time Kernel, глава 5: очереди](https://github.com/FreeRTOS/FreeRTOS-Kernel-Book/blob/main/ch05.md)
- [Глава 9: группы событий](https://github.com/FreeRTOS/FreeRTOS-Kernel-Book/blob/main/ch09.md)
- [Глава 10: уведомления задач](https://github.com/FreeRTOS/FreeRTOS-Kernel-Book/blob/main/ch10.md)
- [FreeRTOS: потоковые буферы и буферы сообщений](https://www.freertos.org/Documentation/02-Kernel/02-Kernel-features/04-Stream-and-message-buffers/01-RTOS-stream-and-message-buffers)
