---
id: rtos-timing
title: "Реальное время: дедлайны и джиттер"
minutes: 45
skills: [rtos, freertos, timers, cortexm]
summary: Научитесь держать точный период задачи, измерять джиттер и проверять расчётом, успевают ли все задачи.
---
Регулятор мотора рассчитан на 1000 вычислений в секунду. В задаче стоит `vTaskDelay(1)` и работа на 0,2 мс. По логике — тысяча раз в секунду. Мотор подрагивает, потому что период гуляет, а формула регулятора считает его постоянным.

В управлении и измерениях мало сделать верно, надо ещё вовремя. Урок о том, как это «вовремя» выразить числом и проверить.

## Словарь

- **Период** — как часто работа запускается.
- **Дедлайн** (deadline) — крайний срок результата. Часто равен периоду.
- **Время отклика** (response time) — от события до результата.
- **Джиттер** (jitter) — разброс: насколько моменты запуска отличаются от идеальных.
- **WCET** (worst-case execution time) — время выполнения в худшем случае.

По цене опоздания системы делят на жёсткие (hard: опоздание — авария), и мягкие (soft: опоздание ухудшает качество). Подушка безопасности — жёсткая. Экран термостата — мягкая.

:::analogy
В бэкенде вы смотрите на [[p99 :: 99-й процентиль: 99 запросов из 100 быстрее этого числа. p100 — самый медленный из всех.]] и допускаете, что один запрос из ста медленный. В жёсткой системе важен p100: за сутки контур на 1 кГц выполняется 86 миллионов раз, и «один из миллиона» — это 86 опозданий в день. Ещё отличие: повторить опоздавший расчёт бессмысленно, мотор уже повернулся.
:::

## Относительная и абсолютная задержка

`vTaskDelay(50)` означает «50 тиков **с этого момента**». Время самой работы прибавляется к периоду, и график уплывает. `xTaskDelayUntil()` ждёт до абсолютного момента: прошлая точка плюс период.

```c
static void control_task(void *arg)
{
    (void)arg;
    TickType_t wake = xTaskGetTickCount();
    for (;;) {
        if (xTaskDelayUntil(&wake, pdMS_TO_TICKS(5)) == pdFALSE) {
            overruns++;                 /* срок уже прошёл, не ждали */
        }
        control_step();
    }
}
```

