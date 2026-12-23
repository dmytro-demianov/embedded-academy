---
id: esp-mqtt-ota
title: Датчик на ESP32 с MQTT и обновлением по воздуху
level: 3
hours: 30
hardware: [ESP32-S3 DevKitC-1, BME280, Wi-Fi 2.4 ГГц, Mac с Mosquitto]
skills: [c, esp32, wifi, mqtt, tcpip, freertos, ota, crypto, sensors]
lessons: [rtos-tasks, rtos-queues, iot-esp-idf, iot-wifi, iot-mqtt, iot-ota, iot-security]
summary: Домашний датчик, который переживает потерю сети, хранит измерения до связи и обновляется с откатом.
---
## Что получится

Датчик публикует показания в MQTT, команды принимает оттуда же. Пропал Wi-Fi — копит измерения и отправляет их после возврата. Новая прошивка ставится по HTTPS. Если она не заработала, плата сама возвращается к старой.

Серверная часть вам знакома, поэтому весь интерес на стороне устройства: сеть пропадает в любой момент, а подойти и нажать кнопку некому.

## Железо и схема

| ESP32-S3 | BME280 | Назначение |
|---|---|---|
| 3V3 | VCC, CSB | питание, режим I²C |
| GND | GND, SDO | земля, адрес 0x76 |
| GPIO8 | SDA | данные |
| GPIO9 | SCL | такты |

```wiring
{
  "title": "BME280 к ESP32-S3 по I²C, адрес 0x76",
  "board": "esp32",
  "rows": 9,
  "use": {"GPIO9": "I2C_SCL", "GPIO8": "I2C_SDA"},
  "parts": [
    {"id": "bme", "type": "bme280", "at": "h3"}
  ],
  "wires": [
    ["3V3", "L+1"], ["GND", "L-2"], ["L+3", "f3"], ["L-4", "f4"],
    ["GPIO9", "f5"], ["GPIO8", "f6"], ["L+7", "f7"], ["L-8", "f8"]
  ]
}
```

Цветной светодиод платы — адресный. Он на GPIO48 у первой версии DevKitC-1 и на GPIO38 у версии 1.1. GPIO35–37 не занимайте: на модулях с Octal-памятью они нужны самой памяти.

## Архитектура

<svg viewBox="0 0 680 84" role="img" aria-label="Задачи прошивки">
<rect x="2" y="8" width="114" height="66" rx="8" fill="none" stroke="var(--accent)"/>
<text x="59" y="37" font-size="13" text-anchor="middle" fill="currentColor">Задача</text>
<text x="59" y="55" font-size="13" text-anchor="middle" fill="currentColor">датчика</text>
<path d="M119 41H139M133 36L139 41L133 46" stroke="var(--muted)" stroke-width="2" fill="none"/>
<rect x="142" y="8" width="114" height="66" rx="8" fill="none" stroke="currentColor"/>
<text x="200" y="37" font-size="13" text-anchor="middle" fill="currentColor">Очередь</text>
<text x="200" y="55" font-size="13" text-anchor="middle" fill="currentColor">и буфер</text>
<path d="M260 41H280M274 36L280 41L274 46" stroke="var(--muted)" stroke-width="2" fill="none"/>
<rect x="283" y="8" width="114" height="66" rx="8" fill="none" stroke="currentColor"/>
<text x="340" y="37" font-size="13" text-anchor="middle" fill="currentColor">Задача</text>
<text x="340" y="55" font-size="13" text-anchor="middle" fill="currentColor">связи</text>
<path d="M400 41H420M414 36L420 41L414 46" stroke="var(--muted)" stroke-width="2" fill="none"/>
<rect x="423" y="8" width="114" height="66" rx="8" fill="none" stroke="currentColor"/>
<text x="480" y="37" font-size="13" text-anchor="middle" fill="currentColor">MQTT</text>
<text x="480" y="55" font-size="13" text-anchor="middle" fill="currentColor">брокер</text>
<path d="M541 41H561M555 36L561 41L555 46" stroke="var(--muted)" stroke-width="2" fill="none"/>
<rect x="564" y="8" width="114" height="66" rx="8" fill="none" stroke="var(--accent)"/>
<text x="621" y="46" font-size="13" text-anchor="middle" fill="currentColor">Ваш сервис</text>
</svg>

| Топик | Направление | Свойства |
|---|---|---|
| `home/<id>/state` | от устройства | JSON с показаниями, QoS 1 |
| `home/<id>/online` | от устройства | `1` или `0`, retain, последняя воля |
| `home/<id>/cmd` | к устройству | `interval`, `ota`, `reboot` |

Последняя воля (Last Will) — сообщение, которое брокер отправит сам, если устройство пропало. Клиент оставляет его при подключении.

## Этап 1. Драйвер без правок

