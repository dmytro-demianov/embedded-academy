---
id: iot-ble
title: Bluetooth Low Energy
minutes: 50
skills: [ble, esp32, nrf, rf]
noterms: [Stack]
summary: Поймёте рекламу, соединение и GATT и сделаете датчик, который телефон читает без своего приложения.
---
Датчик в теплице работает от батареи, роутера рядом нет. Хозяин подходит с телефоном и хочет увидеть температуру. Wi-Fi здесь избыточен: нужна сеть, пароль и заметный ток. Bluetooth Low Energy (BLE) сделан ровно для этого: короткие сообщения, долгий сон, телефон у каждого в кармане.

BLE — не «Bluetooth для наушников, но экономнее». Классический Bluetooth и LE — разные протоколы под одним именем. ESP32-S3 умеет только LE.

## Три этапа

**Реклама (advertising).** Прибор время от времени кричит в эфир: «я такой-то, умею то-то». Для этого выделены [[три канала из сорока :: Полоса 2,4 ГГц поделена на 40 каналов по 2 МГц. Рекламные стоят в промежутках между популярными каналами Wi-Fi.]]: 37, 38 и 39. В обычном пакете помещается 31 байт данных. Интервал — от 20 мс до 10,24 с.

**Соединение.** Телефон слышит рекламу и подключается. Он становится **central**, датчик — **peripheral**. Дальше стороны встречаются по расписанию через каждый **connection interval**: от 7,5 мс до 4 с. Между встречами радио выключено.

**Обмен.** Внутри соединения данные разложены по таблице **GATT**.

<svg viewBox="0 0 680 190" role="img" aria-label="Реклама идёт пакетами с интервалом, после подключения обмен идёт в событиях соединения" font-family="sans-serif" font-size="13" fill="currentColor">
<path d="M10 120H670" stroke="currentColor" stroke-width="1.5"/>
<g fill="var(--muted)"><rect x="30" y="80" width="10" height="40"/><rect x="43" y="80" width="10" height="40"/><rect x="56" y="80" width="10" height="40"/><rect x="190" y="80" width="10" height="40"/><rect x="203" y="80" width="10" height="40"/><rect x="216" y="80" width="10" height="40"/></g>
<g fill="var(--accent)"><rect x="350" y="70" width="16" height="50"/><rect x="450" y="70" width="16" height="50"/><rect x="550" y="70" width="16" height="50"/><rect x="650" y="70" width="16" height="50"/></g>
<path d="M285 40V135" stroke="var(--line)" stroke-width="2" stroke-dasharray="5 4"/>
<g stroke="currentColor"><path d="M30 140H190M30 135V145M190 135V145M350 140H450M350 135V145M450 135V145"/></g>
<g text-anchor="middle"><text x="48" y="65">37 38 39</text><text x="110" y="162">интервал рекламы</text><text x="400" y="162">интервал соединения</text><text x="285" y="30">телефон подключился</text><text x="508" y="55">обмен по расписанию</text></g>
</svg>

Не каждому датчику нужно соединение. Можно класть температуру прямо в рекламу: её услышат все вокруг, и прибор ни с кем не договаривается. Так работают многие термометры и маяки. Минусы: нет подтверждения, и читают все.

## GATT

Peripheral обычно играет роль **сервера**: у него лежат данные. Они устроены деревом:

- **сервис** — группа, например «Environmental Sensing», [[UUID :: Уникальный номер типа данных. По нему телефон понимает, что внутри, даже если прибор видит впервые.]] `0x181A`;
- **характеристика** — одно значение, например «Temperature», `0x2A6E`: знаковые 16 бит, сотые доли градуса;
- **дескриптор** — служебное поле. Самый важный — CCCD (`0x2902`): клиент пишет в него «хочу уведомления».

Чтение и запись начинает клиент. А **notify** и **indicate** отправляет сервер, если клиент подписался. Notify идёт без подтверждения приложения, indicate — с ним и поэтому медленнее.

:::analogy
GATT похож на REST-ресурсы: сервис — раздел API, характеристика — ресурс с методами GET и PUT, notify — Server-Sent Events. Ломается аналогия на размере. По умолчанию [[ATT MTU :: Наибольший размер одного сообщения GATT. Из 23 байт три занимают код операции и номер характеристики.]] — 23 байта, и в одно уведомление входит 20 байт данных. JSON сюда не кладут: передают числа в двоичном виде, младшим байтом вперёд.
:::