Сравним обе: 20 повторов, работа 10 мс, задержка 50 мс. По расчёту с `vTaskDelay` выйдет 20 × 60 = 1200 мс, с `xTaskDelayUntil` — 20 × 50 = 1000. На [стенде](#/l/rtos-tasks/запуск-на-mac) первое число может быть немного меньше: пауза считается в тиках, и [[начатый тик засчитывается целиком :: Вызвали за 0,1 мс до тика — и первый миллисекундный «шаг» закончится через 0,1 мс.]].

<svg viewBox="0 0 600 216" role="img" aria-label="Работа 10 мс, задержка 50 мс. С vTaskDelay запуски в 0, 60, 120, 180 мс, с xTaskDelayUntil — в 0, 50, 100, 150, 200 мс" font-family="sans-serif" font-size="13" fill="currentColor">
<path d="M20 32V94M20 118V180M150 32V94M150 118V180M280 32V94M280 118V180M410 32V94M410 118V180M540 32V94M540 118V180" fill="none" stroke="var(--line)" stroke-width="1.5"/>
<text x="20" y="20">vTaskDelay(50): пауза после работы, период 60 мс</text>
<rect x="20" y="42" width="26" height="24" fill="currentColor"/>
<rect x="176" y="42" width="26" height="24" fill="currentColor"/>
<rect x="332" y="42" width="26" height="24" fill="currentColor"/>
<rect x="488" y="42" width="26" height="24" fill="currentColor"/>
<path d="M46 54H176" fill="none" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="5 4"/>
<text x="111.0" y="84" text-anchor="middle" fill="var(--muted)">50</text>
<path d="M202 54H332" fill="none" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="5 4"/>
<text x="267.0" y="84" text-anchor="middle" fill="var(--muted)">50</text>
<path d="M358 54H488" fill="none" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="5 4"/>
<text x="423.0" y="84" text-anchor="middle" fill="var(--muted)">50</text>
<text x="20" y="112">xTaskDelayUntil(…, 50): запуск по расписанию, период 50 мс</text>
<rect x="20" y="122" width="26" height="24" fill="var(--accent)"/>
<rect x="150" y="122" width="26" height="24" fill="var(--accent)"/>
<rect x="280" y="122" width="26" height="24" fill="var(--accent)"/>
<rect x="410" y="122" width="26" height="24" fill="var(--accent)"/>
<rect x="540" y="122" width="26" height="24" fill="var(--accent)"/>
<path d="M46 134H150" fill="none" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="5 4"/>
<text x="98.0" y="164" text-anchor="middle" fill="var(--muted)">40</text>
<path d="M176 134H280" fill="none" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="5 4"/>
<text x="228.0" y="164" text-anchor="middle" fill="var(--muted)">40</text>
<path d="M306 134H410" fill="none" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="5 4"/>
<text x="358.0" y="164" text-anchor="middle" fill="var(--muted)">40</text>
<path d="M436 134H540" fill="none" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="5 4"/>
<text x="488.0" y="164" text-anchor="middle" fill="var(--muted)">40</text>
<text x="24" y="196" text-anchor="middle">0</text>
<text x="150.0" y="196" text-anchor="middle">50</text>
<text x="280.0" y="196" text-anchor="middle">100</text>
<text x="410.0" y="196" text-anchor="middle">150</text>
<text x="540.0" y="196" text-anchor="middle">200 мс</text>
</svg>

Функция возвращает `pdFALSE`, если назначенный момент уже позади. Это готовый счётчик опозданий, не выбрасывайте его. В старых примерах вы увидите `vTaskDelayUntil()`: то же самое без результата.

:::note
В ядре 11.3.1 появилась `xTaskPeriodicDelay()`: она возвращает число прошедших периодов и не пытается догнать пропущенные серией запусков подряд. В CubeMX и ESP-IDF версия ядра может быть старше, проверьте `tskKERNEL_VERSION_NUMBER`.
:::

## Откуда джиттер

1. **Тик.** Время ядра [[дискретно :: Меняется шагами, а не плавно: между тиками ядро не знает, сколько прошло.]]. При 1000 Гц задача не проснётся точнее, чем раз в миллисекунду, а `vTaskDelay(1)` длится от почти нуля до одного тика.
2. **Более важные задачи и прерывания.** Они отодвигают начало.
3. **Критические секции и замки.** Чужая [секция](#/l/rtos-sync/критическая-секция) на 30 мкс — ваши 30 мкс джиттера.
4. **Сам код.** Ветвления, ожидание Flash, кэш.

Поэтому точный период выше сотен герц не делают на тиках. Его задаёт [аппаратный таймер](#/l/mcu-timers/прерывание-раз-в-секунду-регистры): запускает АЦП, DMA складывает данные, прерывание будит задачу. Момент измерения тогда определяет железо, и он не зависит от загрузки процессора.

## Измерить на плате

Самый наглядный способ — поднять ногу в начале работы и опустить в конце. Осциллограф или анализатор покажет период, длительность и разброс.

Без приборов помогает счётчик тактов DWT в Cortex-M4:

```c
CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
DWT->CYCCNT = 0;
DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;

uint32_t t0 = DWT->CYCCNT;
control_step();
uint32_t cycles = DWT->CYCCNT - t0;      /* беззнаковая разность, верна и при переполнении */
if (cycles > worst) worst = cycles;
```

При 180 МГц один такт — [[5,6 нс :: 1 / 180 000 000 с. А 2³² таких тактов — 23,9 с, отсюда переполнение.]], счётчик переполняется примерно через 24 секунды. Такой замер включает и время прерываний, вклинившихся внутрь. Храните **максимум**, среднее вас обманет.

## Успеют ли все

Для периодических задач есть проверенное правило раздачи приоритетов: **чем короче период, тем выше приоритет** (rate-monotonic scheduling). При дедлайнах, равных периодам, это лучший вариант среди [[фиксированных приоритетов :: Приоритет задан один раз и не меняется по ходу работы, как в FreeRTOS по умолчанию.]].

Первая проверка — загрузка: сумма «время работы / период» по всем задачам. Больше 100 % — не успеет никто из нижних. Есть и безопасная граница: для трёх задач около 78 %, для большого их числа около 69 %. Ниже границы всё точно успевает. Между границей и 100 % нужно считать.

:::more Откуда 78 и 69 %?
Для n задач граница равна `n × (2^(1/n) − 1)`. Это доказали Лю и Лейланд в 1973 году.

| Задач | Граница |
|---|---|
| 1 | 100 % |
| 2 | 83 % |
| 3 | 78 % |
| много | 69 % (ln 2) |

Чем больше задач, тем больше неудачных наложений, поэтому граница падает. Она с запасом: набор с загрузкой 90 % может успевать, просто это надо проверить точным расчётом. Если периоды кратны друг другу, например 1, 5 и 10 мс, допустимы и все 100 %.
:::

Точный расчёт — время отклика. Задача ждёт свою работу плюс все запуски более важных, которые случились за это время. Считают повторением, пока число не перестанет расти:

```c
#include <math.h>
#include <stdio.h>

typedef struct { const char *name; double c, t; } task_t;  /* мс, по убыванию приоритета */

int main(void)
{
    const task_t s[] = {
        { "motor",   0.2, 1.0 },
        { "sensor",  1.0, 5.0 },
        { "display", 12.0, 50.0 },
    };
    const int n = sizeof s / sizeof s[0];
    double u = 0;

    for (int i = 0; i < n; i++) {
        double r = s[i].c, prev = 0;
        while (r != prev && r <= s[i].t) {
            prev = r;
            r = s[i].c;
            for (int j = 0; j < i; j++) r += ceil(prev / s[j].t) * s[j].c;
        }
        u += s[i].c / s[i].t;
        printf("%-8s ответ %5.1f мс из %5.1f %s\n", s[i].name, r, s[i].t,
               r <= s[i].t ? "успевает" : "НЕ УСПЕВАЕТ");
    }
    printf("загрузка %.0f%%\n", u * 100);
    return 0;
}
```

Экрану нужно 12 мс работы, а закончит он через 20: остальное заберут мотор и датчик. Загрузка 64 %, все успевают.

<svg viewBox="0 0 600 178" role="img" aria-label="Первые 20 миллисекунд: motor запускается каждую миллисекунду на 0,2 мс, sensor каждые 5 мс на 1 мс, display занимает остальное время и заканчивает на 20-й миллисекунде" font-family="sans-serif" font-size="13" fill="currentColor">
<path d="M80.0 14V126M202.5 14V126M325.0 14V126M447.5 14V126M570.0 14V126" fill="none" stroke="var(--line)" stroke-width="1.5"/>
<text x="5" y="39">motor</text>
<text x="5" y="79">sensor</text>
<text x="5" y="119">display</text>
<rect x="80.0" y="20" width="4.9" height="22" fill="currentColor"/>
<rect x="104.5" y="20" width="4.9" height="22" fill="currentColor"/>
<rect x="129.0" y="20" width="4.9" height="22" fill="currentColor"/>
<rect x="153.5" y="20" width="4.9" height="22" fill="currentColor"/>
<rect x="178.0" y="20" width="4.9" height="22" fill="currentColor"/>
<rect x="202.5" y="20" width="4.9" height="22" fill="currentColor"/>
<rect x="227.0" y="20" width="4.9" height="22" fill="currentColor"/>
<rect x="251.5" y="20" width="4.9" height="22" fill="currentColor"/>
<rect x="276.0" y="20" width="4.9" height="22" fill="currentColor"/>
<rect x="300.5" y="20" width="4.9" height="22" fill="currentColor"/>
<rect x="325.0" y="20" width="4.9" height="22" fill="currentColor"/>
<rect x="349.5" y="20" width="4.9" height="22" fill="currentColor"/>
<rect x="374.0" y="20" width="4.9" height="22" fill="currentColor"/>
<rect x="398.5" y="20" width="4.9" height="22" fill="currentColor"/>
<rect x="423.0" y="20" width="4.9" height="22" fill="currentColor"/>
<rect x="447.5" y="20" width="4.9" height="22" fill="currentColor"/>
<rect x="472.0" y="20" width="4.9" height="22" fill="currentColor"/>
<rect x="496.5" y="20" width="4.9" height="22" fill="currentColor"/>
<rect x="521.0" y="20" width="4.9" height="22" fill="currentColor"/>
<rect x="545.5" y="20" width="4.9" height="22" fill="currentColor"/>
<rect x="84.9" y="60" width="19.6" height="22" fill="var(--muted)"/>
<rect x="109.4" y="60" width="4.9" height="22" fill="var(--muted)"/>
<rect x="207.4" y="60" width="19.6" height="22" fill="var(--muted)"/>
<rect x="231.9" y="60" width="4.9" height="22" fill="var(--muted)"/>
<rect x="329.9" y="60" width="19.6" height="22" fill="var(--muted)"/>
<rect x="354.4" y="60" width="4.9" height="22" fill="var(--muted)"/>
<rect x="452.4" y="60" width="19.6" height="22" fill="var(--muted)"/>
<rect x="476.9" y="60" width="4.9" height="22" fill="var(--muted)"/>
<rect x="114.3" y="100" width="14.7" height="22" fill="var(--accent)"/>
<rect x="133.9" y="100" width="19.6" height="22" fill="var(--accent)"/>
<rect x="158.4" y="100" width="19.6" height="22" fill="var(--accent)"/>
<rect x="182.9" y="100" width="19.6" height="22" fill="var(--accent)"/>
<rect x="236.8" y="100" width="14.7" height="22" fill="var(--accent)"/>
<rect x="256.4" y="100" width="19.6" height="22" fill="var(--accent)"/>
<rect x="280.9" y="100" width="19.6" height="22" fill="var(--accent)"/>
<rect x="305.4" y="100" width="19.6" height="22" fill="var(--accent)"/>
<rect x="359.3" y="100" width="14.7" height="22" fill="var(--accent)"/>
<rect x="378.9" y="100" width="19.6" height="22" fill="var(--accent)"/>
<rect x="403.4" y="100" width="19.6" height="22" fill="var(--accent)"/>
<rect x="427.9" y="100" width="19.6" height="22" fill="var(--accent)"/>
<rect x="481.8" y="100" width="14.7" height="22" fill="var(--accent)"/>
<rect x="501.4" y="100" width="19.6" height="22" fill="var(--accent)"/>
<rect x="525.9" y="100" width="19.6" height="22" fill="var(--accent)"/>
<rect x="550.4" y="100" width="19.6" height="22" fill="var(--accent)"/>
<text x="80.0" y="166" text-anchor="middle">0</text>
<text x="202.5" y="166" text-anchor="middle">5</text>
<text x="325.0" y="166" text-anchor="middle">10</text>
<text x="447.5" y="166" text-anchor="middle">15</text>
<text x="570.0" y="166" text-anchor="middle">20 мс</text>
<text x="325.0" y="142" text-anchor="middle" fill="var(--accent)">12 мс работы display растянулись на 20</text>
</svg>

Модель упрощена. Она не учитывает ожидание мьютексов, прерывания и переключения. Самую длинную чужую работу под общим замком прибавьте к отклику вручную, прерывания добавьте как задачи с высшим приоритетом.

## Типичные ошибки

- **`vTaskDelay()` там, где нужен период.** Для «подождать хотя бы 10 мс» она годится, для «каждые 10 мс» нет.
- **Приоритет по важности для бизнеса.** «Экран главный, его видит клиент» — и мотор дёргается.
- **Поднять частоту тика до 10 кГц.** Джиттер меньше, но прерывание тика начинает есть процессор. Возьмите аппаратный таймер.
- **Мерить на отладочной сборке.** `-O0` может быть в разы медленнее, и `-O2` меняет соотношения.
- **Считать `dt` константой, не проверяя.** Или гарантируйте период, или измеряйте его и подставляйте в формулу.

:::task Рассчитать и сломать набор задач
Железо не нужно. Сборка: `clang -std=c11 -Wall -Wextra rta.c -o rta`.

1. Запустите программу и проверьте строку `sensor` на бумаге.
2. Увеличивайте работу `display`, пока она не перестанет успевать. Запишите границу.
3. Верните 12 мс и поменяйте местами `motor` и `display` в таблице. Что стало с мотором?
4. Добавьте прерывание: 0,02 мс каждые 0,1 мс, высший приоритет.

Готово, когда вы объяснили результат третьего шага, не ссылаясь на программу.
:::

:::answer Пояснения
`sensor`: 1,0 мс своей работы плюс запуски мотора. За 1,2 мс мотор успеет стартовать дважды, итог 1,4 мс. Граница для `display` — 30 мс: каждые 5 мс мотор и датчик забирают 2 мс, остаётся 3 из 5, то есть 30 из 50. На третьем шаге мотор ждёт экран до 12 мс при сроке 1 мс: загрузка та же, а система не работает. Порядок приоритетов важнее свободных процентов.
:::

## Проверка себя

```quiz
[
{"q":"Работа занимает 3 мс, затем vTaskDelay(10 мс). Каков период?","options":["Ровно 10 мс","Около 13 мс","7 мс"],"answer":1,"why":"Задержка отсчитывается от вызова, то есть после работы."},
{"q":"Загрузка процессора 55 %, но задача с периодом 2 мс опаздывает. Вероятная причина?","options":["Мало оперативной памяти","Процессор слишком медленный для такой частоты","Её приоритет ниже, чем у долгой задачи"],"answer":2,"why":"Свободное время есть, но задача ждёт чужую длинную работу. Короткому периоду нужен высокий приоритет."},
{"q":"Нужны выборки АЦП с частотой 20 кГц и минимальным джиттером. Что выбрать?","options":["Аппаратный таймер, DMA и пробуждение задачи на блок","Задачу с высшим приоритетом, которая просыпается на тике 20 кГц","xTaskDelayUntil с периодом в один тик"],"answer":0,"why":"Момент выборки задаёт железо, процессор обрабатывает пачку. Тик такой частоты сам займёт заметную часть времени."},
{"q":"xTaskDelayUntil вернула pdFALSE. Что произошло?","options":["Передан неверный период","Назначенный момент уже прошёл","Задачу вытеснили"],"answer":1,"why":"Работа не уложилась в период, функция вернулась без ожидания. Это событие стоит считать."}
]
```

## Источники

- [Mastering the FreeRTOS Real Time Kernel, глава 4: задержки](https://github.com/FreeRTOS/FreeRTOS-Kernel-Book/blob/main/ch04.md)
- [Описание функций задержки в task.h](https://github.com/FreeRTOS/FreeRTOS-Kernel/blob/main/include/task.h)
- [Rate-monotonic scheduling](https://en.wikipedia.org/wiki/Rate-monotonic_scheduling)
- [CMSIS: регистры DWT для Cortex-M4](https://raw.githubusercontent.com/ARM-software/CMSIS_5/develop/CMSIS/Core/Include/core_cm4.h)
