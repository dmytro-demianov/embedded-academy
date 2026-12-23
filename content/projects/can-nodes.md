---
id: can-nodes
title: Два узла на шине CAN
level: 3
hours: 24
hardware: [Nucleo-F446RE, ESP32-S3 DevKitC-1, два трансивера SN65HVD230, два резистора 120 Ом, потенциометр 10 кОм, логический анализатор]
skills: [c, stm32, esp32, can, irq, scope, python]
lessons: [elec-levels, mcu-clock, mcu-irq, bus-can, bus-debug, rtos-tasks, rtos-queues, iot-esp-idf]
summary: STM32 и ESP32 обмениваются кадрами CAN, замечают пропажу соседа и сами возвращаются после аварии на шине.
---
## Что получится

STM32 — узел датчика: шлёт температуру и обороты с ручки-потенциометра. ESP32 — узел индикации: показывает значения светодиодом и текстом, отправляет обратно команду. Оба следят друг за другом. Если провод выдернуть, каждый узел сообщает о потере связи, а после возврата восстанавливается сам.

CAN есть в машинах, лифтах, станках и роботах. У него на аппаратном уровне сделано то, что в UART пишут руками: адресация, приоритеты, CRC, подтверждение и повтор.

## Железо и схема

| Сигнал | STM32 | ESP32-S3 | Трансивер |
|---|---|---|---|
| TX | PA12 (CN10-12) | GPIO4 | D (CTX) |
| RX | PA11 (CN10-14) | GPIO5 | R (CRX) |
| ручка | PA0 (A0), ADC1_IN0 | — | — |
| питание | 3V3 | 3V3 | VCC |
| земля | GND | GND | GND |

CANH соединяется с CANH, CANL с CANL. Земли узлов общие.

<svg viewBox="0 0 680 84" role="img" aria-label="Два узла на одной шине">
<rect x="2" y="8" width="114" height="66" rx="8" fill="none" stroke="var(--accent)"/>
<text x="59" y="37" font-size="13" text-anchor="middle" fill="currentColor">STM32</text>
<text x="59" y="55" font-size="13" text-anchor="middle" fill="currentColor">bxCAN</text>
<path d="M119 41H139M133 36L139 41L133 46" stroke="var(--muted)" stroke-width="2" fill="none"/>
<rect x="142" y="8" width="114" height="66" rx="8" fill="none" stroke="currentColor"/>
<text x="200" y="37" font-size="13" text-anchor="middle" fill="currentColor">Трансивер</text>
<text x="200" y="55" font-size="13" text-anchor="middle" fill="currentColor">120 Ом</text>
<path d="M260 41H280M274 36L280 41L274 46" stroke="var(--muted)" stroke-width="2" fill="none"/>
<rect x="283" y="8" width="114" height="66" rx="8" fill="none" stroke="currentColor"/>
<text x="340" y="37" font-size="13" text-anchor="middle" fill="currentColor">CANH</text>
<text x="340" y="55" font-size="13" text-anchor="middle" fill="currentColor">CANL</text>
<path d="M400 41H420M414 36L420 41L414 46" stroke="var(--muted)" stroke-width="2" fill="none"/>
<rect x="423" y="8" width="114" height="66" rx="8" fill="none" stroke="currentColor"/>
<text x="480" y="37" font-size="13" text-anchor="middle" fill="currentColor">Трансивер</text>
<text x="480" y="55" font-size="13" text-anchor="middle" fill="currentColor">120 Ом</text>
<path d="M541 41H561M555 36L561 41L555 46" stroke="var(--muted)" stroke-width="2" fill="none"/>
<rect x="564" y="8" width="114" height="66" rx="8" fill="none" stroke="var(--accent)"/>
<text x="621" y="37" font-size="13" text-anchor="middle" fill="currentColor">ESP32-S3</text>
<text x="621" y="55" font-size="13" text-anchor="middle" fill="currentColor">TWAI</text>
</svg>