Стандартные 16-битные UUID раздаёт Bluetooth SIG. Для своего протокола сгенерируйте случайный 128-битный UUID командой `uuidgen`: занимать чужие короткие номера нельзя.

## Датчик на NimBLE

В ESP-IDF два стека: Bluedroid и NimBLE. Для одного LE берут NimBLE: он компактнее. В `sdkconfig.defaults`:

```text
CONFIG_BT_ENABLED=y
CONFIG_BT_NIMBLE_ENABLED=y
```

В `PRIV_REQUIRES` — `bt nvs_flash`.

```c
#include <string.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_err.h"
#include "esp_log.h"
#include "nvs_flash.h"
#include "host/ble_hs.h"
#include "host/util/util.h"
#include "nimble/nimble_port.h"
#include "nimble/nimble_port_freertos.h"
#include "services/gap/ble_svc_gap.h"
#include "services/gatt/ble_svc_gatt.h"

static const char *TAG = "ble";
#define NAME "EA-Temp"
static const ble_uuid16_t SVC  = BLE_UUID16_INIT(0x181A);
static const ble_uuid16_t TEMP = BLE_UUID16_INIT(0x2A6E);

static uint16_t s_temp_handle;
static uint8_t  s_addr_type;
static volatile int16_t s_centi = 2150;      /* 21,50 */

static int read_temp(uint16_t conn, uint16_t attr,
                     struct ble_gatt_access_ctxt *ctxt, void *arg)
{
    if (ctxt->op != BLE_GATT_ACCESS_OP_READ_CHR) { return BLE_ATT_ERR_UNLIKELY; }
    int16_t v = s_centi;
    uint8_t b[2] = { (uint8_t)v, (uint8_t)((uint16_t)v >> 8) };
    return os_mbuf_append(ctxt->om, b, sizeof b) == 0
               ? 0 : BLE_ATT_ERR_INSUFFICIENT_RES;
}

static const struct ble_gatt_svc_def TABLE[] = {
    { .type = BLE_GATT_SVC_TYPE_PRIMARY, .uuid = &SVC.u,
      .characteristics = (struct ble_gatt_chr_def[]) {
          { .uuid = &TEMP.u, .access_cb = read_temp,
            .flags = BLE_GATT_CHR_F_READ | BLE_GATT_CHR_F_NOTIFY,
            .val_handle = &s_temp_handle },
          { 0 } } },
    { 0 }
};

static void advertise(void);

static int on_gap(struct ble_gap_event *ev, void *arg)
{
    switch (ev->type) {
    case BLE_GAP_EVENT_CONNECT:
        if (ev->connect.status != 0) { advertise(); }
        break;
    case BLE_GAP_EVENT_DISCONNECT:
        ESP_LOGI(TAG, "отключились, причина %d", ev->disconnect.reason);
        advertise();
        break;
    case BLE_GAP_EVENT_SUBSCRIBE:
        ESP_LOGI(TAG, "уведомления: %d", ev->subscribe.cur_notify);
        break;
    default:
        break;
    }
    return 0;
}

static void advertise(void)
{
    struct ble_hs_adv_fields f = {
        .flags = BLE_HS_ADV_F_DISC_GEN | BLE_HS_ADV_F_BREDR_UNSUP,
        .name = (const uint8_t *)NAME, .name_len = sizeof NAME - 1,
        .name_is_complete = 1,
        .uuids16 = &SVC, .num_uuids16 = 1, .uuids16_is_complete = 1,
    };
    const struct ble_gap_adv_params p = {
        .conn_mode = BLE_GAP_CONN_MODE_UND, .disc_mode = BLE_GAP_DISC_MODE_GEN,
        .itvl_min = BLE_GAP_ADV_ITVL_MS(500), .itvl_max = BLE_GAP_ADV_ITVL_MS(510),
    };
    int rc = ble_gap_adv_set_fields(&f);
    if (rc == 0) {
        rc = ble_gap_adv_start(s_addr_type, NULL, BLE_HS_FOREVER, &p, on_gap, NULL);
    }
    if (rc != 0) { ESP_LOGE(TAG, "реклама не запущена: %d", rc); }
}

static void on_sync(void)
{
    ESP_ERROR_CHECK(ble_hs_util_ensure_addr(0) == 0 ? ESP_OK : ESP_FAIL);
    ESP_ERROR_CHECK(ble_hs_id_infer_auto(0, &s_addr_type) == 0 ? ESP_OK : ESP_FAIL);
    advertise();
}

static void host_task(void *arg)
{
    nimble_port_run();
    nimble_port_freertos_deinit();
}

void app_main(void)
{
    ESP_ERROR_CHECK(nvs_flash_init());
    ESP_ERROR_CHECK(nimble_port_init());
    ble_svc_gap_init();
    ble_svc_gatt_init();
    int rc = ble_svc_gap_device_name_set(NAME);
    if (rc == 0) { rc = ble_gatts_count_cfg(TABLE); }
    if (rc == 0) { rc = ble_gatts_add_svcs(TABLE); }
    ESP_ERROR_CHECK(rc == 0 ? ESP_OK : ESP_FAIL);
    ble_hs_cfg.sync_cb = on_sync;
    nimble_port_freertos_init(host_task);

    for (;;) {
        vTaskDelay(pdMS_TO_TICKS(2000));
        s_centi = s_centi >= 2500 ? 2000 : s_centi + 10;   /* вместо датчика */
        ble_gatts_chr_updated(s_temp_handle);
    }
}
```

