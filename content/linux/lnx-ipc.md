---
id: lnx-ipc
title: Процессы, IPC, systemd и реальное время
minutes: 55
noterms: [PID]
skills: [linux, emblinux, c, rtos]
summary: Научитесь делить прибор на сервисы, следить за ними через watchdog и измерять, насколько Linux укладывается в срок.
---
Прибор стоит на крыше. Программа раз в месяц зависает, и кто-то едет туда нажать кнопку. На сервере вас спасли бы мониторинг и дежурный. Здесь система должна вылечить себя сама. Почти всё для этого уже есть в systemd, нужно только включить. Вторая половина урока — о том, чего Linux не обещает: ответить вовремя.

## Один процесс или несколько

Соблазн — сделать одну большую программу. Но если ошибка в разборе видео роняет заодно управление насосом, это плохая архитектура. Обычно делят по цене отказа:

- **сбор данных** — маленький, простой, с высоким приоритетом;
- **связь с облаком** — сеть, TLS, повторы, может падать;
- **интерфейс** — веб-сервер или экран;
- **обновление** — отдельные права на запись.

MMU изолирует процессы, а systemd перезапускает каждый отдельно. Цена — нужен способ общаться.

| Способ | Когда брать |
|---|---|
| Unix-сокет | по умолчанию: свои сервисы на одном приборе |
| D-Bus | общение с системными службами: сеть, Bluetooth, systemd |
| MQTT на localhost | много подписчиков, часть сообщений идёт в облако |
| Разделяемая память | видео и большие массивы, где копировать дорого |
| Файл | настройки; писать через временный файл и `rename` |

