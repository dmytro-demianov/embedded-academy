---
id: rtos-tasks
title: Задачи и планировщик
minutes: 50
skills: [rtos, freertos, cortexm]
summary: Научитесь создавать задачи FreeRTOS, раздавать им приоритеты и предсказывать, кто выполняется в каждый момент.
---
Вы добавили в прошивку задачу мигания светодиодом, и пропала связь по UART. Мигание написали через цикл `for` с пустым телом, а приоритет поставили повыше, чтобы моргало ровно. Планировщик сделал точно то, что просили: самая важная готовая задача заняла процессор навсегда.

FreeRTOS не угадывает намерения и не раздаёт время по справедливости. У неё одно правило, и его надо знать наизусть.

## Задача — функция, которая не возвращается

```c
static void blink_task(void *arg)
{
    (void)arg;
    for (;;) {
        HAL_GPIO_TogglePin(GPIOA, GPIO_PIN_5);
        vTaskDelay(pdMS_TO_TICKS(500));
    }
}
```

Выйти из функции задачи [[через `return` нельзя :: Задачу никто не вызывал как функцию, поэтому адреса, куда вернуться, на её стеке нет.]]: возвращаться некуда. Если задача больше не нужна, она вызывает `vTaskDelete(NULL)`.

Создают задачу так:

```c
BaseType_t ok = xTaskCreate(
    blink_task,     /* функция                                  */
    "blink",        /* имя, только для отладки                  */
    256,            /* стек в СЛОВАХ: 256 * 4 = 1024 байта      */
    NULL,           /* аргумент, придёт в arg                   */
    1,              /* приоритет: 0 — низший                    */
    NULL);          /* куда положить дескриптор, если нужен     */
configASSERT(ok == pdPASS);
```

Стек измеряется в словах, на Cortex-M слово — 4 байта. В ESP-IDF тот же параметр задаётся **в байтах**. Перенесённый с STM32 пример с числом 256 на ESP32 получит вчетверо меньше стека и упадёт.

Аргумент `arg` — просто указатель. Он должен жить дольше, чем создающая функция. Адрес её локальной переменной передавать нельзя.

После создания задач вызывают `vTaskStartScheduler()`. В обычной ситуации он не возвращается.

## Четыре состояния

<svg viewBox="0 0 660 230" role="img" aria-label="Состояния задачи: Ready, Running, Blocked, Suspended и переходы между ними">
<g fill="none" stroke="currentColor"><rect x="40" y="30" width="140" height="44" rx="6"/><rect x="300" y="30" width="140" height="44" rx="6" stroke="var(--accent)" stroke-width="2"/><rect x="300" y="160" width="140" height="44" rx="6"/><rect x="40" y="160" width="140" height="44" rx="6"/></g>
<g font-size="14" fill="currentColor" text-anchor="middle"><text x="110" y="57">Ready</text><text x="370" y="57">Running</text><text x="370" y="187">Blocked</text><text x="110" y="187">Suspended</text></g>
<g stroke="var(--muted)" fill="none"><path d="M180 44 H292"/><path d="M300 62 H188"/><path d="M370 74 V152"/><path d="M300 168 L176 80"/><path d="M110 160 V82"/><path d="M300 192 H188"/></g>
<g fill="var(--muted)"><path d="M300 44 l-9 -4 v8z"/><path d="M180 62 l9 -4 v8z"/><path d="M370 160 l-4 -9 h8z"/><path d="M168 74 l10 2 -5 7z"/><path d="M110 74 l-4 9 h8z"/><path d="M180 192 l9 -4 v8z"/></g>
<g font-size="12" fill="var(--muted)"><text x="205" y="36">выбрали</text><text x="205" y="80">вытеснили</text><text x="380" y="118">ждёт время, очередь, семафор</text><text x="250" y="128">дождалась</text><text x="118" y="125">vTaskResume</text><text x="195" y="210">vTaskSuspend</text></g>
</svg>

