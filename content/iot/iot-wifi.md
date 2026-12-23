---
id: iot-wifi
title: Wi-Fi и сокеты на микроконтроллере
minutes: 50
skills: [esp32, wifi, tcpip, freertos]
noterms: [Stack]
summary: Подключите ESP32-S3 к Wi-Fi так, чтобы он переживал пропажу сети, и отправите данные через сокет.
---
Датчик работал на столе неделю. У заказчика он замолчал на второй день: ночью перезагрузился роутер. Прибор попробовал подключиться пять раз, роутер ещё стартовал, и попытки кончились. Помогло только выключить и включить питание.

На сервере сеть считают данностью. На устройстве связь — состояние, которое постоянно меняется. Подключение занимает десяток строк, а остальная работа — это восстановление.

## Из чего складывается подключение

1. Радио сканирует каналы и ищет имя сети (SSID).
2. Чип проходит аутентификацию и обмен ключами с точкой доступа.
3. DHCP выдаёт IP-адрес.
4. Только теперь работают DNS, TCP и TLS.

ESP-IDF сообщает о каждом шаге событием. Вы пишете обработчик, а не ждёте в цикле.

| Событие | Что значит | Что делать |
|---|---|---|
| `WIFI_EVENT_STA_START` | драйвер запущен | `esp_wifi_connect()` |
| `WIFI_EVENT_STA_CONNECTED` | есть связь с точкой, IP ещё нет | ждать |
| `IP_EVENT_STA_GOT_IP` | сеть готова | разрешить обмен |
| `WIFI_EVENT_STA_DISCONNECTED` | связь потеряна или не возникла | повтор с паузой, закрыть сокеты |

ESP32-S3 видит только 2,4 ГГц. Если роутер раздаёт сеть лишь на 5 ГГц, чип её не найдёт.

:::analogy
Обработчики событий — это подписчики `EventDispatcher` в Symfony. Ломается аналогия на потоке: здесь обработчик выполняется в отдельной задаче цикла событий, одной на всю систему. Задержка в вашем обработчике задержит события всех остальных. Поэтому в нём только ставят флаг и выходят.
:::

## Подключение, которое не сдаётся

Обработчик отмечает состояние битом, а повторами занимается таймер. Пауза растёт: 1, 2, 4 … 64 секунды.

```c
#include <string.h>
#include "freertos/FreeRTOS.h"
#include "freertos/event_groups.h"
#include "esp_event.h"
#include "esp_log.h"
#include "esp_netif.h"
#include "esp_random.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "nvs_flash.h"

#define NET_UP BIT0
static const char *TAG = "net";
static EventGroupHandle_t s_net;
static esp_timer_handle_t s_retry;
static unsigned s_attempt;

static void retry_cb(void *arg) { esp_wifi_connect(); }

static void on_event(void *arg, esp_event_base_t base, int32_t id, void *data)
{
    if (base == WIFI_EVENT && id == WIFI_EVENT_STA_START) {
        esp_wifi_connect();
    } else if (base == WIFI_EVENT && id == WIFI_EVENT_STA_DISCONNECTED) {
        const wifi_event_sta_disconnected_t *e = data;
        xEventGroupClearBits(s_net, NET_UP);
        unsigned shift = s_attempt < 6 ? s_attempt : 6;
        uint32_t ms = (1000U << shift) + esp_random() % 1000U;
        s_attempt++;
        ESP_LOGW(TAG, "нет связи, причина %d, повтор через %u мс",
                 e->reason, (unsigned)ms);
        esp_timer_stop(s_retry);              /* не запущен — не беда */
        ESP_ERROR_CHECK(esp_timer_start_once(s_retry, ms * 1000ULL));
    } else if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP) {
        const ip_event_got_ip_t *e = data;
        s_attempt = 0;
        ESP_LOGI(TAG, "адрес " IPSTR, IP2STR(&e->ip_info.ip));
        xEventGroupSetBits(s_net, NET_UP);
    }
}

void net_start(const char *ssid, const char *pass)
{
    esp_err_t err = nvs_flash_init();
    if (err == ESP_ERR_NVS_NO_FREE_PAGES || err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_ERROR_CHECK(nvs_flash_erase());   /* сотрёт и ваши настройки */
        err = nvs_flash_init();
    }
    ESP_ERROR_CHECK(err);

    s_net = xEventGroupCreate();
    const esp_timer_create_args_t t = { .callback = retry_cb, .name = "wifi" };
    ESP_ERROR_CHECK(esp_timer_create(&t, &s_retry));

    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    esp_netif_create_default_wifi_sta();
    wifi_init_config_t cfg = WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&cfg));
    ESP_ERROR_CHECK(esp_event_handler_instance_register(
        WIFI_EVENT, ESP_EVENT_ANY_ID, on_event, NULL, NULL));
    ESP_ERROR_CHECK(esp_event_handler_instance_register(
        IP_EVENT, IP_EVENT_STA_GOT_IP, on_event, NULL, NULL));

    wifi_config_t wc = { .sta.threshold.authmode = WIFI_AUTH_WPA2_PSK };
    strlcpy((char *)wc.sta.ssid, ssid, sizeof wc.sta.ssid);
    strlcpy((char *)wc.sta.password, pass, sizeof wc.sta.password);
    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));
    ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_STA, &wc));
    ESP_ERROR_CHECK(esp_wifi_start());
}

bool net_wait(TickType_t ticks)
{
    return xEventGroupWaitBits(s_net, NET_UP, pdFALSE, pdTRUE, ticks) & NET_UP;
}
```

