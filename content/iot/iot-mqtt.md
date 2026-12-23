---
id: iot-mqtt
title: MQTT, HTTP и облако
minutes: 45
skills: [mqtt, esp32, tcpip, crypto]
summary: Выберете между HTTP и MQTT и подключите датчик к брокеру через TLS с очередью, статусом «в сети» и командами.
---
Сервер должен закрыть кран в подвале. Кран стоит за роутером заказчика, за [[NAT :: Роутер подменяет внутренние адреса одним внешним. Изнутри наружу соединиться можно, снаружи внутрь — нет.]], без публичного адреса. Отправить ему запрос нельзя: соединение может открыть только он сам. Значит, прибор либо часто спрашивает «есть работа?», либо держит открытое соединение и ждёт.

Второй вариант и есть MQTT. Прибор подключается к **брокеру**, подписывается на свои темы и получает команды сразу.

## HTTP или MQTT

| | HTTP | MQTT |
|---|---|---|
| Кто начинает | всегда прибор | прибор подключается, дальше обе стороны |
| Команда на прибор | при следующем опросе | сразу, пока есть соединение |
| Накладные расходы на сообщение | заголовки, часто сотни байт | фиксированный заголовок от 2 байт и имя темы |
| Прибор просыпается раз в сутки | подходит | выгоды почти нет |
| Скачать прошивку | подходит | неудобно |
| Что держать на сервере | обычный бэкенд | ещё и брокер |

