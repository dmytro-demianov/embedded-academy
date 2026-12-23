---
id: lnx-cross
title: Кросс-компиляция и sysroot
minutes: 45
skills: [gcc, cmake, emblinux, docker]
summary: Научитесь собирать программы на Mac под другую плату, понимать sysroot и чинить ошибки с чужими библиотеками.
---
Собирать прямо на Raspberry Pi можно, пока программа маленькая. Большой проект на плате собирается долго, а у серийного прибора компилятора просто нет: диск мал, лишнее убрано. Поэтому программу собирают на сильной машине, а запускают на слабой. Это и есть кросс-компиляция. Для микроконтроллера вы так делали с первого дня, просто там не было операционной системы и её библиотек.

## Три слова: build, host, target

- **build** — где идёт сборка;
- **host** — где будет работать результат;
- **target** — для чего генерирует код сам результат. Важно, только когда собирают компилятор.

Для обычной программы хватает первых двух. В CMake и Yocto словом target часто называют именно плату, поэтому смотрите на контекст.

## Имя тулчейна — это описание системы

Тулчейн — компилятор, ассемблер, линкер и библиотека C. Имя раскладывается на части:

| Префикс | Для чего |
|---|---|
| `aarch64-linux-gnu-` | 64-битный ARM, Linux, glibc |
| `arm-linux-gnueabihf-` | 32-битный ARM, Linux, glibc, числа с плавающей точкой в регистрах FPU |
| `aarch64-buildroot-linux-musl-` | 64-битный ARM, Linux, библиотека musl |
| `arm-none-eabi-` | 32-битный ARM без операционной системы |

Последний вы использовали для STM32. Он не соберёт программу для Linux: у него нет ни [[системных вызовов :: Запрос программы к ядру: открыть файл, отправить данные. Без ОС обращаться не к кому.]], ни нужной [[libc :: Стандартная библиотека C: `printf`, `malloc`, обёртки над системными вызовами. glibc и musl — две её реализации.]]. Обратное тоже верно.

## Что такое sysroot

Компилятору нужны две вещи от чужой системы: заголовки и библиотеки. Sysroot — папка, которая притворяется корнем платы: внутри `usr/include`, `usr/lib`. С ключом `--sysroot=/path` GCC ищет `/usr/include` не на вашей машине, а в этой папке.

<svg viewBox="0 0 700 74" role="img" aria-label="Сборка с sysroot: исходники, кросс-компилятор, sysroot, программа для платы" font-family="sans-serif" font-size="13" fill="currentColor">
<rect x="5.0" y="8" width="156.0" height="56" rx="6" fill="none" stroke="var(--accent)" stroke-width="1.5"/>
<text x="83.0" y="32" text-anchor="middle">Исходники</text>
<text x="83.0" y="51" text-anchor="middle" font-size="12" fill="var(--muted)">ваш код</text>
<path d="M164.0 36h14m-5 -4l5 4l-5 4" fill="none" stroke="var(--muted)" stroke-width="1.5"/>
<rect x="183.0" y="8" width="156.0" height="56" rx="6" fill="none" stroke="var(--line)" stroke-width="1.5"/>
<text x="261.0" y="32" text-anchor="middle">Кросс-GCC</text>
<text x="261.0" y="51" text-anchor="middle" font-size="12" fill="var(--muted)">запущен у вас</text>
<path d="M342.0 36h14m-5 -4l5 4l-5 4" fill="none" stroke="var(--muted)" stroke-width="1.5"/>
<rect x="361.0" y="8" width="156.0" height="56" rx="6" fill="none" stroke="var(--line)" stroke-width="1.5"/>
<text x="439.0" y="32" text-anchor="middle">Sysroot</text>
<text x="439.0" y="51" text-anchor="middle" font-size="12" fill="var(--muted)">файлы платы</text>
<path d="M520.0 36h14m-5 -4l5 4l-5 4" fill="none" stroke="var(--muted)" stroke-width="1.5"/>
<rect x="539.0" y="8" width="156.0" height="56" rx="6" fill="none" stroke="var(--line)" stroke-width="1.5"/>
<text x="617.0" y="32" text-anchor="middle">ELF для платы</text>
<text x="617.0" y="51" text-anchor="middle" font-size="12" fill="var(--muted)">scp и запуск</text>
</svg>

Sysroot берут из трёх мест:

