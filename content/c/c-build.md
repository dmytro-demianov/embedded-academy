---
id: c-build
title: Make, CMake и скрипт компоновщика
minutes: 50
noterms: [Cache]
skills: [c, cmake, gcc, stm32]
summary: Научитесь читать и писать сборку прошивки, от правила Make до адресов Flash и RAM в скрипте компоновщика.
---
Нажать кнопку Build в IDE легко. Но CI кнопку нажать не может, коллега сидит в другой IDE, а однажды [[сборка скажет :: Сообщение ниже значит: прошивка на 312 байт больше отведённой ей Flash.]] `region 'FLASH' overflowed by 312 bytes`. Тогда нужно понимать, что происходит за кнопкой.

Сборка прошивки отвечает на два вопроса. **Что пересобрать** — это дело Make или CMake. **Куда положить** — дело скрипта компоновщика. Второй вопрос на бэкенде не возникает никогда, здесь он главный.

## Make: правило и зависимости

Правило Make состоит из цели, зависимостей и команды:

```makefile
led.o: led.c led.h
	clang -std=c11 -Wall -Wextra -c led.c -o led.o
```

Читается так: «`led.o` получается из `led.c` и `led.h` вот этой командой». Make сравнивает время файлов и запускает команду, только если зависимость новее цели. Перед командой стоит **табуляция**, а не пробелы. Иначе будет `missing separator`.