На практике берут оба: MQTT для показаний и команд, HTTPS — для [обновления прошивки](#/l/iot-ota) и редких запросов. Если прибор раз в час шлёт одно число, а бэкенд уже есть, хватит и HTTP.

## Темы, QoS, retain

Тема — это строка с уровнями: `home/kyiv-01/temp`. При подписке `+` заменяет один уровень, `#` — все оставшиеся.

**QoS** — гарантия доставки между клиентом и брокером:

- 0 — отправили и забыли;
- 1 — доставят хотя бы один раз, возможны повторы;
- 2 — ровно один раз на участке до брокера, ценой четырёх пакетов вместо двух.

<svg viewBox="0 0 600 236" role="img" aria-label="QoS 0: одно сообщение PUBLISH. QoS 1: PUBLISH и PUBACK, без ответа сообщение повторяют. QoS 2: PUBLISH, PUBREC, PUBREL, PUBCOMP" font-family="sans-serif" font-size="13" fill="currentColor">
<defs><marker id="qos-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker><marker id="qos-b" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="var(--accent)"/></marker></defs>
<text x="95" y="16" text-anchor="middle" font-weight="700">QoS 0</text>
<text x="32" y="38" text-anchor="middle" fill="var(--muted)">клиент</text>
<text x="158" y="38" text-anchor="middle" fill="var(--muted)">брокер</text>
<path d="M32 46V206M158 46V206" fill="none" stroke="var(--line)" stroke-width="1.5"/>
<path d="M32 72H156" fill="none" stroke="var(--accent)" stroke-width="1.5" marker-end="url(#qos-b)"/>
<text x="95" y="66" text-anchor="middle">PUBLISH</text>
<text x="95" y="228" text-anchor="middle" fill="var(--muted)">может потеряться</text>
<text x="300" y="16" text-anchor="middle" font-weight="700">QoS 1</text>
<text x="237" y="38" text-anchor="middle" fill="var(--muted)">клиент</text>
<text x="363" y="38" text-anchor="middle" fill="var(--muted)">брокер</text>
<path d="M237 46V206M363 46V206" fill="none" stroke="var(--line)" stroke-width="1.5"/>
<path d="M237 72H361" fill="none" stroke="var(--accent)" stroke-width="1.5" marker-end="url(#qos-b)"/>
<text x="300" y="66" text-anchor="middle">PUBLISH</text>
<path d="M363 110H239" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#qos-a)"/>
<text x="300" y="104" text-anchor="middle">PUBACK</text>
<text x="300" y="228" text-anchor="middle" fill="var(--muted)">может повториться</text>
<text x="505" y="16" text-anchor="middle" font-weight="700">QoS 2</text>
<text x="442" y="38" text-anchor="middle" fill="var(--muted)">клиент</text>
<text x="568" y="38" text-anchor="middle" fill="var(--muted)">брокер</text>
<path d="M442 46V206M568 46V206" fill="none" stroke="var(--line)" stroke-width="1.5"/>
<path d="M442 72H566" fill="none" stroke="var(--accent)" stroke-width="1.5" marker-end="url(#qos-b)"/>
<text x="505" y="66" text-anchor="middle">PUBLISH</text>
<path d="M568 110H444" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#qos-a)"/>
<text x="505" y="104" text-anchor="middle">PUBREC</text>
<path d="M442 148H566" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#qos-a)"/>
<text x="505" y="142" text-anchor="middle">PUBREL</text>
<path d="M568 186H444" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#qos-a)"/>
<text x="505" y="180" text-anchor="middle">PUBCOMP</text>
<text x="505" y="228" text-anchor="middle" fill="var(--muted)">ровно один раз</text>
<text x="300" y="144" text-anchor="middle" fill="var(--muted)">ответа нет —</text>
<text x="300" y="161" text-anchor="middle" fill="var(--muted)">PUBLISH повторят</text>
</svg>

Для показаний обычно хватает 0 или 1. С QoS 1 обработчик должен спокойно переносить повтор. Вы это знаете по очередям сообщений: ключ идемпотентности нужен и здесь.

:::more Откуда берётся повтор при QoS 1?
Отправитель шлёт сообщение и ждёт подтверждения (PUBACK). Сообщение дошло, а подтверждение потерялось вместе со связью. Отправитель не знает, что именно пропало, и после переподключения шлёт ещё раз. Получатель видит второй экземпляр.

QoS 2 добавляет ещё один обмен, чтобы стороны договорились, что номер уже обработан. Но он действует только до брокера. Записал ли сервис показание в базу дважды, протокол не знает, поэтому ключ нужен всё равно.
:::

**Retain** просит брокер хранить последнее сообщение темы и сразу отдавать новому подписчику. Удобно для состояния: «кран открыт». Опасно для команды: прибор после перезагрузки снова получит старое «открой».

**Last Will** — сообщение, которое брокер опубликует сам, если прибор пропал [[без прощания :: Не прислал пакет DISCONNECT: сел аккумулятор, пропала сеть. При штатном отключении Last Will не публикуется.]]. Так делают признак «в сети».

:::analogy
Брокер похож на RabbitMQ: издатель, подписчик, подтверждения. Ломается аналогия на хранении. MQTT раздаёт сообщение тем, кто подписан сейчас. Для отсутствующих брокер копит сообщения, только если у клиента [[постоянная сессия :: Клиент просит брокера помнить его подписки и сообщения между подключениями, а не начинать с нуля.]] и QoS не ниже 1. Историю показаний хранит не брокер, а ваш сервис-подписчик в базе.
:::

## Клиент на ESP-IDF

В шестой версии клиент вынесен из фреймворка в пакет:

```bash
idf.py add-dependency "espressif/mqtt"
```

Подключение к сети берём из [урока про Wi-Fi](#/l/iot-wifi/подключение-которое-не-сдаётся).

```c
#include <stdio.h>
#include <string.h>
#include "freertos/FreeRTOS.h"
#include "esp_crt_bundle.h"
#include "esp_event.h"
#include "esp_log.h"
#include "mqtt_client.h"

static const char *TAG = "mqtt";
#define DEV "ea-7f3c21"              /* в изделии — из NVS, свой у каждого */
#define T_STATUS "ea/" DEV "/status"
#define T_CMD    "ea/" DEV "/cmd"
#define T_TEMP   "ea/" DEV "/temp"

static esp_mqtt_client_handle_t s_mqtt;

static bool payload_is(const esp_mqtt_event_t *e, const char *s)
{
    size_t n = strlen(s);
    return (size_t)e->data_len == n && memcmp(e->data, s, n) == 0;
}

static void on_mqtt(void *arg, esp_event_base_t base, int32_t id, void *data)
{
    const esp_mqtt_event_t *e = data;
    switch ((esp_mqtt_event_id_t)id) {
    case MQTT_EVENT_CONNECTED:
        esp_mqtt_client_enqueue(s_mqtt, T_STATUS, "online", 0, 1, 1, true);
        esp_mqtt_client_subscribe(s_mqtt, T_CMD, 1);
        break;
    case MQTT_EVENT_DATA:
        if (e->current_data_offset != 0 || e->data_len != e->total_data_len) {
            ESP_LOGW(TAG, "длинное сообщение отброшено");
            break;
        }
        if (payload_is(e, "led on"))       { ESP_LOGI(TAG, "включить"); }
        else if (payload_is(e, "led off")) { ESP_LOGI(TAG, "выключить"); }
        else                               { ESP_LOGW(TAG, "неизвестная команда"); }
        break;
    case MQTT_EVENT_DISCONNECTED:
        ESP_LOGW(TAG, "брокер недоступен, клиент повторит сам");
        break;
    default:
        break;
    }
}

void mqtt_start(void)
{
    const esp_mqtt_client_config_t cfg = {
        .broker.address.uri = "mqtts://test.mosquitto.org:8886",
        .broker.verification.crt_bundle_attach = esp_crt_bundle_attach,
        .credentials.client_id = DEV,
        .session.keepalive = 60,
        .session.last_will = { .topic = T_STATUS, .msg = "offline",
                               .qos = 1, .retain = 1 },
        .outbox.limit = 8 * 1024,
    };
    s_mqtt = esp_mqtt_client_init(&cfg);
    configASSERT(s_mqtt != NULL);
    ESP_ERROR_CHECK(esp_mqtt_client_register_event(s_mqtt, ESP_EVENT_ANY_ID,
                                                   on_mqtt, NULL));
    ESP_ERROR_CHECK(esp_mqtt_client_start(s_mqtt));
}

void mqtt_send_temp(int centi)       /* 2150 = 21,50 градуса */
{
    char buf[32];
    int n = snprintf(buf, sizeof buf, "{\"t\":%d}", centi);
    int id = esp_mqtt_client_enqueue(s_mqtt, T_TEMP, buf, n, 1, 0, true);
    if (id < 0) { ESP_LOGW(TAG, "показание потеряно: %d", id); }
}
```

<svg viewBox="0 0 600 262" role="img" aria-label="Прибор публикует temp и status и подписан на cmd. Сервис получает показания и состояние и отправляет команды. Если прибор пропал, брокер сам публикует offline в status" font-family="sans-serif" font-size="13" fill="currentColor">
<defs><marker id="top-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker><marker id="top-b" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="var(--accent)"/></marker></defs>
<rect x="5" y="30" width="110" height="190" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="60" y="122" text-anchor="middle">прибор</text>
<text x="60" y="140" text-anchor="middle" fill="var(--muted)">ea-7f3c21</text>
<rect x="255" y="30" width="90" height="190" rx="6" fill="none" stroke="var(--accent)" stroke-width="2.5"/>
<text x="300" y="130" text-anchor="middle">брокер</text>
<rect x="485" y="30" width="110" height="190" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="540" y="122" text-anchor="middle">сервис-</text>
<text x="540" y="140" text-anchor="middle">подписчик</text>
<path d="M115 62H253" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#top-a)"/>
<path d="M345 62H483" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#top-a)"/>
<text x="185" y="55" text-anchor="middle">…/temp</text>
<text x="415" y="55" text-anchor="middle">…/temp</text>
<path d="M115 118H253" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#top-a)"/>
<path d="M345 118H483" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#top-a)"/>
<text x="185" y="111" text-anchor="middle">…/status: online</text>
<text x="415" y="111" text-anchor="middle">…/status</text>
<path d="M255 174H117" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#top-a)"/>
<path d="M485 174H347" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#top-a)"/>
<text x="185" y="167" text-anchor="middle">…/cmd</text>
<text x="415" y="167" text-anchor="middle">…/cmd</text>
<text x="185" y="78" text-anchor="middle" fill="var(--muted)">QoS 1</text>
<text x="185" y="134" text-anchor="middle" fill="var(--muted)">QoS 1, retain</text>
<text x="185" y="190" text-anchor="middle" fill="var(--muted)">подписка с QoS 1</text>
<text x="415" y="190" text-anchor="middle" fill="var(--muted)">без retain</text>
<path d="M345 206H483" fill="none" stroke="var(--accent)" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#top-b)"/>
<text x="415" y="221" text-anchor="middle" fill="var(--accent)">…/status: offline</text>
<text x="300" y="246" text-anchor="middle" fill="var(--muted)">пунктир — Last Will: брокер публикует его сам, когда прибор пропал</text>
<text x="300" y="18" text-anchor="middle" fill="var(--muted)">все темы начинаются с ea/ea-7f3c21/</text>
</svg>

В `PRIV_REQUIRES` нужны `esp-tls mbedtls esp_event`; сам пакет подключит менеджер компонентов. Код сверен с примером из v6.1.1 и документацией ESP-MQTT, на плате не запускался.

На что обратить внимание:

- **Полезная нагрузка — не строка.** Нуля в конце нет, длина лежит в `data_len`. `strcmp` прочитает чужую память.
- **Длинное сообщение приходит частями.** Их отличают по `current_data_offset` и `total_data_len`.
- **`enqueue` не ждёт сеть.** Он кладёт сообщение в очередь клиента (outbox). `publish` может задержать вашу задачу.
- **Очередь лежит в RAM.** Предел задан в `outbox.limit`. Перезагрузка её сотрёт. Если терять данные нельзя, пишите журнал во Flash.
- **Повторное подключение клиент делает сам.** Вызывать `start` заново не нужно.

Старые сообщения из очереди удаляются по сроку, по умолчанию через 30 секунд, даже если связи не было. Срок задаёт `CONFIG_MQTT_OUTBOX_EXPIRED_TIMEOUT_MS`, доступный после `CONFIG_MQTT_USE_CUSTOM_CONFIG=y`. В показания кладите время измерения: иначе бэкенд запишет время доставки.

## Время и сертификаты

После включения устройство считает, что сейчас 1970 год. Время берут по [[SNTP :: Простая версия NTP: прибор спрашивает у сервера точное время по UDP.]]:

```c
#include "esp_netif_sntp.h"

esp_err_t time_sync(void)
{
    esp_sntp_config_t c = ESP_NETIF_SNTP_DEFAULT_CONFIG("pool.ntp.org");
    esp_err_t err = esp_netif_sntp_init(&c);
    if (err != ESP_OK) { return err; }
    return esp_netif_sntp_sync_wait(pdMS_TO_TICKS(15000));
}
```

По умолчанию ESP-IDF не сверяет срок действия сертификата: это включает `CONFIG_MBEDTLS_HAVE_TIME_DATE`. Включили — синхронизируйте время до TLS.

`esp_crt_bundle_attach` подключает набор корневых сертификатов, похожий на `ca-certificates` в Linux. Разница в том, что здесь он обновится только вместе с прошивкой. Сменили на сервере удостоверяющий центр, которого нет в наборе, — весь парк отключился.

## HTTP, когда хватает его

```c
#include "esp_http_client.h"

int post_json(const char *url, const char *json)
{
    const esp_http_client_config_t cfg = {
        .url = url, .method = HTTP_METHOD_POST, .timeout_ms = 8000,
        .crt_bundle_attach = esp_crt_bundle_attach,
    };
    esp_http_client_handle_t h = esp_http_client_init(&cfg);
    if (h == NULL) { return -1; }
    esp_http_client_set_header(h, "Content-Type", "application/json");
    esp_http_client_set_post_field(h, json, (int)strlen(json));
    esp_err_t err = esp_http_client_perform(h);
    int status = err == ESP_OK ? esp_http_client_get_status_code(h) : -1;
    esp_http_client_cleanup(h);
    return status;
}
```

Коды ответа проверяете вы: `perform` вернёт `ESP_OK` и для 500.

## Сторона облака

Минимальная цепочка: `прибор → брокер → сервис-подписчик → база → API`. Брокером может быть Mosquitto в контейнере. Правила, которые потом трудно добавить:

- у каждого прибора свои учётные данные и доступ только к своим темам (`ea/<id>/#`);
- в сообщении есть версия формата;
- команда несёт номер и срок годности, прибор отвечает результатом в отдельную тему;
- бэкенд отличает «прибор молчит» от «значение не менялось»: для этого нужны и статус, и время последнего показания;
- номер прибора не выводится из последовательности: иначе чужой угадают.

## Типичные ошибки

- **Одинаковый client_id у двух плат.** Брокер отключает старого клиента при входе нового. Платы выбивают друг друга по кругу.
- **Команда с retain.** Выполнится ещё раз после перезагрузки.
- **Тяжёлая работа в обработчике.** Он выполняется в задаче клиента: пока вы заняты, клиент не отвечает на [[пинги :: Клиент обязан посылать брокеру хоть что-то в пределах keepalive. Молчит дольше — брокер разрывает соединение.]].
- **`mqtt://` вместо `mqtts://`.** Пароль уйдёт открытым текстом.
- **Личные данные в публичном брокере.** `test.mosquitto.org` читают все.

:::task Датчик и пульт
Железо: ESP32-S3; без платы подойдёт Wokwi.
1. Поставьте на Mac клиент: `brew install mosquitto`. Подпишитесь: `mosquitto_sub -h test.mosquitto.org -t 'ea/<ваш id>/#' -v`. Идентификатор придумайте случайный.
2. Прошейте клиента, шлите внутреннюю температуру чипа или счётчик раз в 10 секунд.
3. Отправьте команду: `mosquitto_pub -h test.mosquitto.org -t 'ea/<ваш id>/cmd' -m 'led on'`.
4. Выдерните питание и дождитесь `offline`.
5. Поднимите срок хранения до 300000 мс: с обычными 30 секундами минутный обрыв потеряет данные. Отключите Wi-Fi на минуту и проверьте, что накопленное дошло.
Готово, когда статус верно показывает обрыв, а после возврата сети пропусков в счётчике нет. Продолжение — [проект с MQTT и OTA](#/p/esp-mqtt-ota).
:::

:::answer Через сколько появится offline
Не сразу. Брокер ждёт полтора интервала keepalive: при 60 секундах — до 90. Уменьшите интервал — узнаете раньше, но радио будет чаще просыпаться.
:::

## Проверьте себя

```quiz
[
{"q":"Прибор за NAT должен выполнить команду за секунду. Что подходит?","options":["HTTP-запрос с сервера на прибор","Постоянное соединение прибора с брокером","Опрос сервера раз в минуту"],"answer":1,"why":"Соединение открывает прибор, а команды идут по нему в обратную сторону."},
{"q":"Команда «открыть кран» опубликована с retain. Чем это плохо?","options":["После перезагрузки прибор получит её снова","Брокер удалит её через минуту","Её увидят только новые подписчики"],"answer":0,"why":"Брокер хранит последнее сообщение и отдаёт при каждой подписке. Для команд retain не ставят."},
{"q":"Две платы с одной прошивкой по очереди теряют связь каждые несколько секунд. Вероятная причина?","options":["Слишком маленький outbox","Не хватает QoS 2","У них одинаковый client_id"],"answer":2,"why":"Брокер допускает одно соединение на идентификатор и отключает предыдущее."},
{"q":"Показания копились час без сети, затем ушли на сервер. На графике — один всплеск. Чего не хватает?","options":["Времени измерения в сообщении","Флага retain","Большего интервала keepalive"],"answer":0,"why":"Без метки времени сервер ставит время приёма, и все точки попадают в одну минуту."}
]
```

## Источники

- [Документация ESP-MQTT](https://docs.espressif.com/projects/esp-mqtt/en/stable/esp32/) — настройки, события, outbox.
- [ESP-MQTT в ESP-IDF 6](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/protocols/mqtt.html) — перенос в отдельный компонент.
- [ESP HTTP Client](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/protocols/esp_http_client.html) — запросы и TLS.
- [Набор сертификатов](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/protocols/esp_crt_bundle.html) — состав и обновление.
- [Системное время и SNTP](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/system/system_time.html).