1. из SDK, который собрал [Buildroot](#/l/lnx-buildroot) или [Yocto](#/l/lnx-yocto), — лучший путь для изделия;
2. из пакетов дистрибутива для чужой архитектуры;
3. копированием с живой платы через `rsync` — годится для опытов.

:::analogy
Sysroot похож на `composer.lock` вместе с папкой `vendor` той машины, куда вы выкладываете: собираете против тех же версий, что будут в бою. Аналогия ломается в момент ошибки. PHP упадёт на отсутствующем методе с понятным текстом, а программа на C с чужой раскладкой структуры может молча портить память.
:::

## Подвох Apple Silicon

Mac с процессором M и Raspberry Pi OS 64-bit — обе системы arm64. Но программа macOS на плате не запустится: формат файла Mach-O вместо ELF, другие системные вызовы и библиотеки. Зато в контейнере Linux на вашем Mac обычный `gcc` уже выдаёт код для 64-битной платы:

```bash
docker run --rm -it -v "$PWD":/src -w /src debian:trixie bash
apt-get update && apt-get install -y build-essential file libgpiod-dev
gcc -Wall -Wextra -O2 blink.c -lgpiod -o blink
file blink
```

Формально это не кросс-компиляция: архитектуры совпали. Но мысль та же: собираем в окружении, равном окружению платы. Debian в контейнере и на плате должен быть одной версии. На декабрь 2026 года и там и там trixie.

Настоящая кросс-сборка нужна для 32-битных плат. Debian умеет держать библиотеки двух архитектур рядом, это называется multiarch:

```bash
dpkg --add-architecture armhf
apt-get update
apt-get install -y crossbuild-essential-armhf libgpiod-dev:armhf pkg-config
arm-linux-gnueabihf-gcc -Wall -Wextra -O2 blink.c -lgpiod -o blink32
file blink32
```

`file` покажет `ELF 32-bit … ARM`. Это главная проверка: она отвечает на вопрос «под что собрано» за секунду.

## CMake и pkg-config

В CMake тулчейн описывают отдельным файлом. Проект при этом не меняется:

```cmake
# armhf.cmake
set(CMAKE_SYSTEM_NAME Linux)
set(CMAKE_SYSTEM_PROCESSOR arm)
set(CMAKE_C_COMPILER arm-linux-gnueabihf-gcc)
set(CMAKE_CXX_COMPILER arm-linux-gnueabihf-g++)

# Sysroot отдельной папкой:
# set(CMAKE_SYSROOT /opt/board-sysroot)

set(CMAKE_FIND_ROOT_PATH_MODE_PROGRAM NEVER)   # утилиты — с машины сборки
set(CMAKE_FIND_ROOT_PATH_MODE_LIBRARY ONLY)    # библиотеки — только от платы
set(CMAKE_FIND_ROOT_PATH_MODE_INCLUDE ONLY)
```

```bash
cmake -B build-arm -DCMAKE_TOOLCHAIN_FILE=armhf.cmake
cmake --build build-arm
```

Режимы `ONLY` работают вместе с `CMAKE_SYSROOT` или `CMAKE_FIND_ROOT_PATH`. Если библиотеки лежат в multiarch-путях Debian, эти две строки уберите.

`pkg-config` по умолчанию рассказывает о библиотеках вашей машины. Для отдельного sysroot его перенаправляют:

```bash
export PKG_CONFIG_SYSROOT_DIR=/opt/board-sysroot
export PKG_CONFIG_LIBDIR=/opt/board-sysroot/usr/lib/arm-linux-gnueabihf/pkgconfig
```

## Как читать ошибки

| Сообщение | Причина |
|---|---|
| `Exec format error` | другая архитектура или формат файла |
| `No such file or directory`, хотя файл есть | нет загрузчика библиотек, указанного внутри ELF |
| `version 'GLIBC_2.xx' not found` | собрано против более новой glibc, чем на плате |
| `error while loading shared libraries` | библиотека не установлена на плате |
| `cannot find -lfoo` при сборке | нет версии библиотеки для архитектуры платы |
| `Illegal instruction` | код собран под более новый процессор |

Вторая строка таблицы путает сильнее всего. Ядро честно говорит, что файла нет, но речь об интерпретаторе, а не о программе. Посмотреть его и список библиотек можно так:

```bash
readelf -l blink | grep interpreter
readelf -d blink | grep NEEDED
```

glibc [[совместима вперёд :: Новая библиотека хранит старые версии своих функций, а старая о новых не знает.]]: собранное на старой работает на новой, но не наоборот. Поэтому собирают против версии платы или старше.

:::more Кто такой «интерпретатор» у программы на C?
Программа с динамическими библиотеками не может стартовать сама: сначала кто-то должен найти и подключить `libc.so` и остальные. Это делает загрузчик, для arm64 — `/lib/ld-linux-aarch64.so.1`. Его путь записан внутри ELF.

Ядро читает этот путь и запускает загрузчик, а тот — вашу программу. Если на плате другая libc, например musl, такого файла нет. Ядро отвечает «No such file or directory», и кажется, что нет самой программы. Похоже на скрипт со строкой `#!/usr/bin/php` на машине без PHP.
:::

Статическая сборка (`-static`) убирает зависимость от библиотек платы. Цена — размер, лицензионные вопросы и обновление: чтобы закрыть уязвимость в библиотеке, придётся пересобрать каждую программу.

## Какой процессор указать

Ключи `-mcpu=cortex-a72` (Pi 4) и `-mcpu=cortex-a76` (Pi 5) разрешают компилятору использовать команды и порядок, удобные конкретному ядру. Выигрыш есть в вычислениях и почти незаметен в программах, которые ждут датчик или сеть. Обратная сторона: файл для A76 может упасть на A72 с `Illegal instruction`. Для учёбы оставьте настройки по умолчанию.

## Отладка на плате

На плате запускают `gdbserver :2345 ./blink`, на своей машине — `gdb-multiarch blink` с командой `target remote IP:2345`. [[Символы :: Таблица «адрес → имя функции и строка исходника». Без неё GDB показывает голые адреса.]] остаются у вас, на плату можно класть урезанный через [[`strip` :: Удаляет из файла имена функций и строки для отладчика. Программа работает так же, а файл меньше.]] файл. Команды те же, что в уроке про [GDB](#/l/dbg-gdb/команды-на-каждый-день). Порт gdbserver не защищён паролем, поэтому открывайте его только в своей сети.

## Типичные ошибки

- Подключить `-I/usr/include` при кросс-сборке. Так подмешиваются заголовки вашей машины, а ошибка проявится уже на плате.
- Собрать в контейнере другого дистрибутива и поймать `GLIBC_… not found`.
- Забыть `--platform` в Docker и незаметно получить эмулируемый amd64-образ.
- Копировать sysroot с платы один раз и не обновлять после `apt upgrade`.

:::task Две архитектуры из одного исходника
Железо не нужно.

1. Напишите `hello.c`, который печатает `sizeof(void *)` и `sizeof(long)`.
2. В контейнере `debian:trixie` соберите его обычным `gcc` и `arm-linux-gnueabihf-gcc`.
3. Сравните вывод `file` и `readelf -l … | grep interpreter`.
4. Поставьте `qemu-user` и запустите 32-битную программу: `qemu-arm -L /usr/arm-linux-gnueabihf ./hello32`.

Готово, когда две программы печатают разные размеры и вы можете объяснить почему.
:::

:::answer Что должно получиться
64-битная печатает 8 и 8, 32-битная — 4 и 4: в Linux `long` равен ширине указателя. Поэтому в протоколах и файлах берут `uint32_t` и `int64_t`, см. [целые типы](#/l/c-types/типы-с-явным-размером). Ключ `-L` — тот же sysroot, только для запуска: там qemu ищет загрузчик и libc.
:::

```quiz
[
{"q":"Программа из macOS на M-процессоре не запускается на Raspberry Pi, хотя обе arm64. Почему?","options":["У Raspberry Pi меньше памяти и другая частота","Другой формат файла и системные вызовы","Нужна подпись Apple"],"answer":1,"why":"Набор команд совпадает, но macOS использует Mach-O и свои системные вызовы, а Linux — ELF и свои."},
{"q":"На плате: «No such file or directory», но ls файл показывает. Что смотреть?","options":["Права на файл и его владельца","Свободное место на диске","Путь к интерпретатору в ELF"],"answer":2,"why":"Ядро не нашло динамический загрузчик, записанный в файле. Обычно это чужая архитектура или другая libc."},
{"q":"Зачем нужен sysroot?","options":["Чтобы линковать с библиотеками платы, а не своей машины","Чтобы запускать сборку от root без риска для системы","Чтобы хранить исходники ядра"],"answer":0,"why":"Заголовки и библиотеки должны соответствовать системе, где программа будет работать."},
{"q":"На плате glibc 2.36. Против какой версии безопасно собирать?","options":["Только против самой свежей","2.41 подойдёт, она совместима назад","2.36 или старше"],"answer":2,"why":"Программа требует версии символов, с которыми её слинковали. На более старой glibc новых символов нет."}
]
```

## Источники

- [GCC: ключ --sysroot и поиск файлов](https://gcc.gnu.org/onlinedocs/gcc/Directory-Options.html)
- [CMake: toolchain-файлы](https://cmake.org/cmake/help/latest/manual/cmake-toolchains.7.html)
- [Raspberry Pi: сборка ядра, в том числе кросс-сборка](https://www.raspberrypi.com/documentation/computers/linux_kernel.html)
