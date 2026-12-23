---
id: lnx-userspace
title: GPIO, I²C, SPI из userspace
minutes: 55
skills: [linux, sbc, i2c, spi, sensors]
summary: Научитесь управлять выводами через libgpiod v2, читать датчик по I²C и обмениваться по SPI без своего драйвера.
---
На микроконтроллере вы писали прямо в регистры. В Linux обычный процесс к ним не пускают: железом владеет ядро. Взамен ядро даёт файлы устройств. Чтобы проверить датчик, часто хватает одной команды в терминале, а для прототипа — сотни строк на C или Python. Писать драйвер для этого не нужно.

## Файлы устройств

| Файл | Что даёт |
|---|---|
| `/dev/gpiochip0` | контроллер GPIO, линии по номерам |
| `/dev/i2c-1` | шина I²C, доступ к любому адресу |
| `/dev/spidev0.0` | шина SPI 0, chip select 0 |
| `/dev/serial0` | последовательный порт, на Raspberry Pi — ссылка на основной UART |

<svg viewBox="0 0 600 300" role="img" aria-label="Программа обращается к файлам /dev, ядро через свои драйверы работает с контроллерами GPIO, I2C и SPI, а те — с выводами" font-family="sans-serif" font-size="13" fill="currentColor">
<defs><marker id="us-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs>
<path d="M5 134H595M5 220H595" fill="none" stroke="var(--line)" stroke-width="2"/>
<text x="5" y="20" fill="var(--muted)">программа</text>
<text x="5" y="154" fill="var(--muted)">ядро</text>
<text x="5" y="240" fill="var(--muted)">железо</text>
<rect x="90" y="8" width="160" height="34" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="170.0" y="29.5" text-anchor="middle">libgpiod</text>
<rect x="90" y="78" width="160" height="34" rx="6" fill="var(--accent)" fill-opacity=".25" stroke="var(--accent)" stroke-width="1.5"/>
<text x="170.0" y="99.5" text-anchor="middle">/dev/gpiochip0</text>
<rect x="90" y="162" width="160" height="40" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="170.0" y="186.5" text-anchor="middle">драйвер GPIO</text>
<rect x="90" y="250" width="160" height="38" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="170.0" y="273.5" text-anchor="middle">GPIO17, GPIO27</text>
<path d="M170 42V76" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#us-a)"/>
<path d="M170 112V160" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#us-a)"/>
<path d="M170 202V248" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#us-a)"/>
<rect x="262" y="8" width="160" height="34" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="342.0" y="29.5" text-anchor="middle">ioctl(I2C_RDWR)</text>
<rect x="262" y="78" width="160" height="34" rx="6" fill="var(--accent)" fill-opacity=".25" stroke="var(--accent)" stroke-width="1.5"/>
<text x="342.0" y="99.5" text-anchor="middle">/dev/i2c-1</text>
<rect x="262" y="162" width="160" height="40" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="342.0" y="186.5" text-anchor="middle">драйвер шины I²C</text>
<rect x="262" y="250" width="160" height="38" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="342.0" y="273.5" text-anchor="middle">BME280, 0x76</text>
<path d="M342 42V76" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#us-a)"/>
<path d="M342 112V160" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#us-a)"/>
<path d="M342 202V248" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#us-a)"/>
<rect x="434" y="8" width="160" height="34" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="514.0" y="29.5" text-anchor="middle">ioctl(SPI_IOC_…)</text>
<rect x="434" y="78" width="160" height="34" rx="6" fill="var(--accent)" fill-opacity=".25" stroke="var(--accent)" stroke-width="1.5"/>
<text x="514.0" y="99.5" text-anchor="middle">/dev/spidev0.0</text>
<rect x="434" y="162" width="160" height="40" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="514.0" y="178.0" text-anchor="middle">spidev</text>
<text x="514.0" y="195.0" text-anchor="middle">и драйвер SPI</text>
<rect x="434" y="250" width="160" height="38" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="514.0" y="273.5" text-anchor="middle">MOSI — MISO</text>
<path d="M514 42V76" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#us-a)"/>
<path d="M514 112V160" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#us-a)"/>
<path d="M514 202V248" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#us-a)"/>
</svg>

