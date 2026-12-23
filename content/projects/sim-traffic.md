---
id: sim-traffic
title: Светофор с кнопкой пешехода в симуляторе
level: 1
hours: 8
hardware: [не нужно, браузер и Wokwi]
skills: [c, baremetal, tests, git]
lessons: [start-first-blink, elec-led, elec-divider, c-types, c-preprocessor, c-fsm]
summary: Конечный автомат светофора с кнопкой, который сначала проходит тесты на компьютере, а потом работает на виртуальной плате.
---
## Что получится

Перекрёсток на пяти светодиодах: три для машин, два для пешеходов. По умолчанию машинам горит зелёный. Пешеход нажимает кнопку, и светофор проходит полный цикл: жёлтый, красный машинам и зелёный людям, мигающий зелёный, снова зелёный машинам.

Проект маленький, но приучает к главной привычке профессии: логика отдельно, железо отдельно. Файл `traffic.c` не знает ни про выводы, ни про плату. Поэтому его можно проверить на Mac за секунду, а потом без изменений перенести на любой микроконтроллер. В бэкенде вы так же отделяете доменный слой от контроллера и базы.

## Железо и схема

Железо не нужно. Откройте [Wokwi](https://wokwi.com/), создайте проект для платы STM32 Nucleo C031C6 и соберите схему. Выводы названы так, как подписаны на плате.

| Вывод платы | Куда | Зачем |
|---|---|---|
| D2 | резистор 330 Ом → красный (машины) | катод светодиода на GND |
| D3 | резистор 330 Ом → жёлтый (машины) | катод на GND |
| D4 | резистор 330 Ом → зелёный (машины) | катод на GND |
| D5 | резистор 330 Ом → красный (пешеход) | катод на GND |
| D6 | резистор 330 Ом → зелёный (пешеход) | катод на GND |
| D7 | кнопка → GND | подтяжка внутренняя, нажатие читается как 0 |

<svg viewBox="0 0 640 258" role="img" aria-label="Подключение светофора к плате">
<rect x="10" y="10" width="190" height="238" rx="8" fill="none" stroke="currentColor"/>
<text x="105" y="32" font-size="14" font-weight="600" text-anchor="middle" fill="currentColor">Nucleo C031C6</text>
<rect x="440" y="10" width="190" height="238" rx="8" fill="none" stroke="currentColor"/>
<text x="535" y="32" font-size="14" font-weight="600" text-anchor="middle" fill="currentColor">Детали</text>
<path d="M200 58H440" stroke="var(--accent)" stroke-width="2" fill="none"/>
<text x="190" y="62" font-size="13" text-anchor="end" fill="currentColor">D2</text>
<text x="450" y="62" font-size="13" fill="currentColor">красный, машины</text>
<text x="320" y="53" font-size="12" text-anchor="middle" fill="var(--muted)">330 Ом</text>
<path d="M200 86H440" stroke="var(--accent)" stroke-width="2" fill="none"/>
<text x="190" y="90" font-size="13" text-anchor="end" fill="currentColor">D3</text>
<text x="450" y="90" font-size="13" fill="currentColor">жёлтый, машины</text>
<text x="320" y="81" font-size="12" text-anchor="middle" fill="var(--muted)">330 Ом</text>
<path d="M200 114H440" stroke="var(--accent)" stroke-width="2" fill="none"/>
<text x="190" y="118" font-size="13" text-anchor="end" fill="currentColor">D4</text>
<text x="450" y="118" font-size="13" fill="currentColor">зелёный, машины</text>
<text x="320" y="109" font-size="12" text-anchor="middle" fill="var(--muted)">330 Ом</text>
<path d="M200 142H440" stroke="var(--accent)" stroke-width="2" fill="none"/>
<text x="190" y="146" font-size="13" text-anchor="end" fill="currentColor">D5</text>
<text x="450" y="146" font-size="13" fill="currentColor">красный, пешеход</text>
<text x="320" y="137" font-size="12" text-anchor="middle" fill="var(--muted)">330 Ом</text>
<path d="M200 170H440" stroke="var(--accent)" stroke-width="2" fill="none"/>
<text x="190" y="174" font-size="13" text-anchor="end" fill="currentColor">D6</text>
<text x="450" y="174" font-size="13" fill="currentColor">зелёный, пешеход</text>
<text x="320" y="165" font-size="12" text-anchor="middle" fill="var(--muted)">330 Ом</text>
<path d="M200 198H440" stroke="var(--accent)" stroke-width="2" fill="none"/>
<text x="190" y="202" font-size="13" text-anchor="end" fill="currentColor">D7</text>
<text x="450" y="202" font-size="13" fill="currentColor">кнопка → GND</text>
<path d="M200 226H440" stroke="var(--muted)" stroke-width="2" fill="none"/>
<text x="190" y="230" font-size="13" text-anchor="end" fill="currentColor">GND</text>
<text x="450" y="230" font-size="13" fill="currentColor">катоды всех LED</text>
</svg>

Базовой платы курса, Nucleo-F446RE, в Wokwi нет. Для этого проекта разница не важна: переносимая часть одна и та же.

## Состояния

| Состояние | Машины | Пешеход | Сколько длится | Куда дальше |
|---|---|---|---|---|
| `CAR_GREEN` | зелёный | красный | не меньше 5 с, потом до запроса | `CAR_YELLOW` |
| `CAR_YELLOW` | жёлтый | красный | 2 с | `WALK` |
| `WALK` | красный | зелёный | 5 с | `WALK_BLINK` |
| `WALK_BLINK` | красный | мигает 2 раза в секунду | 3 с | `CAR_PREPARE` |
| `CAR_PREPARE` | красный и жёлтый | красный | 1 с | `CAR_GREEN` |

Запрос пешехода надо запомнить. Если кнопку нажали на второй секунде зелёного, автомат не должен про неё забыть.

## Этап 1. Логика и тесты на компьютере

Создайте репозиторий и два файла. Время приходит в функцию параметром, внутри нет ни `delay`, ни обращений к железу.

```c
// traffic.h
#ifndef TRAFFIC_H
#define TRAFFIC_H
#include <stdbool.h>
#include <stdint.h>

typedef enum { CAR_GREEN, CAR_YELLOW, WALK, WALK_BLINK, CAR_PREPARE } traffic_state_t;

enum { L_CAR_R = 1u << 0, L_CAR_Y = 1u << 1, L_CAR_G = 1u << 2,
       L_PED_R = 1u << 3, L_PED_G = 1u << 4 };

typedef struct {
    traffic_state_t state;
    uint32_t since_ms;   /* когда вошли в состояние */
    bool request;        /* пешеход нажал кнопку */
} traffic_t;

void    traffic_init(traffic_t *t, uint32_t now_ms);
uint8_t traffic_step(traffic_t *t, uint32_t now_ms, bool button);
#endif
```

```c
// traffic.c
#include "traffic.h"

static void go(traffic_t *t, traffic_state_t next, uint32_t now_ms)
{
    t->state = next;
    t->since_ms = now_ms;
}

void traffic_init(traffic_t *t, uint32_t now_ms)
{
    t->request = false;
    go(t, CAR_GREEN, now_ms);
}

uint8_t traffic_step(traffic_t *t, uint32_t now_ms, bool button)
{
    uint32_t spent = now_ms - t->since_ms; /* верно и при переполнении счётчика */

    if (button && t->state != WALK) {
        t->request = true;
    }

    switch (t->state) {
    case CAR_GREEN:
        if (t->request && spent >= 5000u) go(t, CAR_YELLOW, now_ms);
        break;
    case CAR_YELLOW:
        if (spent >= 2000u) { t->request = false; go(t, WALK, now_ms); }
        break;
    case WALK:
        if (spent >= 5000u) go(t, WALK_BLINK, now_ms);
        break;
    case WALK_BLINK:
        if (spent >= 3000u) go(t, CAR_PREPARE, now_ms);
        break;
    case CAR_PREPARE:
        if (spent >= 1000u) go(t, CAR_GREEN, now_ms);
        break;
    }

    switch (t->state) {
    case CAR_GREEN:   return L_CAR_G | L_PED_R;
    case CAR_YELLOW:  return L_CAR_Y | L_PED_R;
    case WALK:        return L_CAR_R | L_PED_G;
    case WALK_BLINK:
        return ((now_ms - t->since_ms) / 250u) % 2u ? L_CAR_R : (L_CAR_R | L_PED_G);
    case CAR_PREPARE: return L_CAR_R | L_CAR_Y | L_PED_R;
    }
    return L_CAR_R | L_PED_R; /* недостижимо; безопасное состояние */
}
```

Напишите `test_traffic.c` на обычных `assert`. Обязательные проверки: без кнопки зелёный машинам горит вечно; короткое нажатие не теряется; ни в одном состоянии не горят одновременно зелёный машинам и зелёный пешеходам; автомат переживает переполнение `uint32_t`.

- [ ] **Этап 1. Тесты.** Прогоните автомат в цикле с шагом 10 мс от `now = 0xFFFFF000` и проверьте порядок состояний. **Готово, когда** `clang -std=c11 -Wall -Wextra traffic.c test_traffic.c && ./a.out` завершается без предупреждений и сработавших `assert`, а намеренно внесённая ошибка (например, 2000 → 200) роняет тест.

## Этап 2. Виртуальная плата

В Wokwi добавьте файлы `traffic.h` и `traffic.c` рядом со скетчем. Скетч компилируется как C++, поэтому заголовок C подключайте через `extern "C"`.

```cpp
extern "C" {
#include "traffic.h"
}

static const uint8_t PINS[5] = {2, 3, 4, 5, 6}; // порядок битов L_*
static traffic_t light;

void setup() {
  for (uint8_t p : PINS) pinMode(p, OUTPUT);
  pinMode(7, INPUT_PULLUP);
  traffic_init(&light, millis());
}

void loop() {
  uint8_t mask = traffic_step(&light, millis(), digitalRead(7) == LOW);
  for (uint8_t i = 0; i < 5; i++) digitalWrite(PINS[i], (mask >> i) & 1);
}
```

- [ ] **Этап 2. Запуск.** Соберите схему, запустите симуляцию и нажмите кнопку в разных состояниях. **Готово, когда** полный цикл идёт 11 секунд от начала жёлтого до зелёного машинам, а `traffic.c` не изменился ни на строку по сравнению с этапом 1.

## Этап 3. Измерить, а не посмотреть

Добавьте на схему Logic Analyzer и подключите его к пяти выводам и кнопке. После остановки симуляции Wokwi сохранит файл VCD, его открывает PulseView. На записи виден дребезг кнопки: симулятор его воспроизводит.

- [ ] **Этап 3. Диаграмма.** Снимите полный цикл и измерьте длительность каждого состояния курсорами. **Готово, когда** измеренные времена совпадают с таблицей с точностью до 20 мс, а скриншот лежит в репозитории.

## Типичные проблемы

- **Кнопка всегда нажата.** Перепутаны соседние ножки: у тактовой кнопки они соединены попарно. Подключайтесь по диагонали.
- **Светодиод не горит.** Проверьте полярность: анод к резистору, катод к GND.
- **Ошибка `undefined reference to traffic_step`.** Забыт `extern "C"`, и компоновщик ищет имя в стиле C++.
- **Мигание рваное.** Где-то остался `delay()`. Пока он ждёт, автомат стоит.

:::answer Почему здесь не нужен антидребезг?
Кнопка только ставит флаг `request`. Повторная установка уже стоящего флага ничего не меняет, поэтому десяток ложных фронтов безвреден. Антидребезг нужен, когда важен счёт нажатий или переключение. Подробнее — в уроке [про конечные автоматы](#/l/c-fsm).
:::

## Как усложнить

- Ночной режим: жёлтый мигает, если кнопку держали 3 секунды. Тут антидребезг уже нужен.
- Две дороги с общей фазой «всем красный» между ними.
- Таблица переходов вместо `switch`: массив структур «состояние, время, выходы, следующее».
- Автозапуск симуляции в GitHub Actions через [Wokwi CI](https://docs.wokwi.com/wokwi-ci/getting-started). Бесплатный лимит — 50 минут симуляции за скользящие 30 дней (на декабрь 2026).

## Что показать в README

- Гифку или скриншот работающей схемы и ссылку на проект в Wokwi.
- Диаграмму состояний и таблицу времён.
- Команду запуска тестов и её вывод.
- Скриншот логического анализатора с подписанными интервалами.
- Абзац «почему логика отделена от железа» своими словами.