В `PRIV_REQUIRES` нужны `esp_wifi esp_event esp_netif esp_timer nvs_flash`. Код сверен с API v6.1.1, на плате не запускался.

Случайная добавка к паузе нужна по той же причине, что и на сервере. После включения света сотня приборов не должна стучаться в роутер в одну миллисекунду.

:::more Почему пауза удваивается, а не растёт на секунду?
Причины обрыва бывают двух видов. Мимолётная помеха пройдёт за секунду, и быстрая повторная попытка полезна. Роутер, который перезагружается, вернётся через минуты, и частые попытки только тратят батарею и забивают эфир.

Удвоение покрывает оба случая: 1 + 2 + 4 + 8 + 16 + 32 = 63 секунды и всего шесть попыток. Верхний предел в 64 секунды нужен, чтобы после долгой аварии прибор вернулся быстро, а не через час.
:::

Коды причин помогают не гадать: 201 — сеть не найдена, 15 — не завершился обмен ключами, чаще всего неверный пароль. Стирание NVS в начале взято из примеров Espressif. В изделии подумайте, что ещё лежит в этом разделе: обычно настройки держат в отдельном.

## Сокет

Сетевой стек называется lwIP и поддерживает привычный [[BSD-интерфейс :: Функции `socket`, `connect`, `send`, `recv` — те же, что в Linux и под капотом PHP.]]. Отправим показание по TCP:

```c
#include <errno.h>
#include <netdb.h>
#include <string.h>
#include <sys/socket.h>
#include <unistd.h>

static int send_all(int fd, const char *p, size_t n)
{
    while (n > 0) {
        ssize_t k = send(fd, p, n, 0);
        if (k < 0 && errno == EINTR) { continue; }
        if (k <= 0) { return -1; }
        p += k;
        n -= (size_t)k;
    }
    return 0;
}

int report(const char *host, const char *port, const char *line)
{
    const struct addrinfo hints = { .ai_family = AF_INET,
                                    .ai_socktype = SOCK_STREAM };
    struct addrinfo *ai = NULL;
    if (getaddrinfo(host, port, &hints, &ai) != 0 || ai == NULL) { return -1; }

    int rc = -1;
    int fd = socket(ai->ai_family, ai->ai_socktype, 0);
    if (fd >= 0) {
        const struct timeval tv = { .tv_sec = 5 };
        setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof tv);
        setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof tv);
        if (connect(fd, ai->ai_addr, ai->ai_addrlen) == 0) {
            rc = send_all(fd, line, strlen(line));
        }
        close(fd);
    }
    freeaddrinfo(ai);
    return rc;
}
```

Три правила, о которых за PHP заботился кто-то другой:

- **Тайм-аут обязателен.** Без него `recv` может ждать вечно: точка доступа пропала, а TCP об этом не узнал.
- **`send` может отправить часть.** Отсюда цикл. `recv` тоже отдаёт сколько пришло: TCP — это поток байтов, а не сообщения. Границы задаёте вы, как в [уроке про кадры](#/l/bus-framing/три-способа-отметить-границы).
- **Сокеты кончаются.** Их число задано настройкой `CONFIG_LWIP_MAX_SOCKETS`, и каждый занимает память. Забытый `close()` проявится через часы.

Один сокет нельзя читать из двух задач одновременно, писать — тоже. Чтение в одной и запись в другой разрешены. Проще всего отдать сеть одной задаче, а остальные пусть кладут данные в [очередь](#/l/rtos-queues/сколько-мест-нужно).

## UDP, TCP и что выбрать

UDP подходит для частых показаний, где следующее заменит потерянное. TCP — когда важен каждый байт. Но подтверждение TCP говорит только «байты приняты стеком сервера», а не «запись в базе». Для этого нужен ответ приложения: код HTTP или подтверждение MQTT. Готовые протоколы — в [следующем уроке](#/l/iot-mqtt/http-или-mqtt).

## Сколько стоит радио

При передаче ESP32-S3 потребляет в пике до 340 мА, при приёме — около 90 мА (datasheet, 3,3 В). Отсюда два следствия.

Первое — питание. Слабый стабилизатор [[просаживается :: Не успевает отдать нужный ток, и напряжение падает ниже того, при котором чип работает.]] на пике, и чип перезагружается именно при подключении к Wi-Fi. В логе видно [[`Brownout detector was triggered` :: Чип заметил, что питание упало ниже порога, и сам себя сбросил, чтобы не выполнять команды с ошибками.]].

Второе — батарея. По умолчанию станция дремлет между [[маяками :: Beacon: короткий кадр, которым точка объявляет о себе. Обычно раз в 102,4 мс, в нём же сообщает, есть ли данные для спящих.]] точки доступа. Ощутимая экономия начинается с автоматического Light-sleep: Espressif приводит для разных интервалов маяков примерно 1–2,5 мА против 38–40 мА в обычном Modem-sleep. Прибор, который говорит раз в час, выгоднее уводить в Deep-sleep: единицы микроампер, но соединение каждый раз строится заново. Посчитайте свой случай:

:::widget battery
:::

## Откуда взять пароль

Имя сети и пароль не зашивают в прошивку: у каждого покупателя они свои. Обычный путь — первый запуск через приложение: телефон передаёт настройки по Bluetooth LE или через [[временную точку доступа :: Прибор сам становится Wi-Fi-сетью, телефон подключается к нему и открывает страницу настройки.]]. В ESP-IDF 6 для этого есть компонент `espressif/network_provisioning`. Открытая точка доступа с формой без защиты отдаст пароль любому, кто стоит рядом.

## Типичные ошибки

- **Конечное число попыток.** Так сделано в учебном примере Espressif. В изделии повторяйте всегда, увеличивая паузу.
- **Работа по событию CONNECTED.** IP ещё нет, `getaddrinfo` вернёт ошибку. Ждите `GOT_IP`.
- **Долгая работа в обработчике.** HTTP-запрос внутри него остановит обработку сетевых событий.
- **Старые сокеты после обрыва.** Закройте их и создайте заново.
- **Измерение без сети не делается.** Датчик должен мерить всегда. Связь — отдельная задача, буфер между ними.

:::task Датчик, который переживает роутер
Железо: ESP32-S3 и роутер либо телефон в режиме точки доступа. Без платы — Wokwi: сеть `Wokwi-GUEST` без пароля; для неё поставьте порог `WIFI_AUTH_OPEN`.
1. На Mac запустите `nc -lk 5000`, узнайте адрес командой `ipconfig getifaddr en0`.
2. Раз в 5 секунд отправляйте строку с номером и свободной памятью.
3. Выключите точку доступа на две минуты и включите снова.
4. Добавьте очередь на 32 показания: пока сети нет, копите, потом отправьте.
5. Оставьте на час и сравните свободную память в начале и в конце.
Готово, когда после возврата сети строки идут сами, а память не убывает от цикла к циклу. В Wokwi до `nc` на Mac без дополнительного шлюза не достучаться: возьмите публичный сервер.
:::

:::answer Что делать, когда очередь полна
Решение зависит от данных. Для температуры выбрасывайте самое старое: свежее важнее. Для событий «дверь открыта» терять нельзя, их пишут во Flash. Главное — выбрать явно и считать потери, чтобы увидеть их на сервере.
:::

## Проверьте себя

```quiz
[
{"q":"Пришло WIFI_EVENT_STA_CONNECTED, но запрос DNS не проходит. Почему?","options":["DHCP ещё не выдал адрес","Чип подключился к сети 5 ГГц","Обработчик событий не завершился"],"answer":0,"why":"Это событие означает только связь с точкой доступа. Адрес появится с IP_EVENT_STA_GOT_IP."},
{"q":"Плата перезагружается ровно в момент подключения к Wi-Fi, в логе Brownout. Где искать?","options":["В пароле сети","В размере стека задачи","В питании: пик тока радио просаживает напряжение"],"answer":2,"why":"При передаче ток доходит до сотен миллиампер. Проверьте источник, провод и конденсатор."},
{"q":"send() вернул 300 при длине данных 1000. Что это значит?","options":["Сервер отверг остаток","Стек принял 300 байт, остальное нужно отправить ещё раз","Соединение разорвано"],"answer":1,"why":"Частичная отправка — нормальный случай. Нужен цикл с оставшейся частью."},
{"q":"Зачем к паузе повтора добавлять случайное число?","options":["Чтобы радио выбрало другой канал","Чтобы затруднить подбор пароля","Чтобы много приборов не подключались одновременно"],"answer":2,"why":"После отключения света все стартуют вместе. Случайный сдвиг размазывает нагрузку."}
]
```

## Источники

- [Wi-Fi: сценарии станции](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-guides/wifi-driver/station-scenarios.html) — порядок событий и коды причин.
- [lwIP в ESP-IDF](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-guides/lwip.html) — сокеты и ограничения.
- [Сон и Wi-Fi](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-guides/low-power-mode/low-power-mode-wifi.html) — режимы и измеренные токи.
- [ESP32-S3 Datasheet](https://www.espressif.com/sites/default/files/documentation/esp32-s3_datasheet_en.pdf) — потребление радио, раздел 5.6.
- [Wokwi: Wi-Fi](https://docs.wokwi.com/guides/esp32-wifi) — сеть в симуляторе.