Доступ решают обычные права и группы. На Raspberry Pi OS это `gpio`, `i2c`, `spi`, `dialout`. Запускать программу от root не нужно.

Шины по умолчанию выключены. В `/boot/firmware/config.txt` добавьте строки и перезагрузите плату:

```text
dtparam=i2c_arm=on
dtparam=spi=on
```

То же делает `sudo raspi-config` в разделе Interface Options.

## GPIO: только через gpiochip

Старые статьи учат писать номер в `/sys/class/gpio/export`. Этот интерфейс в ядре объявлен устаревшим и будет удалён. Новый код пользуется символьным устройством `/dev/gpiochipN`, а удобнее всего — библиотекой **libgpiod**. У неё две несовместимые ветки API. В Debian 13 стоит версия 2.2, примеры ниже для неё. Если в чужом коде встретился `gpiod_chip_get_line` — это версия 1, она не соберётся.

Начните с утилит:

```bash
sudo apt install gpiod
gpiodetect                       # какие есть контроллеры
gpioinfo GPIO17                  # кто занял линию и как настроил
gpioset -t500ms GPIO17=1         # мигать, пока не нажмёте Ctrl-C
gpiomon --bias=pull-up --debounce-period=10ms GPIO27
```

Утилиты понимают имена линий. Это надёжнее номеров: на Pi 4 контроллер называется `pinctrl-bcm2711`, на Pi 5 — `pinctrl-rp1`, потому что выводами заведует отдельная микросхема RP1. В старых инструкциях для Pi 5 встречается `gpiochip4`. На текущем ядре 40-контактный разъём — `gpiochip0`. Проверьте свой вывод `gpiodetect`.

Линию нужно **запросить**, и она принадлежит вам, пока жив процесс. Второй процесс получит `Device or resource busy`. После выхода состояние вывода не гарантируется, поэтому `gpioset` и держит процесс открытым.