Перенесите `bme280.c` из [метеостанции](#/p/weather-bme280). Новыми будут только функции шины.

```c
#include "driver/i2c_master.h"

static int esp_read(void *ctx, uint8_t reg, uint8_t *buf, uint16_t len)
{
    i2c_master_dev_handle_t dev = ctx;
    return i2c_master_transmit_receive(dev, &reg, 1, buf, len, 100) == ESP_OK ? 0 : -1;
}

static int esp_write(void *ctx, uint8_t reg, uint8_t value)
{
    uint8_t d[2] = { reg, value };
    return i2c_master_transmit((i2c_master_dev_handle_t)ctx, d, sizeof d, 100) == ESP_OK ? 0 : -1;
}
```

- [ ] **Этап 1. Показания в консоли.** **Готово, когда** показания печатаются в `idf.py monitor`, а `git diff` для `bme280.c` пустой. Нужны плата и датчик.

## Этап 2. Связь

С ESP-IDF 6.0 клиент MQTT живёт отдельно, его добавляют командой `idf.py add-dependency espressif/mqtt`. Для JSON так же добавьте `espressif/cjson` или соберите строку через `snprintf` с проверкой длины.

Брокер запустите на Mac. Mosquitto версии 2 по умолчанию слушает только localhost: в конфигурации задайте `listener` и пользователя с паролем.

Переподключайтесь с растущей паузой: 1, 2, 4 секунды и так до минуты, со случайной добавкой. Иначе после отключения света все устройства придут к брокеру одновременно.

Измерения на время обрыва держите в своём буфере: клиент MQTT по умолчанию выбрасывает из очереди всё старше 30 секунд.

- [ ] **Этап 2. Обрывы.** Выключите точку доступа на 10 минут, затем остановите брокер. **Готово, когда** после возврата сети накопленные измерения приходят с исходным временем, `online` меняется сам, а свободная память после 20 обрывов не уменьшается. Нужна плата.

## Этап 3. Обновление с откатом

Выберите таблицу разделов с двумя OTA-слотами. Включите `CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE`: новая прошивка получает одну попытку и должна сама подтвердить, что работает.

```c
#include "esp_ota_ops.h"

/* Вызвать, когда решено: прошивка работает или нет. */
void ota_confirm(bool healthy)
{
    esp_ota_img_states_t st;
    const esp_partition_t *run = esp_ota_get_running_partition();
    if (esp_ota_get_state_partition(run, &st) != ESP_OK) return;
    if (st != ESP_OTA_IMG_PENDING_VERIFY) return;
    if (healthy) ESP_ERROR_CHECK(esp_ota_mark_app_valid_cancel_rollback());
    else         esp_ota_mark_app_invalid_rollback_and_reboot();
}
```

Признак здоровья — подключение к брокеру и чтение датчика в течение двух минут. «Дошли до `app_main`» признаком не считается: прошивка без Wi-Fi уже не сможет обновиться.

- [ ] **Этап 3. Плохая прошивка.** Соберите три версии: рабочую, с падением на старте и с неверным паролем Wi-Fi. Поставьте каждую по команде из MQTT. **Готово, когда** рабочая версия подтверждается, обе плохие откатываются без кабеля, а выключение питания посреди загрузки не ломает плату.

## Этап 4. Безопасность

- [ ] **Этап 4. Закрыть двери.** Включите TLS для MQTT и OTA с проверкой сертификата. Уберите пароли из кода в NVS. Дайте устройству собственный логин и права только на свои топики. **Готово, когда** подмена сервера с чужим сертификатом отвергается, а в репозитории и его истории нет секретов.

:::warning
Secure Boot и Flash Encryption записывают одноразовые биты eFuse. Вернуть их нельзя, а ошибка делает плату бесполезной. Изучайте по документации и включайте только на отдельной плате.
:::

## Типичные проблемы

- **TLS не соединяется, хотя сертификат верный.** На плате 1970 год. Сначала получите время по SNTP.
- **Перезагрузка со словом `Stack overflow`.** TLS требует большого стека задачи. Измерьте запас через `uxTaskGetStackHighWaterMark`.
- **Устройство подключается и сразу отваливается.** Два клиента с одинаковым client id вытесняют друг друга.
- **Датчик завышает.** Он стоит рядом с модулем Wi-Fi. Вынесите его на проводе.

## Как усложнить

- Настройка Wi-Fi через BLE с телефона.
- Автообнаружение в Home Assistant.
- Разностные обновления и публикация версии в отдельный топик.
- Прогон сетевой логики в Wokwi внутри CI.

## Что показать в README

- Схему задач и таблицу топиков.
- Таблицу отказов: что сделали, что произошло, за сколько восстановилось.
- Журнал отката плохой прошивки.
- Раздел «Модель угроз» на десять строк.

:::note Что проверено
Код проекта сверен с документацией, но на реальной плате не запускался. Если что-то не собирается или ведёт себя иначе — сверяйтесь с документацией вашей версии HAL или ESP-IDF.
:::