У Unix-сокетов есть режим `SOCK_SEQPACKET`: соединение как у TCP, но границы сообщений сохраняются. Склеивать и резать поток, как в [кадрах UART](#/l/bus-framing), не нужно. Ещё через Unix-сокет можно узнать PID и пользователя на другом конце (`SO_PEERCRED`) и передать открытый [[файловый дескриптор :: Номер, под которым процесс знает открытый файл, сокет или устройство. Получатель сможет работать с ним, даже если сам открыть не вправе.]].

Разделяемая память быстрая, но блокировки — ваша забота. Процесс может упасть, держа мьютекс. Для этого случая есть атрибут `PTHREAD_MUTEX_ROBUST`; без него второй процесс будет ждать вечно.

:::analogy
Это микросервисы в пределах одной платы: изоляция сбоев в обмен на протокол между частями. Аналогия ломается на масштабе. Второй экземпляр не поднять и нагрузку не раскидать: датчик один, памяти мало, а «соседняя нода» — это другая плата.
:::

## systemd как сторож

`Restart=always` спасает от падения. Но зависший процесс не падает, и systemd считает его живым. Нужен [watchdog](#/l/mcu-watchdog/где-кормить): программа регулярно сообщает «я работаю», а молчание считается сбоем.

```c
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <systemd/sd-daemon.h>
#include <unistd.h>

static volatile sig_atomic_t stop;
static void on_term(int sig) { (void)sig; stop = 1; }

static int read_sensor(void) { return 0; }  /* здесь ваш обмен по I²C */

int main(void)
{
    signal(SIGTERM, on_term);
    sd_notify(0, "READY=1");
    while (!stop) {
        if (read_sensor() == 0)
            sd_notify(0, "WATCHDOG=1");   /* только после удачной работы */
        else
            fprintf(stderr, "датчик не ответил\n");
        sleep(1);
    }
    sd_notify(0, "STOPPING=1");
    return 0;
}
```

Сборка: `gcc -Wall -Wextra notify.c -lsystemd -o sensord`, пакет `libsystemd-dev`. Главное здесь — место вызова. `WATCHDOG=1` отправляют только после удачной полезной работы. Если вынести его в отдельный поток, сторож будет следить за этим потоком, а не за программой.

Юнит:

```text
[Unit]
Description=Sensor daemon
StartLimitIntervalSec=0

[Service]
Type=notify
ExecStart=/usr/local/bin/sensord
WatchdogSec=10
Restart=always
RestartSec=2

DynamicUser=yes
SupplementaryGroups=i2c gpio
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
NoNewPrivileges=yes
MemoryMax=64M

[Install]
WantedBy=multi-user.target
```

- `Type=notify` — сервис считается запущенным после `READY=1`, а не сразу после старта процесса.
- `WatchdogSec=10` — десять секунд молчания, и процесс будет убит и перезапущен.
- `StartLimitIntervalSec=0` — не сдаваться после серии неудач. По умолчанию systemd прекращает попытки, а чинить на крыше некому.
- `DynamicUser` и строки ниже — минимум прав. Оценку даёт `systemd-analyze security sensord`.

На Raspberry Pi контроллер памяти cgroup может быть отключён параметром `cgroup_disable=memory`, тогда `MemoryMax` не подействует. Проверьте `/proc/cmdline`.

### Последний рубеж — аппаратный watchdog

Если зависло само ядро, systemd не поможет. У SoC есть аппаратный таймер, который сбросит плату, если его не обслуживать. systemd умеет делать это сам. Файл `/etc/systemd/system.conf.d/watchdog.conf`:

```text
[Manager]
RuntimeWatchdogSec=15
```

Получается цепочка: железо следит за systemd, systemd — за сервисами, сервисы — за датчиками.

<svg viewBox="0 0 600 150" role="img" aria-label="Аппаратный таймер ждёт сигнала от systemd 15 секунд, systemd ждёт сигнала от sensord 10 секунд, sensord раз в секунду опрашивает датчик" font-family="sans-serif" font-size="13" fill="currentColor">
<defs><marker id="wd-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs>
<rect x="5" y="36" width="128" height="50" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="69.0" y="57.0" text-anchor="middle">таймер SoC</text>
<text x="69.0" y="74.0" text-anchor="middle">15 с</text>
<rect x="183" y="36" width="104" height="50" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="235.0" y="57.0" text-anchor="middle">systemd</text>
<text x="235.0" y="74.0" text-anchor="middle">10 с</text>
<rect x="337" y="36" width="104" height="50" rx="6" fill="none" stroke="var(--accent)" stroke-width="2.5"/>
<text x="389.0" y="57.0" text-anchor="middle">sensord</text>
<text x="389.0" y="74.0" text-anchor="middle">цикл 1 с</text>
<rect x="491" y="36" width="104" height="50" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="543.0" y="57.0" text-anchor="middle">датчик</text>
<text x="543.0" y="74.0" text-anchor="middle">I²C</text>
<path d="M183 61H135" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#wd-a)"/>
<path d="M337 61H289" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#wd-a)"/>
<path d="M491 61H443" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#wd-a)"/>
<text x="210" y="24" text-anchor="middle">обслуживает</text>
<text x="362" y="24" text-anchor="middle">WATCHDOG=1</text>
<text x="490" y="24" text-anchor="middle">данные</text>
<text x="69" y="112" text-anchor="middle" fill="var(--muted)">молчание:</text>
<text x="69" y="130" text-anchor="middle" fill="var(--muted)">сброс платы</text>
<text x="235" y="112" text-anchor="middle" fill="var(--muted)">молчание:</text>
<text x="235" y="130" text-anchor="middle" fill="var(--muted)">перезапуск сервиса</text>
<text x="440" y="112" text-anchor="middle" fill="var(--muted)">датчик не ответил —</text>
<text x="440" y="130" text-anchor="middle" fill="var(--muted)">WATCHDOG=1 не шлём</text>
</svg>

:::warning
Перезапуск не должен быть опасным. Продумайте, что делают выходы, пока процесс перезапускается или плата грузится. Насос или нагреватель обязаны выключаться схемой или отдельным микроконтроллером, а не программой, которой в этот момент нет.
:::

## Что Linux не обещает

Планировщик старается быть справедливым, а не точным. Ваш поток может проснуться позже из-за другой задачи, прерывания, обращения к диску или подгрузки [[страницы памяти :: Кусок памяти, обычно 4 КБ. Код и данные ядро может подгрузить с диска в момент первого обращения.]]. В среднем задержка мала. Интересен худший случай: он и ломает управление. Подробнее о сроках и дрожании — в уроке про [реальное время](#/l/rtos-timing/откуда-джиттер).

Что можно сделать, по нарастающей:

1. **Приоритет реального времени.** Политика `SCHED_FIFO` с приоритетом 1–99 вытесняет обычные процессы. Поток работает, пока сам не уснёт или его не вытеснит более важный.
2. **Закрепить память.** `mlockall` запрещает выгрузку страниц. Память выделяют заранее, до цикла.
3. **Спать до абсолютного момента.** `clock_nanosleep` с `TIMER_ABSTIME`, иначе ошибка копится с каждым периодом.
4. **Выделить ядро процессора.** `CPUAffinity=` в юните и параметр ядра `isolcpus`.
5. **Ядро с PREEMPT_RT.** Обработчики прерываний становятся потоками, [[спинлоки :: Замок, который ждут в цикле, не засыпая. В обычном ядре, пока он взят, вытеснение на этом процессоре запрещено.]] ядра — вытесняемыми, с [наследованием приоритета](#/l/rtos-sync/инверсия-приоритетов). Для arm64 режим есть в основном ядре с версии 6.12.

:::more Почему ошибка копится со `sleep`, а с TIMER_ABSTIME нет?
`sleep(1)` отсчитывает секунду от момента вызова. Работа заняла 5 мс, пробуждение опоздало на 1 мс — и период стал 1,006 с. За час набежит больше 20 секунд.

С `TIMER_ABSTIME` вы называете не длительность, а время: «разбуди в 12:00:05». Следующий момент считают от предыдущего назначенного, а не от того, когда проснулись. Опоздание одного круга остаётся в нём и в следующий не переходит.
:::

PREEMPT_RT не ускоряет систему. Он уменьшает худшую задержку, часто ценой общей производительности. В Debian это пакет `linux-image-rt-arm64`, у Raspberry Pi — `linux-image-rpi-v8-rt`.

Измерим сами. Программа минуту просыпается каждую миллисекунду и считает опоздание:

```c
#define _GNU_SOURCE
#include <errno.h>
#include <sched.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <sys/mman.h>
#include <time.h>

#define PERIOD_NS 1000000L                /* 1 мс */

static int64_t ns(struct timespec t) { return t.tv_sec * 1000000000LL + t.tv_nsec; }

int main(int argc, char **argv)
{
    if (argc > 1 && strcmp(argv[1], "rt") == 0) {
        struct sched_param sp = { .sched_priority = 80 };
        if (sched_setscheduler(0, SCHED_FIFO, &sp) < 0) { perror("SCHED_FIFO"); return 1; }
        if (mlockall(MCL_CURRENT | MCL_FUTURE) < 0) { perror("mlockall"); return 1; }
    }
    struct timespec next, now;
    int64_t max = 0, sum = 0;
    clock_gettime(CLOCK_MONOTONIC, &next);
    for (int i = 0; i < 60000; i++) {     /* минута */
        next.tv_nsec += PERIOD_NS;
        if (next.tv_nsec >= 1000000000L) { next.tv_nsec -= 1000000000L; next.tv_sec++; }
        while (clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &next, NULL) == EINTR) { }
        clock_gettime(CLOCK_MONOTONIC, &now);
        int64_t late = ns(now) - ns(next);
        sum += late;
        if (late > max) max = late;
    }
    printf("среднее опоздание %lld мкс, худшее %lld мкс\n",
           (long long)(sum / 60000 / 1000), (long long)(max / 1000));
    return 0;
}
```

```bash
gcc -Wall -Wextra -O2 jitter.c -o jitter
./jitter                  # обычный планировщик
sudo ./jitter rt          # SCHED_FIFO и закреплённая память
```

Для серьёзных измерений берут `cyclictest` из пакета `rt-tests` и гоняют его часами под нагрузкой, например `stress-ng`. Замер на простаивающей плате ничего не доказывает.

:::note
Бесконечный цикл в потоке `SCHED_FIFO` способен занять ядро процессора целиком. По умолчанию Linux ограничивает такие потоки 95 % времени (`/proc/sys/kernel/sched_rt_runtime_us`), чтобы вы могли хотя бы зайти по SSH. Не отключайте этот предел при отладке.
:::

## Где проходит граница

Грубый ориентир, а не гарантия:

| Срок реакции | Чем решать |
|---|---|
| сотни миллисекунд | обычный сервис |
| единицы миллисекунд | `SCHED_FIFO`, закреплённая память, проверка под нагрузкой |
| сотни микросекунд | PREEMPT_RT, выделенное ядро, измерения на своём железе |
| десятки микросекунд и меньше | [микроконтроллер](#/l/lnx-overview) или аппаратный таймер |

## Типичные ошибки

- Кормить watchdog по таймеру, не проверяя, что работа сделана.
- Дать приоритет 99 всему подряд. Тогда приоритетов снова нет.
- Писать журнал в каждом цикле: запись в файл может ждать диск. Пусть критичный поток кладёт записи в очередь, а пишет другой.
- Заменять файл настроек записью поверх. При обрыве питания останется половина. Правильно: временный файл, `fsync`, `rename`.
- Делать периодический цикл через `sleep(1)`: период станет «секунда плюс время работы». В демоне выше это терпимо, в контуре управления — нет.

:::task Зависание, которое лечится само
Железо не нужно, подойдёт ВМ из урока [про платформы](#/l/lnx-overview).

1. Соберите `sensord`, поставьте юнит, запустите. Строку `SupplementaryGroups` уберите: таких групп в ВМ может не быть.
2. Заморозьте процесс: `sudo systemctl kill -s SIGSTOP sensord`.
3. Следите за `journalctl -fu sensord`.
4. Запустите `jitter` в двух режимах, сначала без нагрузки, затем с `stress-ng --cpu 4 --io 2` во втором окне. Запишите худшее опоздание.

Готово, когда сервис поднялся сам, а у вас есть таблица из четырёх чисел и объяснение, почему среднее ничего не решает.
:::

:::answer Что должно получиться
Примерно через десять секунд в журнале появится сообщение о таймауте watchdog, процесс завершат и запустят снова. Остановленный процесс может завершаться дольше: сначала systemd шлёт `SIGABRT`, потом `SIGKILL`. В `jitter` среднее обычно меняется мало, а худшее значение под нагрузкой у обычного режима вырастает заметно сильнее, чем у `rt`. В ВМ сами числа не показательны: под гостевым планировщиком работает ещё и планировщик macOS.
:::

```quiz
[
{"q":"Процесс завис в бесконечном ожидании. Поможет ли Restart=always?","options":["Да, systemd заметит, что процесс простаивает","Нет, процесс жив, нужен WatchdogSec","Да, но только от root"],"answer":1,"why":"Restart реагирует на завершение. Зависание обнаруживает только сторож, который ждёт регулярных сообщений."},
{"q":"Что даёт PREEMPT_RT?","options":["Ускоряет все программы","Заменяет микроконтроллер в любой задаче","Уменьшает худшую задержку"],"answer":2,"why":"Ядро становится почти полностью вытесняемым. Средняя производительность при этом может снизиться."},
{"q":"Почему в периодическом цикле спят до абсолютного времени?","options":["Ошибка периода не накапливается","Так меньше расход энергии","Относительный сон запрещён для SCHED_FIFO"],"answer":0,"why":"При относительном сне к каждому периоду прибавляются время вычислений и опоздание."},
{"q":"Где правильно вызывать WATCHDOG=1?","options":["В отдельном потоке по таймеру","После успешного полезного действия","Один раз при старте, сразу после READY=1"],"answer":1,"why":"Сигнал должен доказывать, что работа идёт. Отдельный поток будет бодро отвечать, даже если основной завис."}
]
```

## Источники

- [systemd: sd_notify](https://www.freedesktop.org/software/systemd/man/latest/sd_notify.html)
- [systemd: настройки аппаратного watchdog](https://www.freedesktop.org/software/systemd/man/latest/systemd-system.conf.html)
- [Linux: планирование процессов, sched(7)](https://man7.org/linux/man-pages/man7/sched.7.html)
- [Linux: Unix-сокеты, unix(7)](https://man7.org/linux/man-pages/man7/unix.7.html)
- [Ядро: как устроен PREEMPT_RT](https://docs.kernel.org/core-api/real-time/theory.html)