- **Running** — выполняется. На одном ядре такая задача ровно одна.
- **Ready** — может работать, но процессор занят другой.
- **Blocked** — ждёт события или времени. Процессор не тратит.
- **Suspended** — выключена вызовом `vTaskSuspend()`. Нужна редко.

Хорошая задача почти всё время проводит в Blocked. Если вы не можете назвать место, где задача блокируется, она съест процессор.

## Правило планировщика

**Выполняется готовая задача с наибольшим приоритетом.** Число больше — задача важнее. Приоритеты идут от 0 до `configMAX_PRIORITIES - 1`.

Правило действует непрерывно, а не раз в тик. Если прерывание положило байт в очередь и разбудило важную задачу, переключение произойдёт сразу после прерывания.

Когда готовых задач с высшим приоритетом несколько, они делят время по кругу и меняются на каждом тике (time slicing). Тик — периодическое прерывание, частоту задаёт `configTICK_RATE_HZ`, обычно 1000 Гц.

:::more Если тик раз в миллисекунду, почему задача просыпается быстрее?
Тик нужен для двух вещей: считать время и делить процессор между задачами равного приоритета. Остальные переключения от него не зависят.

Планировщик запускается в тот момент, когда меняется список готовых задач: прерывание отдало семафор, задача послала сообщение или заблокировалась. Поэтому важная задача просыпается от события через микросекунды. А вот `vTaskDelay` отсчитывает именно тики и точнее одного тика быть не может.
:::

Если все задачи спят, работает служебная задача **idle** с приоритетом 0. Она освобождает память удалённых задач и может усыплять процессор. Если ваша задача с приоритетом выше нуля никогда не блокируется, idle не получит времени.

:::analogy
Блокировка похожа на `await`: задача отдаёт процессор, пока ждёт результат. Но `await` в JavaScript — единственное место, где вас могут сменить. Задачу FreeRTOS вытеснят и между двумя соседними командами, без её согласия. И ещё одно отличие от PHP-FPM: там ОС старается дать время каждому процессу. Здесь низкоприоритетная задача может не выполниться никогда.
:::

## Что происходит при переключении

У каждой задачи свой стек и небольшая структура **TCB** (task control block) с её состоянием. На Cortex-M4 переключает прерывание [[PendSV :: Прерывание Cortex-M, которое вызывает само ПО. Приоритет низший, поэтому переключение не мешает настоящим прерываниям.]] с самым низким приоритетом. Оно сохраняет регистры R4–R11 в стек уходящей задачи (остальные ядро процессора сохранило само при входе), меняет указатель стека и восстанавливает регистры следующей. Если задача пользовалась FPU, сохраняются и его регистры, поэтому такой задаче нужно больше стека.

Смотрите на [[PSP :: Process Stack Pointer: указатель стека текущей задачи. У прерываний свой, MSP.]] и на два стека: регистры A остаются в её стеке, а процессор уходит в стек B.

:::widget step-switch
:::

## Запуск на Mac

FreeRTOS умеет работать как обычная программа: порт [[Posix :: Набор стандартных функций Unix-систем. На Mac и Linux потоки, сигналы и файлы вызываются одинаково.]] делает из каждой задачи поток. Точность времени здесь не та, что на плате, зато правила планировщика настоящие. Это стенд для всего модуля.

```bash
mkdir rtos-host && cd rtos-host
git clone --depth 1 https://github.com/FreeRTOS/FreeRTOS-Kernel.git
```

Рядом положите `FreeRTOSConfig.h`:

```c
#pragma once
#include <stdio.h>
#include <stdlib.h>
#define configUSE_PREEMPTION              1
#define configUSE_TIME_SLICING            1
#define configTICK_RATE_HZ                1000
#define configTICK_TYPE_WIDTH_IN_BITS     TICK_TYPE_WIDTH_32_BITS
#define configMAX_PRIORITIES              5
#define configMINIMAL_STACK_SIZE          128
#define configMAX_TASK_NAME_LEN           16
#define configTOTAL_HEAP_SIZE             ( 64 * 1024 )
#define configUSE_MUTEXES                 1
#define configUSE_COUNTING_SEMAPHORES     1
#define configUSE_TASK_NOTIFICATIONS      1
#define configUSE_TIMERS                  1
#define configTIMER_TASK_PRIORITY         ( configMAX_PRIORITIES - 1 )
#define configTIMER_TASK_STACK_DEPTH      configMINIMAL_STACK_SIZE
#define configTIMER_QUEUE_LENGTH          10
#define configUSE_IDLE_HOOK               0
#define configUSE_TICK_HOOK               0
#define configCHECK_FOR_STACK_OVERFLOW    0
#define INCLUDE_vTaskDelay                1
#define INCLUDE_xTaskDelayUntil           1
#define INCLUDE_vTaskDelete               1
#define INCLUDE_vTaskSuspend              1
#define INCLUDE_uxTaskGetStackHighWaterMark 1
#define configASSERT( x ) \
    do { if( !( x ) ) { printf( "ASSERT %s:%d\n", __FILE__, __LINE__ ); abort(); } } while( 0 )
```

`Makefile` (отступы — табуляция):

```makefile
K   := FreeRTOS-Kernel
P   := $(K)/portable/ThirdParty/GCC/Posix
SRC := $(K)/tasks.c $(K)/queue.c $(K)/list.c $(K)/timers.c $(K)/event_groups.c \
       $(K)/portable/MemMang/heap_4.c $(P)/port.c $(P)/utils/wait_for_event.c
INC := -I. -I$(K)/include -I$(P) -I$(P)/utils
APP ?= main

run: $(APP)
	./$(APP)
$(APP): $(APP).c $(SRC) FreeRTOSConfig.h
	clang -std=gnu11 -Wall -Wextra -g $(INC) $(APP).c $(SRC) -o $@
```

И `main.c`:

```c
#include <stdio.h>
#include "FreeRTOS.h"
#include "task.h"

static void blink(void *arg)
{
    const char *name = arg;
    for (;;) {
        printf("%5lu %s\n", (unsigned long)xTaskGetTickCount(), name);
        vTaskDelay(pdMS_TO_TICKS(500));
    }
}

static void stop(void *arg)
{
    (void)arg;
    vTaskDelay(pdMS_TO_TICKS(2200));
    exit(0);
}

int main(void)
{
    setvbuf(stdout, NULL, _IONBF, 0);
    xTaskCreate(blink, "a", configMINIMAL_STACK_SIZE, "A", 1, NULL);
    xTaskCreate(blink, "b", configMINIMAL_STACK_SIZE, "B", 2, NULL);
    xTaskCreate(stop, "stop", configMINIMAL_STACK_SIZE, NULL, 3, NULL);
    vTaskStartScheduler();
    return 1;
}
```

`make` напечатает пары строк: `1 B`, `1 A`, `501 B`, `501 A` и так далее. Одна функция дала две задачи, у каждой свои локальные переменные. B идёт первой: её приоритет выше, хотя создали её второй.

На STM32 те же файлы ядра добавляет CubeMX. Он предлагает обёртку CMSIS-RTOS v2 (`osThreadNew`, `osDelay`), под ней тот же FreeRTOS.

:::note
SysTick на плате нужен и FreeRTOS, и HAL. Для HAL в CubeMX выбирают другой таймер (SYS → Timebase Source), например TIM6. Тогда `HAL_Delay()` и таймауты HAL не зависят от планировщика.
:::

## Как раздать приоритеты