```wiring
{
  "title": "Узел 1: Nucleo, трансивер CAN и ручка-потенциометр",
  "board": "nucleo",
  "rows": 11,
  "use": {"PA12": "CAN1_TX", "PA11": "CAN1_RX", "A0": "ADC1_IN0"},
  "parts": [
    {"id": "pot", "type": "pot", "at": "h7"},
    {"id": "can", "type": "can"},
    {"id": "bus", "type": "canbus"}
  ],
  "wires": [
    ["3V3", "L+1"], ["GND", "L-2"], ["L+3", "can.VCC"], ["L-4", "can.GND"],
    ["PA12", "can.CTX"], ["PA11", "can.CRX"], ["L+7", "f7"], ["A0", "f8"],
    ["L-9", "f9"], ["can.CANH", "bus.CANH"], ["can.CANL", "bus.CANL"], ["L-11", "bus.GND"]
  ]
}
```

```wiring
{
  "title": "Узел 2: ESP32-S3 и трансивер CAN",
  "board": "esp32",
  "rows": 6,
  "use": {"GPIO4": "TWAI_TX", "GPIO5": "TWAI_RX"},
  "parts": [
    {"id": "can", "type": "can"},
    {"id": "bus", "type": "canbus"}
  ],
  "wires": [
    ["3V3", "L+1"], ["GND", "L-2"], ["L+3", "can.VCC"], ["L-4", "can.GND"],
    ["GPIO4", "can.CTX"], ["GPIO5", "can.CRX"], ["can.CANH", "bus.CANH"], ["can.CANL", "bus.CANL"],
    ["L-6", "bus.GND"]
  ]
}
```

Резистор 120 Ом нужен на каждом конце шины и только там. Проверка без питания: между CANH и CANL должно быть около 60 Ом. На многих модулях резистор уже распаян.

:::warning
Не подключайте учебный узел к машине. Ошибка в прошивке мешает шине, к которой подключены тормоза и руль. Учитесь на двух своих платах.
:::

## Скорость

Возьмите 500 кбит/с. Если APB1 работает на 45 МГц, делитель 5 даёт квант 111 нс, а бит состоит из 18 квантов: 1 + 15 + 2. Точка выборки — после 16 квантов из 18, это 88,9 %. На ESP32 достаточно указать скорость.

## Сообщения

| ID | Кто шлёт | Период | Содержимое |
|---|---|---|---|
| 0x100 | STM32 | 100 мс | обороты `uint16`, счётчик `uint8`, флаги `uint8` |
| 0x200 | STM32 | 1000 мс | температура `int16`, сотые доли °C |
| 0x080 | ESP32 | по событию | команда «стоп» |
| 0x701, 0x702 | оба | 500 мс | «я жив»: состояние и время работы |