Код построен на API примера NimBLE_GATT_Server из ESP-IDF v6.1.1; на плате не запускался. `ble_gatts_chr_updated` сам вызовет `read_temp` и разошлёт значение тем, кто подписан. Если не подписан никто, радио молчит.

Рекламу после отключения нужно запустить снова. Забытый вызов даёт классическую жалобу: «подключается один раз, потом только после перезагрузки».

## Экономия

Ток определяют два интервала. Реклама раз в 2 секунды тратит радио примерно вчетверо реже, чем раз в 500 мс, но телефон дольше ищет прибор. **Peripheral latency** разрешает датчику пропускать встречи, если сказать нечего: связь остаётся быстрой, а сон — долгим.

Параметры соединения выбирает телефон, датчик может только попросить. iOS и Android ограничивают их по-своему.

Для датчика на батарейке-таблетке ESP32-S3 — не лучший выбор: передача берёт от 116 мА при −15 dBm. Чипы Nordic nRF52 и nRF54 сделаны под такие задачи, поэтому их и спрашивают в вакансиях с BLE.

Оценить порядок можно на бумаге. Пусть одно событие рекламы на трёх каналах занимает 3 мс при среднем токе 10 мА, а сон стоит 3 мкА. При интервале 1 с средний ток — `10 мА · 0,003 + 0,003 мА ≈ 33 мкА`. При интервале 5 с — уже около 9 мкА. Числа здесь условные: для своего чипа берите их из datasheet и проверяйте измерителем тока. Вывод общий: почти весь расход создаёт частота пробуждений, а не размер данных.

:::more Как получилось 33 мкА?
Средний ток — это заряд за период, делённый на период. При интервале 1 с:

- радио: 10 мА в течение 3 мс — `10 × 0,003 = 0,030 мА`;
- сон: 0,003 мА почти всё время.

Вместе 0,033 мА, то есть 33 мкА. При интервале 5 с вклад радио впятеро меньше: 0,006 мА, плюс те же 0,003 — 9 мкА. Сон теперь — уже треть расхода, и увеличивать интервал дальше почти бесполезно.
:::

## Как искать ошибку

Три уровня, от простого к дорогому:

1. **nRF Connect.** Видно рекламу, уровень сигнала, таблицу GATT и сырые байты. Если здесь всё работает, ошибка в вашем мобильном приложении.
2. **Лог прибора.** Печатайте код причины отключения. Тайм-аут связи означает слабый сигнал или занятый процессор, отключение по желанию второй стороны — решение телефона.
3. **Сниффер.** Плата Nordic с программой nRF Sniffer показывает пакеты в [[Wireshark :: Программа для просмотра сетевых пакетов по полям. Тот же инструмент, что для TCP.]]. Нужен, когда стороны спорят, кто из них молчит.

