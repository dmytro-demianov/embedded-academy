---
id: iot-esp-idf
title: ESP32 и ESP-IDF
minutes: 45
skills: [esp32, freertos, c, cmake, wifi]
noterms: [Stack]
summary: Соберёте проект на ESP-IDF, поймёте его устройство и прочитаете лог загрузки ESP32-S3.
---
Датчику нужен Wi-Fi. К STM32F446 придётся добавить радиомодуль, драйвер, сетевой стек и TLS. У ESP32-S3 радио и всё остальное уже в одном корпусе, а производитель даёт готовый набор компонентов. Поэтому в вакансиях про IoT рядом с STM32 часто стоит ESP32.

Плата за удобство — другой стиль работы. На STM32 вы управляете регистрами почти напрямую. Здесь между вами и железом фреймворк с операционной системой, сборщиком и менеджером пакетов. Для бэкендера это знакомая территория.

## Что внутри ESP32-S3

| | STM32F446RE | ESP32-S3 |
|---|---|---|
| Ядро | Cortex-M4F, до 180 МГц | два Xtensa LX7, до 240 МГц |
| SRAM | 128 КБ | 512 КБ и 16 КБ в RTC |
| Flash | 512 КБ внутри чипа | отдельная микросхема, на SPI |
| Радио | нет | Wi-Fi 2,4 ГГц и Bluetooth LE |
| Обычный стиль | HAL, регистры, RTOS по желанию | ESP-IDF поверх FreeRTOS |

[[Bluetooth Classic :: Старая ветка Bluetooth: наушники, колонки, последовательный порт. LE — отдельный протокол для коротких экономных обменов.]] у S3 нет, только LE. Программа лежит во внешней Flash и исполняется через кеш. Поэтому код, который должен работать, пока Flash занята записью, помечают [[`IRAM_ATTR` :: Макрос перед функцией: просит компоновщик положить её в RAM, а не во Flash.]]: он будет лежать в SRAM.

Arduino для ESP32 построен поверх ESP-IDF. Для пробы он быстрее. Для работы нужен сам ESP-IDF: настройки, разметка Flash, обновления и защита устроены на его уровне.

Почти любую цифровую функцию (UART, I²C, SPI, CAN) у ESP32-S3 можно вывести на любой свободный GPIO. Свободны не все: часть занята памятью, USB и режимами запуска. Перед тем как вести провод, найдите вывод на карте.

:::widget pins-esp32
:::

## Установка на Mac

На декабрь 2026 года стабильная версия — v6.1.1. С шестой версии ставить рекомендуют через EIM (ESP-IDF Installation Manager):

```bash
brew install libgcrypt glib pixman sdl2 libslirp dfu-util cmake python
brew tap espressif/eim
brew install eim
eim install
```

В конце EIM напечатает команду вида `source ".../activate_idf_v….sh"`. Выполняйте её в каждом новом терминале: она добавит `idf.py` и компилятор в `PATH`. Это похоже на `venv` в Python.

:::warning
В сети много примеров для версий 4 и 5. В шестой удалён старый драйвер ADC (`driver/adc.h`), а MQTT и cJSON вынесены в отдельные компоненты. Старый I²C (`driver/i2c.h`) ещё есть, но помечен к удалению. Открывайте документацию для своей версии: она выбирается вверху страницы.
:::

## Проект

Начните с готового примера:

```bash
mkdir -p ~/esp && cd ~/esp
cp -r $IDF_PATH/examples/get-started/hello_world .
cd hello_world
idf.py set-target esp32s3
idf.py build
idf.py -p /dev/cu.usbmodem1101 flash monitor
```

Имя порта у вас будет другим: `ls /dev/cu.*` до и после подключения платы. Выход из монитора — `Ctrl+]`. Путь к проекту не должен содержать пробелов.

```text
hello_world/
├── CMakeLists.txt        корень сборки
├── sdkconfig             все настройки, создаётся сборкой
├── sdkconfig.defaults    ваши отличия от умолчаний, если создадите
└── main/
    ├── CMakeLists.txt    исходники и зависимости
    ├── idf_component.yml внешние пакеты, если нужны
    └── hello_world_main.c
```

:::analogy
`idf_component.yml` — это `composer.json`, `managed_components/` — `vendor/`, `dependencies.lock` — `composer.lock`, а `idf.py add-dependency` — `composer require`. Ломается аналогия на настройках: `sdkconfig` похож на `.env`, но читается при компиляции. Поменяли значение — пересобираете и прошиваете.
:::

Настройки меняют через `idf.py menuconfig`. В git кладите `sdkconfig.defaults` с короткими осознанными отличиями. Полный `sdkconfig` — это тысячи строк, в которых ваш выбор не виден.

## Первая своя программа

`main/CMakeLists.txt`:

```cmake
idf_component_register(SRCS "app_main.c"
                       PRIV_REQUIRES esp_driver_gpio
                       INCLUDE_DIRS ".")
```

`main/app_main.c`: кнопка BOOT на плате подключена к GPIO0 и замыкает его на землю.

```c
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "driver/gpio.h"
#include "esp_log.h"
#include "esp_system.h"

static const char *TAG = "app";
#define BTN GPIO_NUM_0

static void button_task(void *arg)
{
    int prev = 1;
    for (;;) {
        int now = gpio_get_level(BTN);
        if (prev == 1 && now == 0) {
            ESP_LOGI(TAG, "нажата, свободно %u байт кучи",
                     (unsigned)esp_get_free_heap_size());
        }
        prev = now;
        vTaskDelay(pdMS_TO_TICKS(20));
    }
}

void app_main(void)
{
    const gpio_config_t io = {
        .pin_bit_mask = 1ULL << BTN,
        .mode = GPIO_MODE_INPUT,
        .pull_up_en = GPIO_PULLUP_ENABLE,
    };
    ESP_ERROR_CHECK(gpio_config(&io));

    BaseType_t ok = xTaskCreate(button_task, "button", 4096, NULL, 5, NULL);
    configASSERT(ok == pdPASS);
}
```

Код сверен с документацией v6.1.1, но не собирался и на плате не запускался.

Что здесь отличается от STM32:

- **Нет `main()`.** ESP-IDF сам запускает FreeRTOS и вызывает [[`app_main()` :: Ваша точка входа. Планировщик к этому моменту уже работает, поэтому `vTaskStartScheduler()` вызывать не надо.]] из отдельной задачи. Из неё можно выйти: остальные задачи продолжат работу.
- **Стек задачи задаётся в байтах.** В обычном FreeRTOS — в словах. 4096 здесь — это 4 КБ, а не 16.
- **Ошибки — это `esp_err_t`.** `ESP_ERROR_CHECK` при ошибке печатает место и перезапускает чип. Он хорош для настройки при старте. Для сети не годится: обрыв связи не повод для перезагрузки.
- **Лог с уровнями и тегами.** `ESP_LOGI`, `ESP_LOGW`, `ESP_LOGE`; уровень можно менять отдельно для тега через `esp_log_level_set`.

:::more Почему короткая пауза может исчезнуть?
`pdMS_TO_TICKS` переводит миллисекунды в тики целочисленным делением. При тике 100 Гц один тик — 10 мс, и `15 × 100 / 1000 = 1,5` округляется вниз до 1 тика.

Хуже с маленькими числами: 5 мс дадут 0 тиков, то есть никакой паузы. Цикл с такой «задержкой» не отдаст процессор и разбудит сторожа. Нужен мелкий шаг — поднимите `CONFIG_FREERTOS_HZ` до 1000.
:::