Приоритет отражает **срочность**, а не важность для пользователя. Чем короче допустимая задержка, тем выше приоритет. Обычная раскладка: обработка данных из прерываний — вверху, регулярное управление — ниже, протоколы — в середине, экран и логи — внизу. Подробный расчёт — в [уроке про дедлайны](#/l/rtos-timing/успеют-ли-все).

## Типичные ошибки

- **Ожидание в цикле.** `while (!flag) {}` в важной задаче останавливает всех, кто ниже. Ждите на [объекте ядра](#/l/rtos-queues/когда-очередь-лишняя).
- **`HAL_Delay()` в задаче.** Она крутит цикл и держит процессор. Нужна `vTaskDelay()`.
- **`vTaskDelay(500)` без `pdMS_TO_TICKS`.** Аргумент — тики. При тике 100 Гц получится 5 секунд.
- **Не проверить результат `xTaskCreate`.** Не хватило [[кучи :: Стек новой задачи выделяется из кучи FreeRTOS, её размер задан в `FreeRTOSConfig.h`.]] — задачи просто нет.
- **Всем поставить одинаковый высокий приоритет.** Срочная задача будет ждать конца чужого тика.

:::task Уморить задачу голодом
Железо не нужно, работаем на стенде.

1. Добавьте в `main.c` задачу `hog` с телом `for (;;) {}` и приоритетом 2.
2. До запуска запишите, что напечатают A и B. Запустите `make`.
3. Дайте `hog` приоритет 1, потом 0. Каждый раз сначала предсказание, потом запуск.
4. Верните приоритет 2 и добавьте в цикл `vTaskDelay(1)`.

Готово, когда все четыре предсказания совпали с выводом или вы можете объяснить расхождение.
:::

:::answer Что должно получиться
Приоритет 2: A молчит, B печатает, потому что делит время с `hog` на равных. Приоритет 1: печатают обе, A делит время с `hog`. Приоритет 0: печатают обе, `hog` работает только в паре с idle. С `vTaskDelay(1)` блокируются все, и приоритет на глаз не заметен.
:::

## Проверка себя

```quiz
[
{"q":"Задача с приоритетом 3 проснулась, пока работает задача с приоритетом 1. До следующего тика ещё 0,8 мс. Когда произойдёт переключение?","options":["На следующем тике","Сразу","Когда задача 1 вызовет vTaskDelay"],"answer":1,"why":"Тик нужен для времени и деления между равными. Более важная готовая задача вытесняет текущую немедленно."},
{"q":"Код с xTaskCreate(..., 256, ...) перенесли со STM32 на ESP-IDF без изменений. Что произойдёт со стеком?","options":["Станет 256 байт вместо 1024","Останется 1024 байта","Станет 256 КБ"],"answer":0,"why":"В обычной FreeRTOS размер в словах, в ESP-IDF — в байтах. Стек уменьшился вчетверо."},
{"q":"Три задачи с приоритетами 1, 2, 3 почти всегда в Blocked. Что делает процессор?","options":["Опрашивает задачи по кругу","Выполняет задачу с приоритетом 1","Выполняет idle"],"answer":2,"why":"Заблокированные задачи не выбираются. Остаётся idle, в которой можно усыплять чип."},
{"q":"В задачу передали адрес локальной переменной функции, которая создала задачу и вернулась. Чем это грозит?","options":["Ничем, FreeRTOS копирует аргумент","Задача прочитает мусор","xTaskCreate вернёт ошибку"],"answer":1,"why":"Передаётся только указатель. Место в стеке функции уже занято другими данными."}
]
```

## Источники

- [Mastering the FreeRTOS Real Time Kernel, глава 4](https://github.com/FreeRTOS/FreeRTOS-Kernel-Book/blob/main/ch04.md)
- [FreeRTOS: состояния задач](https://www.freertos.org/Documentation/02-Kernel/02-Kernel-features/01-Tasks-and-co-routines/02-Task-states)
- [Исходник порта Cortex-M4F: PendSV и SysTick](https://github.com/FreeRTOS/FreeRTOS-Kernel/blob/main/portable/GCC/ARM_CM4F/port.c)
- [ESP-IDF: отличия своей версии FreeRTOS](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/system/freertos_idf.html)