## Безопасность

По умолчанию читать и писать может любой телефон рядом. Для термометра это терпимо, для замка — нет. Защита состоит из двух шагов:

1. **Pairing** — стороны договариваются о ключах, **bonding** — запоминают их.
2. Характеристику помечают `BLE_GATT_CHR_F_READ_ENC` или `WRITE_ENC`, при необходимости `_AUTHEN`. Без шифрования стек откажет.

Режим Just Works шифрует канал, но не защищает от [[посредника :: Man-in-the-middle: устройство между вами и телефоном притворяется для каждого другой стороной и читает всё.]]: он не проверяет, с кем вы соединились. Если есть экран или наклейка с кодом, используйте проверку кода. Общие правила — в [уроке о безопасности](#/l/iot-security/ключи-и-личность-прибора).

## Типичные ошибки

- **Реклама длиннее 31 байта.** `ble_gap_adv_set_fields` вернёт ошибку. Длинное имя перенесите в ответ на сканирование.
- **Телефон показывает старую таблицу.** Он кеширует GATT. Выключите и включите Bluetooth, для привязанного устройства — удалите привязку.
- **Порядок байтов.** `0x0866` уходит как `66 08`.
- **Уведомление длиннее MTU − 3.** Делите данные или запросите больший MTU.

:::task Термометр для телефона
Железо: ESP32-S3 и телефон с nRF Connect. Симулятор не подойдёт: Bluetooth в Wokwi не реализован.
1. Прошейте пример, найдите `EA-Temp` в nRF Connect.
2. Прочитайте температуру и переведите байты в градусы вручную.
3. Включите уведомления, отключитесь и подключитесь снова.
4. Добавьте свою характеристику с 128-битным UUID, запись в неё меняет период измерения. Проверяйте длину и диапазон.
Готово, когда повторное подключение работает, а запись 0 или трёх лишних байтов отклоняется. Дальше — [проект с датчиком на батарее](#/p/ble-battery).
:::

:::answer Как проверить запись
В обработчике для `BLE_GATT_ACCESS_OP_WRITE_CHR` проверьте `OS_MBUF_PKTLEN(ctxt->om) == 2`, иначе верните `BLE_ATT_ERR_INVALID_ATTR_VALUE_LEN`. Скопируйте данные через `ble_hs_mbuf_to_flat`: буфер может состоять из нескольких кусков. После этого проверьте диапазон, скажем 100–60000 мс.
:::

## Проверьте себя

```quiz
[
{"q":"Телефон один раз подключился к датчику, а после отключения больше его не видит. Что проверить первым?","options":["Размер MTU","Запуск рекламы в обработчике отключения","UUID сервиса"],"answer":1,"why":"При подключении реклама прекращается. Если её не запустить снова, прибор невидим."},
{"q":"Как датчику сообщить о новом значении без запроса телефона?","options":["Записать в характеристику телефона","Увеличить интервал рекламы","Отправить notify, если телефон подписан"],"answer":2,"why":"Клиент включает уведомления через CCCD, дальше сервер шлёт значения сам."},
{"q":"MTU равен 23. Сколько байт данных войдёт в одно уведомление?","options":["20","23","31"],"answer":0,"why":"Три байта занимает заголовок ATT. 31 байт — предел обычной рекламы."},
{"q":"Чего не даёт Just Works?","options":["Шифрования канала","Уверенности, что вы соединились с нужным устройством","Сохранения ключей"],"answer":1,"why":"Канал шифруется, но личность второй стороны не проверяется, поэтому возможен посредник."}
]
```

## Источники

- [ESP-IDF: введение в BLE](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-guides/ble/get-started/ble-introduction.html) — уровни стека.
- [Обнаружение](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-guides/ble/get-started/ble-device-discovery.html) — каналы, интервалы, формат рекламы.
- [Соединение](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-guides/ble/get-started/ble-connection.html) — интервал, latency, MTU.
- [Обмен данными](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-guides/ble/get-started/ble-data-exchange.html) — GATT и пример сервера.
- [ESP32-S3 Datasheet](https://www.espressif.com/sites/default/files/documentation/esp32-s3_datasheet_en.pdf) — ток радио, таблица 5-8.