:::analogy
Запрос линии похож на блокировку строки в базе: пока транзакция открыта, другой её не изменит, а при разрыве соединения блокировка снимается сама. Аналогия ломается на откате: при падении процесса вывод не возвращается в прежнее состояние. Безопасный уровень задают резистором [подтяжки](#/l/elec-divider), а не программой.
:::

:::warning
Только 3,3 В: контакты Raspberry Pi не выдерживают 5 В. Светодиод — всегда с резистором, 330 Ом подойдёт. Все GPIO вместе не должны отдавать больше 50 мА. Провода подключайте при выключенном питании.
:::

Светодиод на GPIO17 (контакт 11), второй конец через резистор на землю (контакт 9):

```c
#include <errno.h>
#include <gpiod.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

#define CHIP "/dev/gpiochip0"
#define LED  17u                          /* GPIO17, контакт 11 */

static struct gpiod_line_request *request_led(struct gpiod_chip *chip)
{
    struct gpiod_line_request *req = NULL;
    struct gpiod_line_settings *ls = gpiod_line_settings_new();
    struct gpiod_line_config *lc = gpiod_line_config_new();
    struct gpiod_request_config *rc = gpiod_request_config_new();
    unsigned int offset = LED;

    if (ls && lc && rc) {
        gpiod_line_settings_set_direction(ls, GPIOD_LINE_DIRECTION_OUTPUT);
        gpiod_line_settings_set_output_value(ls, GPIOD_LINE_VALUE_INACTIVE);
        gpiod_request_config_set_consumer(rc, "academy-blink");
        if (gpiod_line_config_add_line_settings(lc, &offset, 1, ls) == 0)
            req = gpiod_chip_request_lines(chip, rc, lc);
    }
    gpiod_request_config_free(rc);        /* NULL допустим */
    gpiod_line_config_free(lc);
    gpiod_line_settings_free(ls);
    return req;
}

int main(void)
{
    struct gpiod_chip *chip = gpiod_chip_open(CHIP);
    if (!chip) {
        fprintf(stderr, "open %s: %s\n", CHIP, strerror(errno));
        return 1;
    }
    struct gpiod_line_request *led = request_led(chip);
    if (!led) {
        fprintf(stderr, "request GPIO%u: %s\n", LED, strerror(errno));
        gpiod_chip_close(chip);
        return 1;
    }
    for (int i = 0; i < 20; i++) {
        gpiod_line_request_set_value(led, LED, i % 2 ? GPIOD_LINE_VALUE_INACTIVE
                                                     : GPIOD_LINE_VALUE_ACTIVE);
        usleep(250 * 1000);
    }
    gpiod_line_request_release(led);
    gpiod_chip_close(chip);
    return 0;
}
```

```bash
sudo apt install build-essential libgpiod-dev
gcc -Wall -Wextra -O2 blink.c -lgpiod -o blink && ./blink
```

Порядок всегда один: открыть чип, описать настройки, запросить линии, работать, освободить. `ACTIVE` и `INACTIVE` — логические значения. Если нагрузка включается нулём, добавьте `gpiod_line_settings_set_active_low`, и остальной код не изменится.

## Кнопка без опроса

Ядро само ловит [[фронты :: Моменты перехода уровня: из 0 в 1 — нарастающий, из 1 в 0 — спадающий.]] и ставит им метку времени. Дескриптор запроса можно отдать в `poll` или [[`epoll` :: Системный вызов «разбуди, когда на одном из этих дескрипторов что-то произойдёт». На нём работают nginx и Node.js.]], как сокет:

```c
#include <errno.h>
#include <gpiod.h>
#include <poll.h>
#include <stdio.h>
#include <string.h>

int main(void)
{
    const unsigned int offset = 27;       /* GPIO27, кнопка на землю */
    struct gpiod_chip *chip = gpiod_chip_open("/dev/gpiochip0");
    struct gpiod_line_settings *ls = gpiod_line_settings_new();
    struct gpiod_line_config *lc = gpiod_line_config_new();
    struct gpiod_edge_event_buffer *buf = gpiod_edge_event_buffer_new(16);
    if (!chip || !ls || !lc || !buf) { perror("init"); return 1; }

    gpiod_line_settings_set_direction(ls, GPIOD_LINE_DIRECTION_INPUT);
    gpiod_line_settings_set_bias(ls, GPIOD_LINE_BIAS_PULL_UP);
    gpiod_line_settings_set_active_low(ls, true);
    gpiod_line_settings_set_edge_detection(ls, GPIOD_LINE_EDGE_BOTH);
    gpiod_line_settings_set_debounce_period_us(ls, 10 * 1000);
    gpiod_line_config_add_line_settings(lc, &offset, 1, ls);

    struct gpiod_line_request *req = gpiod_chip_request_lines(chip, NULL, lc);
    if (!req) { perror("request"); return 1; }

    struct pollfd pfd = { .fd = gpiod_line_request_get_fd(req), .events = POLLIN };
    while (poll(&pfd, 1, -1) > 0) {
        int n = gpiod_line_request_read_edge_events(req, buf, 16);
        for (int i = 0; i < n; i++) {
            struct gpiod_edge_event *e = gpiod_edge_event_buffer_get_event(buf, (unsigned long)i);
            int down = gpiod_edge_event_get_event_type(e) == GPIOD_EDGE_EVENT_RISING_EDGE;
            printf("%s, %llu нс\n", down ? "нажата" : "отпущена",
                   (unsigned long long)gpiod_edge_event_get_timestamp_ns(e));
        }
    }
    return 0;                             /* линии освободит ядро */
}
```

Кнопка замыкает вывод на землю, поэтому линия объявлена `active_low`. Тогда `RISING_EDGE` означает переход из неактивного в активное, то есть нажатие. Дребезг убирает `debounce_period`.

Метка времени ставится в обработчике прерывания, поэтому она точнее момента, когда проснётся ваш процесс. Для импульсов короче десятков микросекунд способ всё равно не годится: события начнут теряться. Для них есть [таймеры микроконтроллера](#/l/mcu-pwm).

## I²C: сначала найти, потом читать

Подключите BME280: SDA — контакт 3 (GPIO2), SCL — контакт 5 (GPIO3), питание 3,3 В, земля. Подтяжки на этих двух линиях на плате уже есть.

```bash
sudo apt install i2c-tools
i2cdetect -y 1          # таблица адресов, ждём 76 или 77
i2cget -y 1 0x76 0xD0   # регистр chip id, у BME280 это 0x60
```

`UU` вместо адреса — устройство занято драйвером ядра. Не обходите это ключом `-f`: два хозяина у одной микросхемы дают ошибки, которые трудно повторить.

:::warning
`i2cdetect`, а тем более `i2cset`, запускайте только на шине, где вы знаете все устройства. На других шинах платы могут сидеть микросхемы питания и EEPROM. Случайная запись способна испортить настройки платы.
:::

Чтение регистра — это запись номера и чтение ответа без отпускания шины (повторный старт). Два отдельных вызова `write()` и `read()` поставят между ними [[STOP :: Конец передачи на I²C: шина свободна, и другой ведущий может вклиниться.]]. Многие датчики это терпят, но не все. Точный способ — `I2C_RDWR`:

```c
#include <fcntl.h>
#include <linux/i2c-dev.h>
#include <linux/i2c.h>
#include <stdint.h>
#include <stdio.h>
#include <sys/ioctl.h>
#include <unistd.h>

/* Записать номер регистра и, не отпуская шину, прочитать len байт. */
static int reg_read(int fd, uint8_t addr, uint8_t reg, uint8_t *buf, uint16_t len)
{
    struct i2c_msg msgs[2] = {
        { .addr = addr, .flags = 0,        .len = 1,   .buf = &reg },
        { .addr = addr, .flags = I2C_M_RD, .len = len, .buf = buf  },
    };
    struct i2c_rdwr_ioctl_data xfer = { .msgs = msgs, .nmsgs = 2 };
    return ioctl(fd, I2C_RDWR, &xfer) == 2 ? 0 : -1;
}

int main(void)
{
    int fd = open("/dev/i2c-1", O_RDWR | O_CLOEXEC);
    if (fd < 0) { perror("/dev/i2c-1"); return 1; }

    uint8_t id = 0;
    if (reg_read(fd, 0x76, 0xD0, &id, 1) < 0) { perror("i2c"); return 1; }
    printf("chip id = 0x%02X%s\n", id, id == 0x60 ? " (BME280)" : "");
    close(fd);
    return 0;
}
```

Дальше работает всё из уроков про [I²C](#/l/bus-i2c/транзакция) и [драйвер по datasheet](#/l/bus-driver): калибровочные коэффициенты, порядок байтов, компенсация. Меняется только функция обмена.

## SPI: петля для проверки

У SPI нет подтверждений: обмен с пустым местом закончится «успешно». Поэтому сначала проверяют саму шину. Соедините MOSI (контакт 19) и MISO (контакт 21) одним проводом:

```c
#include <fcntl.h>
#include <linux/spi/spidev.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <sys/ioctl.h>
#include <unistd.h>

int main(void)
{
    int fd = open("/dev/spidev0.0", O_RDWR | O_CLOEXEC);
    if (fd < 0) { perror("/dev/spidev0.0"); return 1; }

    uint32_t mode = SPI_MODE_0, hz = 1000000;
    if (ioctl(fd, SPI_IOC_WR_MODE32, &mode) < 0 ||
        ioctl(fd, SPI_IOC_WR_MAX_SPEED_HZ, &hz) < 0) { perror("setup"); return 1; }

    uint8_t tx[4] = { 0xDE, 0xAD, 0xBE, 0xEF }, rx[4] = { 0 };
    struct spi_ioc_transfer t = {
        .tx_buf = (uintptr_t)tx,          /* указатели передаются как __u64 */
        .rx_buf = (uintptr_t)rx,
        .len = sizeof tx,
    };
    if (ioctl(fd, SPI_IOC_MESSAGE(1), &t) < 0) { perror("xfer"); return 1; }
    puts(memcmp(tx, rx, sizeof tx) ? "данные не совпали" : "петля работает");
    close(fd);
    return 0;
}
```

Имя `spidevB.C` — это шина и chip select. Скорость в коде — верхняя граница, контроллер выберет ближайшую доступную не выше неё. Размер одного обмена ограничен, по умолчанию 4096 байтами; предел меняют параметром `bufsiz` модуля spidev.

## Когда пора писать драйвер

Доступ из userspace удобен, пока верно всё сразу: устройством пользуется одна программа, задержка в миллисекунды не мешает, прерываний мало. Прежде чем писать своё, поищите готовый драйвер ядра. Для BME280 он есть: одна строка `dtoverlay=i2c-sensor,bme280` в `config.txt` — и измерения появляются файлами в `/sys/bus/iio/devices/`. Как это устроено, расскажут уроки про [Device Tree](#/l/lnx-devicetree/почему-датчик-не-появился) и [драйвер](#/l/lnx-driver).

## Типичные ошибки

- Путать номер контакта на разъёме и номер GPIO. Контакт 11 — это GPIO17. Команда `pinout` рисует схему в терминале.
- Не проверять результат [[`ioctl` :: Системный вызов для команд устройству, которые не укладываются в «прочитать» и «записать».]]. Нет датчика — будет `Remote I/O error`, и это нормальный, полезный ответ.
- Менять уровень программой для точных импульсов: планировщик в любой момент отдаст процессор другому.
- Считать, что после выхода программы вывод останется как был.

:::task Кнопка управляет светодиодом
Нужно железо: Raspberry Pi, светодиод, резистор 330 Ом, кнопка. Без платы выполните задание из урока про [Buildroot](#/l/lnx-buildroot), там GPIO виртуальные.

1. Соберите `blink.c` и `button.c`, запустите по отдельности.
2. Объедините: нажатие переключает светодиод.
3. Не отпуская программу, выполните во втором терминале `gpioinfo GPIO17` и `gpioset GPIO17=1`.

Готово, когда одно нажатие даёт ровно одно переключение, а второй терминал сообщает, что линия занята.
:::

:::answer Подсказка
Нужны два запроса: один на GPIO17 как выход, второй на GPIO27 как вход. В цикле обрабатывайте только `GPIOD_EDGE_EVENT_RISING_EDGE`, храните текущее значение в переменной и передавайте его в `gpiod_line_request_set_value`.
:::

```quiz
[
{"q":"Почему не стоит писать новый код через /sys/class/gpio?","options":["Интерфейс устарел, его заменил /dev/gpiochipN","Он работает только на Pi 3","Он работает только с правами root и на одном ядре"],"answer":0,"why":"Документация ядра прямо называет sysfs GPIO устаревшим и предлагает символьное устройство."},
{"q":"Обмен по SPI вернул успех, но датчик не подключён. Как так?","options":["Ядро подставило данные из кэша прошлого обмена","Это ошибка драйвера spidev","В SPI нет подтверждения приёма"],"answer":2,"why":"Ведущий просто тактирует линию и записывает то, что видит на MISO. Поэтому читают регистр с известным значением."},
{"q":"i2cdetect показывает UU на адресе 0x76. Что это значит?","options":["Датчик сломан","Адресом уже владеет драйвер ядра","На шине два устройства с одинаковым адресом","Нет подтяжек"],"answer":1,"why":"UU — адрес пропущен при опросе, потому что занят драйвером. Читайте данные через него."},
{"q":"Программа включила реле и упала. В каком состоянии вывод?","options":["Всегда во включённом, ядро хранит последнее значение","Гарантии нет, безопасный уровень задаёт схема","Всегда в выключенном"],"answer":1,"why":"Линия освобождается вместе с процессом. Полагаться можно только на внешнюю подтяжку."}
]
```

## Источники

- [libgpiod: утилиты командной строки](https://libgpiod.readthedocs.io/en/master/gpio_tools.html)
- [Ядро: GPIO через символьное устройство](https://docs.kernel.org/userspace-api/gpio/chardev.html)
- [Ядро: устаревший sysfs-интерфейс GPIO](https://docs.kernel.org/userspace-api/gpio/sysfs.html)
- [Ядро: I²C из userspace](https://docs.kernel.org/i2c/dev-interface.html)
- [Ядро: spidev](https://docs.kernel.org/spi/spidev.html)
- [Raspberry Pi: разъём GPIO и пределы тока](https://www.raspberrypi.com/documentation/computers/raspberry-pi.html)