О задачах подробнее — в [уроке про планировщик](#/l/rtos-tasks/правило-планировщика).

## Разметка Flash и загрузка

Одна микросхема Flash делится на разделы. Таблицу описывает CSV:

```text
# Name,   Type, SubType, Offset, Size
nvs,      data, nvs,     ,       0x6000
phy_init, data, phy,     ,       0x1000
factory,  app,  factory, ,       1M
```

`nvs` — хранилище «ключ — значение»: там живут настройки, включая пароль Wi-Fi. Сама таблица по умолчанию лежит по адресу `0x8000`. Раздел приложения [[выравнивают на 64 КБ :: Начальный адрес делится на 65 536. Чип отображает Flash в память страницами такого размера.]]. Для [обновления по воздуху](#/l/iot-ota/схема-a-b) понадобятся два раздела приложения.

<svg viewBox="0 0 680 130" role="img" aria-label="Порядок загрузки ESP32-S3: ROM, загрузчик второй ступени, приложение, FreeRTOS, app_main" font-family="sans-serif" font-size="13" fill="currentColor">
<g fill="none" stroke="currentColor" stroke-width="1.5"><rect x="6" y="30" width="110" height="50"/><rect x="146" y="30" width="140" height="50"/><rect x="316" y="30" width="150" height="50"/></g>
<rect x="496" y="30" width="176" height="50" fill="none" stroke="var(--accent)" stroke-width="2.5"/>
<g stroke="currentColor" stroke-width="1.5"><path d="M116 55H144M286 55H314M466 55H494"/></g>
<g text-anchor="middle"><text x="61" y="59">код в ROM</text><text x="216" y="51">загрузчик</text><text x="216" y="69">второй ступени</text><text x="391" y="51">таблица разделов,</text><text x="391" y="69">выбор приложения</text><text x="584" y="51">FreeRTOS</text><text x="584" y="69">и app_main()</text></g>
<g text-anchor="middle" fill="var(--muted)"><text x="61" y="102">в кристалле</text><text x="216" y="102">Flash 0x0</text><text x="391" y="102">Flash 0x8000</text><text x="584" y="102">Flash 0x10000</text></g>
</svg>

`idf.py flash` пишет все три части. По логу монитора видно, на какой из них всё остановилось. Строка `rst:0x…` в начале называет причину сброса, `boot:0x…` — режим загрузки.

При падении монитор сам переводит адреса из стека вызовов в имена файлов и строки. Для этого он берёт ELF из `build/`, поэтому ELF от выпущенной прошивки нужно хранить.

## Типичные ошибки

- **Порт не появился.** Проверьте кабель: часть кабелей только заряжает. У платы два разъёма: через мост USB-UART и прямой USB чипа.
- **Прошивка не начинается.** Удерживая BOOT, нажмите RESET, отпустите обе кнопки и повторите команду.
- **Task watchdog got triggered.** Задача крутит цикл без `vTaskDelay` или ожидания и не отдаёт ядро [[задаче простоя :: Idle: служебная задача с низшим приоритетом. Если ей долго не достаётся процессор, срабатывает сторож.]].
- **Сборка не находит заголовок.** Компонент не назван в `PRIV_REQUIRES`.
- **Мигание не работает на GPIO, который был в чужом примере.** На DevKitC-1 установлен [[адресуемый :: WS2812: цвет передают ему цифровым кодом по одному проводу с точными выдержками.]] RGB-светодиод: ему нужны данные, а не уровень. У ревизии 1.1 он на GPIO38, у 1.0 — на GPIO48.

:::task Проект с настройкой
Железо: ESP32-S3 DevKitC-1. Без платы — симулятор Wokwi: он умеет запускать собранный файл прошивки.
1. Соберите `hello_world`, найдите в логе размер Flash и адрес приложения.
2. Замените код программой с кнопкой.
3. Создайте `main/Kconfig.projbuild` с числовой настройкой `APP_POLL_MS`, по умолчанию 20. Подставьте `CONFIG_APP_POLL_MS` в код.
4. Поменяйте значение в `menuconfig`, прошейте.
5. Выполните `idf.py size` и запишите размер прошивки и статической памяти.
Готово, когда период опроса меняется без правки C-файла, а вы можете назвать адрес каждой из трёх частей прошивки.
:::

:::answer Показать Kconfig
```text
menu "Приложение"
    config APP_POLL_MS
        int "Период опроса кнопки, мс"
        range 10 1000
        default 20
endmenu
```
В коде: `vTaskDelay(pdMS_TO_TICKS(CONFIG_APP_POLL_MS));`. При частоте тика 100 Гц шаг задержки — 10 мс, поэтому 15 мс превратятся в 10.
:::

## Проверьте себя

```quiz
[
{"q":"Вы создали задачу со стеком 1024, как в проекте на STM32, и она падает с переполнением. Почему?","options":["ESP-IDF запрещает стеки меньше 8 КБ","Здесь размер считается в байтах, а не в словах","Второе ядро забрало половину стека"],"answer":1,"why":"В обычном FreeRTOS 1024 — это слова, то есть 4096 байт. В ESP-IDF — ровно 1024 байта."},
{"q":"Что произойдёт, когда app_main() дойдёт до конца?","options":["Созданные задачи продолжат работать","Чип перезагрузится","Планировщик остановится"],"answer":0,"why":"app_main выполняется в обычной задаче. Она завершится, остальные останутся."},
{"q":"Почему ESP_ERROR_CHECK плохо подходит для отправки данных на сервер?","options":["Он не работает с сетевыми функциями","Он скрывает код ошибки","Обычный обрыв связи приведёт к перезапуску устройства"],"answer":2,"why":"Макрос останавливает программу. Сетевые сбои — норма, их нужно обрабатывать повтором."},
{"q":"Коллега склонировал проект, и у него другие настройки. Что вы, скорее всего, забыли?","options":["Закоммитить папку build","Перенести отличия в sdkconfig.defaults","Передать ему файл ELF"],"answer":1,"why":"sdkconfig создаётся при сборке. Осознанные отличия нужно хранить в sdkconfig.defaults."}
]
```

## Источники

- [ESP-IDF: Get Started для ESP32-S3](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/get-started/index.html) — установка и первый проект.
- [Partition Tables](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-guides/partition-tables.html) — разметка Flash.
- [Переход с 5.5 на 6.0](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/migration-guides/release-6.x/6.0/index.html) — что удалено.
- [ESP32-S3-DevKitC-1 v1.1](https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/user_guide_v1.1.html) — выводы и варианты платы.
- [ESP32-S3 Datasheet](https://www.espressif.com/sites/default/files/documentation/esp32-s3_datasheet_en.pdf) — память, радио, потребление.
- [Wokwi: ESP32](https://docs.wokwi.com/guides/esp32) — что симулятор умеет.