Полный Makefile для программы из [первого урока модуля](#/l/c-toolchain):

```makefile
CC     := clang
CFLAGS := -std=c11 -Wall -Wextra -g -Os -MMD -MP
OBJ    := build/main.o build/led.o

build/app: $(OBJ)
	$(CC) $^ -o $@

build/%.o: %.c | build
	$(CC) $(CFLAGS) -c $< -o $@

build:
	mkdir -p $@

.PHONY: clean
clean:
	rm -rf build

-include $(OBJ:.o=.d)
```

Расшифровка:

| Запись | Смысл |
|---|---|
| `$@` | цель |
| `$<` | первая зависимость |
| `$^` | все зависимости |
| `%.o: %.c` | шаблон для всех файлов |
| `\| build` | папка нужна, но её время не важно |
| `.PHONY` | цель — не файл |

Самое ценное — `-MMD -MP` и последняя строка. Компилятор сам записывает рядом с каждым `.o` файл `.d` со списком подключённых заголовков, а Make его читает. Без этого правка в `led.h` не пересоберёт `main.o`, и два файла будут по-разному понимать одну структуру. Такая ошибка выглядит мистикой и пропадает после `make clean`.

:::analogy
Make — это `composer.json` со скриптами плюс инвалидация кеша по времени файлов. Ломается сравнение на зависимостях: Composer знает о пакетах, а Make не знает о библиотеках ничего. Он видит только файлы и даты.
:::

## CMake: генератор

Make описывает команды. CMake описывает **цели**, а правила для Make или [[Ninja :: Программа с той же ролью, что у Make, но быстрее. Её файлы не пишут руками, их создаёт генератор вроде CMake.]] создаёт сам. Zephyr, ESP-IDF и Pico SDK построены на нём, STM32CubeMX тоже умеет выдавать проект CMake.

```cmake
cmake_minimum_required(VERSION 3.22)
project(blink C ASM)

add_executable(blink
    src/main.c
    src/led.c
    startup/startup_stm32f446xx.s)

target_include_directories(blink PRIVATE inc cmsis)
target_compile_definitions(blink PRIVATE STM32F446xx)
target_compile_options(blink PRIVATE -Wall -Wextra -ffunction-sections -fdata-sections)
target_link_options(blink PRIVATE
    -T${CMAKE_SOURCE_DIR}/STM32F446RETX_FLASH.ld
    -Wl,--gc-sections -Wl,-Map=blink.map)
```

Для кросс-компиляции пишут отдельный **toolchain-файл**:

```cmake
# arm-none-eabi.cmake
set(CMAKE_SYSTEM_NAME Generic)          # без операционной системы
set(CMAKE_SYSTEM_PROCESSOR arm)
set(CMAKE_C_COMPILER arm-none-eabi-gcc)
set(CMAKE_ASM_COMPILER arm-none-eabi-gcc)
set(CMAKE_TRY_COMPILE_TARGET_TYPE STATIC_LIBRARY)

set(CPU "-mcpu=cortex-m4 -mthumb -mfpu=fpv4-sp-d16 -mfloat-abi=hard")
set(CMAKE_C_FLAGS_INIT "${CPU}")
set(CMAKE_ASM_FLAGS_INIT "${CPU}")
```

```bash
cmake -S . -B build -G Ninja --toolchain arm-none-eabi.cmake -DCMAKE_BUILD_TYPE=MinSizeRel
cmake --build build
```

Строка с `STATIC_LIBRARY` нужна потому, что CMake проверяет компилятор пробной программой, а собрать исполняемый файл без скрипта компоновщика нельзя.

:::note
Файлы CMake выше составлены по документации, в этом уроке их не запускали: для них нужны `cmake` и `arm-none-eabi-gcc`. Makefile проверен на Mac со штатным Make 3.81.
:::

## Скрипт компоновщика

Чип начинает работу так: читает по началу Flash [адрес стека](#/l/mcu-boot/первые-два-слова) и адрес обработчика сброса. Значит, таблица векторов обязана лежать ровно там. За это отвечает файл `.ld`. Сначала он [[описывает память :: `ORIGIN` — начальный адрес, `LENGTH` — размер. Буквы в скобках: `x` — выполнять, `r` — читать, `w` — писать.]]:

```text
MEMORY
{
  RAM (xrw) : ORIGIN = 0x20000000, LENGTH = 128K
  ROM (rx)  : ORIGIN = 0x08000000, LENGTH = 512K
}
_estack = ORIGIN(RAM) + LENGTH(RAM);
```

Потом говорит, какая секция куда идёт. Сокращённо, по шаблону ST:

```text
SECTIONS
{
  .isr_vector : { KEEP(*(.isr_vector)) } >ROM
  .text       : { *(.text*) }            >ROM
  .rodata     : { *(.rodata*) }          >ROM

  _sidata = LOADADDR(.data);
  .data : {
    _sdata = .;
    *(.data*)
    _edata = .;
  } >RAM AT> ROM

  .bss : {
    _sbss = .;
    *(.bss*) *(COMMON)
    _ebss = .;
  } >RAM
}
```

Точка — текущий адрес. Запись `_sdata = .;` создаёт символ с этим адресом.

Ключевая строка — `>RAM AT> ROM`. У `.data` **два адреса**: где она живёт при работе ([[VMA :: Virtual Memory Address — адрес, по которому к переменной обращается программа.]], в RAM) и где лежит в прошивке ([[LMA :: Load Memory Address — адрес, куда при прошивке ложится начальное значение.]], во Flash). Компоновщик только раскладывает. Копирует код старта:

```c
extern uint32_t _sidata, _sdata, _edata, _sbss, _ebss;

void copy_sections(void)       /* то, что делает Reset_Handler */
{
    const uint32_t *src = &_sidata;
    for (uint32_t *dst = &_sdata; dst != &_edata; ) {
        *dst++ = *src++;
    }
    for (uint32_t *dst = &_sbss; dst != &_ebss; ) {
        *dst++ = 0;
    }
}
```

<svg viewBox="0 0 600 300" role="img" aria-label="Flash: таблица векторов, код, константы и начальные значения data. RAM: data, bss, свободное место и стек. Код старта копирует data из Flash в RAM и обнуляет bss" font-family="sans-serif" font-size="13" fill="currentColor">
<defs><marker id="ld-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker><marker id="ld-b" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="var(--accent)"/></marker></defs>
<text x="10" y="20" font-weight="700">Flash (ROM), 512К</text>
<text x="360" y="20" font-weight="700">RAM, 128К</text>
<text x="10" y="40" fill="var(--muted)">0x08000000</text>
<text x="360" y="40" fill="var(--muted)">0x20000000</text>
<rect x="10" y="50" width="190" height="44" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="105" y="77" text-anchor="middle">.isr_vector</text>
<rect x="10" y="94" width="190" height="44" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="105" y="121" text-anchor="middle">.text</text>
<rect x="10" y="138" width="190" height="44" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="105" y="165" text-anchor="middle">.rodata</text>
<rect x="10" y="182" width="190" height="44" fill="var(--accent)" fill-opacity=".25" stroke="var(--accent)" stroke-width="1.5"/>
<text x="105" y="209" text-anchor="middle">начальные значения .data</text>
<rect x="10" y="226" width="190" height="44" fill="none" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="5 4"/>
<text x="105" y="253" text-anchor="middle" fill="var(--muted)">свободно</text>
<rect x="360" y="50" width="130" height="50" fill="var(--accent)" fill-opacity=".25" stroke="var(--accent)" stroke-width="1.5"/>
<text x="425" y="80" text-anchor="middle">.data</text>
<rect x="360" y="100" width="130" height="50" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="425" y="130" text-anchor="middle">.bss</text>
<rect x="360" y="150" width="130" height="70" fill="none" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="5 4"/>
<text x="425" y="190" text-anchor="middle" fill="var(--muted)">свободно</text>
<rect x="360" y="220" width="130" height="50" fill="var(--muted)" fill-opacity=".3" stroke="currentColor" stroke-width="1.5"/>
<text x="425" y="250" text-anchor="middle">стек</text>
<path d="M200 204H250V75H358" fill="none" stroke="var(--accent)" stroke-width="1.5" marker-end="url(#ld-b)"/>
<text x="300" y="66" text-anchor="middle">копия</text>
<text x="214" y="221">_sidata</text>
<path d="M310 125H358" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#ld-a)"/>
<text x="284" y="130" text-anchor="middle">нули</text>
<text x="500" y="60">_sdata</text>
<text x="500" y="97">_edata</text>
<text x="500" y="114">_sbss</text>
<text x="500" y="148">_ebss</text>
<text x="500" y="271">_estack</text>
<path d="M345 268V226" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#ld-a)"/>
<text x="105" y="292" text-anchor="middle" fill="var(--muted)">адреса растут сверху вниз</text>
<text x="425" y="292" text-anchor="middle" fill="var(--muted)">0x20020000</text>
<text x="300" y="250" text-anchor="middle" fill="var(--muted)">стек растёт</text>
<text x="300" y="267" text-anchor="middle" fill="var(--muted)">к началу</text>
</svg>

У символов из скрипта нет значения, есть только адрес. Поэтому всегда `&_sdata`. В файле ST этот код написан на ассемблере, там же следом вызывается `main`. Подробности — в уроке [про код до main](#/l/mcu-boot).

:::more Зачем обнулять .bss: разве RAM не пустая?
Нет. После включения питания в RAM случайные биты, а после сброса кнопкой — остатки прошлого запуска. Но стандарт C обещает, что глобальная переменная без начального значения равна нулю. Обещание выполняет этот цикл. Хранить нули во Flash незачем: достаточно знать начало и конец области.
:::

## Выбросить лишнее

Компоновщик берёт секции целиком. По умолчанию все функции файла лежат в одной `.text`, и ради одной функции в прошивку попадёт весь файл.

- `-ffunction-sections -fdata-sections` — каждой функции и переменной своя секция;
- `-Wl,--gc-sections` — выбросить секции, на которые никто не ссылается.

На таблицу векторов никто не ссылается из кода: её читает процессор. Поэтому в скрипте стоит `KEEP`. Уберёте его — прошивка соберётся, станет меньше и не запустится.

## Файл .map

Флаг `-Wl,-Map=blink.map` просит отчёт: какая функция, из какого файла, по какому адресу и сколько весит. Он отвечает на два вопроса.

**Почему прошивка такая большая?** Отсортируйте по размеру и ищите неожиданное: `_dtoa_r` (кто-то печатает `%f`), `_malloc_r` (кто-то использует кучу), `__aeabi_dmul` (кто-то [считает в `double`](#/l/c-fixed/что-умеет-процессор)).

**Что по этому адресу?** HardFault [показал](#/l/dbg-hardfault/разбор-в-отладчике) `0x08001A4C` — в map-файле видно функцию. Точную строку даст `arm-none-eabi-addr2line -e blink.elf 0x08001A4C`.

## Зачем править скрипт самому

- **Загрузчик.** Приложение начинается не с начала Flash, а, например, с `0x08008000`. Меняют `ORIGIN` и `LENGTH`. См. урок [про загрузчик](#/l/iot-bootloader).
- **Место под настройки.** Последний сектор вырезают из области ROM, чтобы код туда не попал.
- **Проверка запаса.** В шаблоне ST есть секция `_user_heap_stack` с минимальным размером кучи и стека. Она не ограничивает стек, а только роняет сборку, если места уже нет.

:::warning
Ошибка в адресах может затереть загрузчик или область настроек. До экспериментов убедитесь, что подключён SWD и вы умеете стереть чип целиком. Биты защиты Flash (option bytes) не трогайте: уровень защиты [[RDP 2 :: Readout Protection — защита прошивки от чтения. Уровень 0 — защиты нет, с уровня 1 можно вернуться на 0, стерев чип.]] на STM32F4 необратим, чип останется закрыт для отладчика навсегда.
:::

## Типичные ошибки

- Пробелы вместо табуляции в Makefile.
- Флаги `-mcpu` и `-mfloat-abi` у разных файлов отличаются: компоновщик откажется соединять.
- Забыт startup-файл: сборка проходит с предупреждением `cannot find entry symbol Reset_Handler`, прошивка не стартует.
- Скрипт от другого чипа: RAM указано больше, чем есть, стек уходит в пустоту, и программа падает на первом вызове.
- `make clean` как постоянный ритуал: значит, не описаны зависимости от заголовков.

:::task Свой Makefile (железо не нужно)
1. Возьмите файлы из урока про сборку, положите рядом Makefile из этого урока. Запустите `make`, затем ещё раз: второй запуск ничего не делает.
2. Выполните `touch led.h` и `make`. Должны пересобраться оба `.o`.
3. Уберите `-MMD -MP`, сделайте `make clean && make`, повторите `touch led.h`. Что изменилось?
4. Добавьте цель `run`, которая собирает и запускает программу.
5. Откройте скрипт компоновщика ST по ссылке ниже. Найдите `KEEP`, `AT>` и символ, который берёт код старта.

Готово, когда можете объяснить каждую строку Makefile и показать в скрипте, почему `.data` занимает место дважды.
:::

:::answer Цель run
Две строки: `run: build/app` и с табуляцией `./build/app`. Добавьте `run` в `.PHONY`, иначе файл с таким именем помешает запуску. В пункте 3 правка `led.h` перестанет вызывать сборку: Make больше не знает, что заголовок кому-то нужен.
:::

## Проверьте себя

```quiz
[
{"q":"После изменения структуры в .h прошивка ведёт себя странно, make clean помогает. Причина?","options":["Компилятор кеширует старый код между запусками","Make не знает, какие .c зависят от заголовка","Скрипт компоновщика устарел"],"answer":1,"why":"Часть файлов осталась собранной со старой раскладкой. Флаги -MMD -MP и -include решают проблему."},
{"q":"Что означает >RAM AT> ROM у .data?","options":["Работает в RAM, начальные значения хранятся во Flash","Данные дублируются для надёжности","Секция попадёт в RAM, если во Flash не хватит места"],"answer":0,"why":"Два адреса: рабочий и адрес хранения. Копирование между ними выполняет код старта."},
{"q":"Зачем .isr_vector обёрнут в KEEP?","options":["Чтобы секция не попала в RAM","Чтобы программа не могла перезаписать её при работе","Чтобы --gc-sections не выбросил её как ненужную"],"answer":2,"why":"На таблицу ссылается процессор, а не код. С точки зрения компоновщика она лишняя."},
{"q":"В map-файле нашёлся __aeabi_dmul. О чём это говорит?","options":["Включён аппаратный FPU","В коде есть вычисления в double","Используется динамическая память"],"answer":1,"why":"Это программное умножение double. Скорее всего, у литерала забыт суффикс f."}
]
```

## Источники

- [GNU ld: Linker Scripts](https://sourceware.org/binutils/docs/ld/Scripts.html), [MEMORY](https://sourceware.org/binutils/docs/ld/MEMORY.html), [LMA и VMA](https://sourceware.org/binutils/docs/ld/Output-Section-LMA.html)
- [Скрипт компоновщика ST для F446RE](https://github.com/STMicroelectronics/STM32CubeF4/blob/master/Projects/STM32446E-Nucleo/Templates/STM32CubeIDE/STM32F446RETX_FLASH.ld)
- [CMake: Toolchains](https://cmake.org/cmake/help/latest/manual/cmake-toolchains.7.html)
- [GCC: Optimize Options](https://gcc.gnu.org/onlinedocs/gcc/Optimize-Options.html) — `-ffunction-sections`, `-fdata-sections`