Меньший ID выигрывает [арбитраж](#/l/bus-can), поэтому «стоп» получил самый маленький номер.

:::analogy
CAN похож на брокер сообщений с темами: узлы публикуют кадры по ID, остальные выбирают нужное фильтром. Отправитель не знает, кто его слушает. Ломается аналогия на подтверждении: бит ACK значит «хоть кто-то принял кадр без ошибок», а не «нужный узел его обработал». Очереди и хранения тоже нет.
:::

## Этап 1. Петля внутри STM32

В CubeMX включите CAN1 в режиме Loopback. Настройте фильтр: пока он не задан, bxCAN не положит в FIFO ни одного кадра.

```c
static void can_filter_all(CAN_HandleTypeDef *h)
{
    CAN_FilterTypeDef f = {0};
    f.FilterBank = 0;
    f.FilterMode = CAN_FILTERMODE_IDMASK;
    f.FilterScale = CAN_FILTERSCALE_32BIT;
    f.FilterFIFOAssignment = CAN_RX_FIFO0;
    f.FilterActivation = CAN_FILTER_ENABLE;
    f.SlaveStartFilterBank = 14;
    if (HAL_CAN_ConfigFilter(h, &f) != HAL_OK) Error_Handler();
}
```

После фильтра вызовите `HAL_CAN_Start` и `HAL_CAN_ActivateNotification` с флагом `CAN_IT_RX_FIFO0_MSG_PENDING`.

- [ ] **Этап 1. Свой кадр.** **Готово, когда** плата в режиме петли получает собственный кадр 0x100 с верными данными. Трансивер не нужен.

## Этап 2. Второй узел

На ESP32-S3 контроллер CAN называется TWAI. Он понимает только классический CAN, без FD.

```c
#include "esp_err.h"
#include "esp_twai.h"
#include "esp_twai_onchip.h"

static twai_node_handle_t node;

void can_start(void)
{
    twai_onchip_node_config_t cfg = {
        .io_cfg.tx = 4,
        .io_cfg.rx = 5,
        .io_cfg.quanta_clk_out = -1,      /* 0 — это GPIO0, а не «выключено» */
        .io_cfg.bus_off_indicator = -1,
        .bit_timing.bitrate = 500000,
        .fail_retry_cnt = -1,             /* повторять, пока не дойдёт; 0 — без повторов */
        .tx_queue_depth = 5,
    };
    ESP_ERROR_CHECK(twai_new_node_onchip(&cfg, &node));
    ESP_ERROR_CHECK(twai_node_enable(node));
}
```

Приём добавьте через колбэк по [документации TWAI](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/peripherals/twai.html): из прерывания — в очередь FreeRTOS, разбор — в задаче.

- [ ] **Этап 2. Обмен.** **Готово, когда** оба узла час обмениваются кадрами, счётчик `uint8` в 0x100 не имеет пропусков, а на анализаторе вы нашли ID, DLC и бит ACK. Нужны обе платы и трансиверы.

## Этап 3. Аварии

Выдерните провод, замкните CANH на CANL, выключите соседа. Смотрите на счётчики ошибок TEC и REC. При TEC больше 255 узел уходит в bus-off и молчит. В STM32 автоматический возврат включает настройка Auto Bus-Off Management. На ESP32 возврат запускаете вы: `twai_node_recover()` из задачи, когда колбэк `on_state_change` сообщил о bus-off.

- [ ] **Этап 3. Живучесть.** Добавьте таймаут: нет кадра 0x701 или 0x702 дольше 1,5 с — сосед потерян, обороты считать недостоверными. **Готово, когда** после каждой из трёх аварий связь возвращается без перезапуска, а потеря соседа видна не позже чем через 2 секунды.

## Типичные проблемы

- **Передатчик бесконечно повторяет кадр.** Его никто не подтверждает: второй узел выключен, на другой скорости или в режиме Silent.
- **Обмена нет, хотя скорость одинаковая.** STM32 тактируется от HSI с большой погрешностью. На Nucleo возьмите HSE от ST-LINK.
- **Ничего не принимается.** Не настроен фильтр.
- **Короткий провод работает, длинный нет.** Нет терминаторов или длинные отводы от шины.

:::answer Почему одиночный узел не может передать даже один кадр?
Отправитель ждёт в поле ACK доминантный бит от любого другого узла. Если узел один, бита нет, это ошибка подтверждения, и контроллер повторяет передачу. Поэтому первый тест делают в Loopback.
:::

## Как усложнить

- Описание сообщений в DBC и разбор на Mac через [cantools](https://github.com/cantools/cantools).
- Адаптер USB–CAN и запись трафика через [python-can](https://python-can.readthedocs.io/en/stable/).
- Обновление прошивки по CAN поверх [своего загрузчика](#/p/stm32-bootloader).
- Передача блоков больше 8 байт по ISO-TP.

## Что показать в README

- Таблицу сообщений с периодами и единицами.
- Расчёт времени бита и загрузки шины.
- Запись аварии и восстановления.
- Фото стенда с подписанными терминаторами.

:::note Что проверено
Код проекта сверен с документацией, но на реальной плате не запускался. Если что-то не собирается или ведёт себя иначе — сверяйтесь с документацией вашей версии HAL или ESP-IDF.
:::
