---
id: cpp-templates
title: Шаблоны и constexpr
minutes: 45
skills: [cpp]
summary: Научитесь переносить расчёты и проверки настроек на этап сборки и писать общий код без потери скорости.
---
Скорость UART задаёт [[делитель :: Целое число, на которое делят частоту шины, чтобы получить частоту битов.]]. Его посчитали на калькуляторе для 16 МГц и записали числом 139. Потом подняли частоту шины до 45 МГц. Число осталось, скорость уехала, на экране мусор. Ошибку нашли на плате, хотя все данные были известны ещё при сборке.

Компилятор C++ умеет считать сам. Ему можно поручить делитель, таблицу CRC и проверку «такая скорость на этой частоте невозможна». В прошивку попадёт готовое число или не попадёт ничего, потому что сборка остановится.

## constexpr: посчитай заранее

`constexpr` перед переменной требует: значение известно при компиляции. Перед функцией — разрешает вызывать её на этапе сборки. `static_assert` проверяет условие там же.

```cpp
#include <array>
#include <cstddef>
#include <cstdint>
#include <cstdio>

constexpr std::uint32_t uart_brr(std::uint32_t clk, std::uint32_t baud)
{
    return (clk + baud / 2) / baud;           // STM32F4, oversampling 16
}

constexpr bool baud_ok(std::uint32_t clk, std::uint32_t baud)
{
    const std::uint32_t brr = uart_brr(clk, baud);
    if (brr < 16) return false;               // такого делителя нет
    const std::uint32_t real = clk / brr;
    const std::uint32_t diff = real > baud ? real - baud : baud - real;
    return diff * 100 <= baud * 2;            // ошибка до 2 %
}

constexpr std::uint32_t PCLK1 = 45'000'000;
constexpr std::uint32_t BAUD  = 115'200;
static_assert(baud_ok(PCLK1, BAUD), "скорость UART недостижима на этой частоте");

constexpr std::array<std::uint8_t, 256> make_crc8_table()
{
    std::array<std::uint8_t, 256> t{};
    for (std::size_t i = 0; i < t.size(); ++i) {
        auto c = static_cast<std::uint8_t>(i);
        for (int b = 0; b < 8; ++b) {
            c = static_cast<std::uint8_t>((c & 0x80) ? (c << 1) ^ 0x07 : c << 1);
        }
        t[i] = c;
    }
    return t;
}

constexpr auto crc8_table = make_crc8_table();   // 256 байт во Flash

constexpr std::uint8_t crc8(const char *s, std::size_t n)
{
    std::uint8_t c = 0;
    for (std::size_t i = 0; i < n; ++i) {
        c = crc8_table[static_cast<std::uint8_t>(c ^ static_cast<std::uint8_t>(s[i]))];
    }
    return c;
}

static_assert(crc8("123456789", 9) == 0xF4, "таблица CRC-8 неверна");

int main()
{
    std::printf("BRR = %lu\n", static_cast<unsigned long>(uart_brr(PCLK1, BAUD)));
}
```

Программа печатает 391. Поменяйте `BAUD` на 6 000 000 — сборка остановится с вашим текстом. Последний `static_assert` — это юнит-тест, который выполняется при каждой сборке и не занимает места в прошивке.

:::more Почему 139 перестало подходить?
Для скорости 115 200 делитель — это `частота шины / 115 200`:

- при 16 МГц: 138,9, округляем до 139;
- при 45 МГц: 390,6, округляем до 391.

Если оставить 139 на 45 МГц, порт заработает на `45 000 000 / 139 ≈ 324 000` бод, почти втрое быстрее, чем ждёт терминал. Отсюда мусор на экране. С правильным 391 ошибка скорости около 0,1 %.
:::

Тонкость: `constexpr`-функция, вызванная с обычными переменными, выполнится как обычная, на устройстве. Чтобы заставить компилятор посчитать заранее, запишите результат в `constexpr`-переменную. В C++20 есть `consteval`: такая функция работает **только** при сборке.

<svg viewBox="0 0 600 232" role="img" aria-label="При сборке baud_ok проверяет настройку, uart_brr считает 391, и в прошивку попадает только число. Если скорость известна лишь во время работы, uart_brr выполняется на устройстве" font-family="sans-serif" font-size="13" fill="currentColor">
<defs><marker id="ce-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs>
<rect x="5" y="8" width="400" height="216" rx="6" fill="none" stroke="var(--line)" stroke-width="1.5"/>
<rect x="425" y="8" width="170" height="216" rx="6" fill="none" stroke="var(--line)" stroke-width="1.5"/>
<text x="205" y="28" text-anchor="middle" fill="var(--muted)">при сборке, на Mac</text>
<text x="510" y="28" text-anchor="middle" fill="var(--muted)">на устройстве</text>
<rect x="18" y="44" width="106" height="48" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="71.0" y="64.0" text-anchor="middle">45 000 000</text>
<text x="71.0" y="81.0" text-anchor="middle">115 200</text>
<rect x="154" y="44" width="96" height="48" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="202.0" y="72.5" text-anchor="middle">baud_ok()</text>
<rect x="286" y="44" width="106" height="48" rx="6" fill="none" stroke="var(--accent)" stroke-width="2.5"/>
<text x="339" y="64" text-anchor="middle">uart_brr()</text>
<text x="339" y="81" text-anchor="middle">391</text>
<path d="M124 68H152" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#ce-a)"/>
<path d="M250 68H284" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#ce-a)"/>
<text x="267" y="60" text-anchor="middle">да</text>
<path d="M392 68H438" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#ce-a)"/>
<rect x="440" y="44" width="140" height="48" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="510.0" y="64.0" text-anchor="middle">число 391</text>
<text x="510.0" y="81.0" text-anchor="middle">кода функции нет</text>
<path d="M202 92V126" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#ce-a)"/>
<text x="210" y="114">нет</text>
<rect x="130" y="128" width="144" height="32" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="202.0" y="148.5" text-anchor="middle">сборка встала</text>
<rect x="440" y="150" width="140" height="54" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="510" y="172" text-anchor="middle">uart_brr()</text>
<text x="510" y="189" text-anchor="middle">считает каждый раз</text>
<path d="M392 192H438" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#ce-a)"/>
<text x="18" y="197">скорость из меню настроек, при сборке неизвестна</text>
<path d="M345 192H392" fill="none" stroke="currentColor" stroke-width="1.5"/>
</svg>

:::analogy
Похоже на прогрев контейнера Symfony при деплое: всё, что можно решить заранее, решено до первого запроса, и ошибка в конфигурации останавливает сборку, а не пользователя. Дальше сравнение не идёт: контейнер остаётся кодом, который выполняется, а от `constexpr` в прошивке остаётся только число.
:::

## Шаблоны: один код для разных типов

Шаблон — заготовка, по которой компилятор пишет функцию или класс под конкретные параметры.

```cpp
template <typename T>
constexpr T clamp_to(T v, T lo, T hi)
{
    return v < lo ? lo : (v > hi ? hi : v);
}
```

`clamp_to(300, 0, 255)` создаст версию для `int`, `clamp_to(1.2f, 0.0f, 1.0f)` — для `float`. Макрос `CLAMP` в C делает похожее, но вычисляет аргументы по нескольку раз и не проверяет типы.

Параметром бывает и число:

```cpp
template <typename T, std::size_t N>
class RingBuffer {
    static_assert(N >= 2 && (N & (N - 1)) == 0, "размер — степень двойки");

public:
    bool push(T v)
    {
        if (head_ - tail_ == N) return false;
        data_[head_++ & (N - 1)] = v;
        return true;
    }
    bool pop(T &v)
    {
        if (head_ == tail_) return false;
        v = data_[tail_++ & (N - 1)];
        return true;
    }

private:
    T data_[N]{};
    std::size_t head_ = 0;
    std::size_t tail_ = 0;
};
```

Размер — часть типа, поэтому куча не нужна, а деление на степень двойки превращается в [[маску :: Для N = 64 остаток от деления — это `i & 63`: младшие шесть бит. Одна команда вместо деления.]]. Неверный размер не соберётся. Для обмена с прерыванием этот вариант ещё не годится: индексам нужны атомарность и порядок записи, см. [кольцевой буфер](#/l/c-ringbuf/атомарные-индексы).

## Единицы измерения в типах

Половина ошибок настройки — перепутанные единицы: миллисекунды вместо микросекунд, герцы вместо килогерц. Заведите маленькие типы и дайте компилятору следить за ними:

```cpp
struct Hertz { std::uint32_t value; };

constexpr Hertz operator""_Hz(unsigned long long v)  { return {static_cast<std::uint32_t>(v)}; }
constexpr Hertz operator""_kHz(unsigned long long v) { return {static_cast<std::uint32_t>(v * 1000)}; }

void pwm_init(Hertz freq);

pwm_init(20_kHz);        // читается без комментария
// pwm_init(20);         не соберётся
```

`_kHz` — пользовательский литерал: функция, которую компилятор вызывает для записи `20_kHz`. После сборки от неё остаётся число 20000.

Для времени в стандартной библиотеке уже есть `<chrono>`: `std::chrono::milliseconds` и `microseconds` приводятся друг к другу сами, причём только [[без потери точности :: Миллисекунды в микросекунды — сами. Обратно 1500 мкс стали бы одной миллисекундой, поэтому нужен `duration_cast`.]]. Обратное преобразование надо попросить явно. Сами часы в прошивке пишут свои, поверх счётчика тиков, а типы длительности берут готовые.

Не заводите тип на каждое число. Окупаются те, что встречаются рядом и легко путаются: частоты, длительности, углы, номера каналов.

## Нога как тип

Номер ноги известен при сборке. Значит, его можно сделать параметром типа, и объект не займёт ни байта:

```cpp
template <std::uintptr_t PortBase, unsigned Pin>
struct OutputPin {
    static_assert(Pin < 16, "у порта 16 ног");

    static void set()   { bsrr() = 1u << Pin; }
    static void reset() { bsrr() = 1u << (Pin + 16); }

private:
    static volatile std::uint32_t &bsrr()
    {
        return *reinterpret_cast<volatile std::uint32_t *>(PortBase + 0x18);
    }
};

using Led = OutputPin<0x4002'0000, 5>;      // GPIOA, LD2 на Nucleo-F446RE
```

`Led::set()` превращается в запись одного числа [[по известному адресу :: Адрес регистра BSRR нужного порта записан в самой команде, искать его при работе не надо.]]. Передать ногу 17 нельзя. Тактирование порта и режим ноги всё равно надо настроить, как в [уроке про GPIO](#/l/mcu-gpio/кнопка-и-светодиод-на-регистрах).

## Выбор при компиляции

`if constexpr` (C++17) оставляет в коде только нужную ветку:

```cpp
template <typename T>
void put_le(std::uint8_t *dst, T v)
{
    static_assert(std::is_unsigned_v<T> && sizeof(T) <= 4, "нужен беззнаковый тип до 32 бит");
    dst[0] = static_cast<std::uint8_t>(v);
    if constexpr (sizeof(T) > 1) dst[1] = static_cast<std::uint8_t>(v >> 8);
    if constexpr (sizeof(T) > 2) {
        dst[2] = static_cast<std::uint8_t>(v >> 16);
        dst[3] = static_cast<std::uint8_t>(v >> 24);
    }
}
```

В C++20 требования к типу записывают прямо в заголовке через **концепты**: `template <std::unsigned_integral T>`. Ошибки при этом становятся короче.

## Цена шаблонов

Каждый новый набор параметров — новая копия кода. `RingBuffer<uint8_t, 64>` и `RingBuffer<uint8_t, 128>` — два разных класса. Три размера — три копии `push` и `pop`.

На маленьких функциях это незаметно: их всё равно подставят на место. Большую логику выносят в обычную функцию, которой шаблон передаёт указатель и размер. Следите за итогом командой `arm-none-eabi-size` после каждого крупного изменения.

Длинные сообщения об ошибках читают с начала: первая строка с вашим файлом обычно и есть причина, остальное — путь через библиотеку.

Вторая цена — читаемость. Шаблон в три этажа поймёт только автор. Если обычная функция справляется, пишите обычную.

## Типичные ошибки

- **Определение шаблона в `.cpp`.** Компилятору нужен полный текст в месте использования, поэтому шаблоны живут в заголовках. Иначе — `undefined reference`.
- **`const` вместо `constexpr`** и надежда, что посчитается при сборке. `constexpr` это гарантирует.
- **Огромная таблица `constexpr` внутри функции.** Без `static` она может создаваться на стеке при каждом вызове. Держите её на уровне файла.
- **Число шаблоном там, где оно меняется.** Скорость из меню настроек в параметр шаблона не положить.

:::task Настройка таймера, которую нельзя испортить
Железо не нужно.

1. Напишите `constexpr`-функцию, которая по частоте таймера и нужной частоте прерываний подбирает PSC и ARR (оба не больше 65535) и возвращает структуру.
2. Добавьте `static_assert`, что частота получилась точной для 90 МГц и 1 кГц.
3. Попросите 7 Гц и допустите ошибку до 0,1 %.
4. Попросите частоту, которой получить нельзя (например, 200 МГц), и убедитесь, что сборка останавливается.

Проверить себя можно интерактивом в [уроке про таймеры](#/l/mcu-timers/счётчик-который-считает-сам).

Готово, когда неверная настройка не доходит до прошивки.
:::

:::answer Набросок
```cpp
struct Timing { std::uint32_t psc, arr; bool ok; };

constexpr Timing timing(std::uint32_t clk, std::uint32_t hz)
{
    if (hz == 0 || hz > clk / 2) return {0, 0, false};
    const std::uint32_t total = clk / hz;             // PSC+1 на ARR+1
    const std::uint32_t psc = total / 65536;          // наименьший подходящий
    return {psc, total / (psc + 1) - 1, psc <= 65535};
}
static_assert(timing(90'000'000, 1000).ok);
```

Точность проверяйте отдельно: `clk / ((psc + 1) * (arr + 1))` сравните с запрошенной.
:::

## Проверка себя

```quiz
[
{"q":"constexpr-функцию вызвали с переменной, прочитанной из АЦП. Что будет?","options":["Ошибка компиляции","Функция выполнится на устройстве как обычная","Результат посчитается при сборке по значению из прошлого запуска"],"answer":1,"why":"constexpr у функции — разрешение, а не обязанность. Значение АЦП при сборке неизвестно."},
{"q":"В проекте RingBuffer с размерами 32, 64 и 128 байт. Что происходит с кодом?","options":["Создаются три версии методов","Одна общая версия, размер передаётся ей аргументом","Методы хранятся в RAM"],"answer":0,"why":"Размер — часть типа. Каждый набор параметров даёт свой класс."},
{"q":"Шаблонный класс объявили в .hpp, а методы описали в .cpp. Сборка падает на компоновке. Почему?","options":["Шаблоны запрещены вместе с ключом -fno-rtti","Нужен extern \"C\"","При использовании не виден текст методов"],"answer":2,"why":"Компилятор создаёт код шаблона там, где видит и параметры, и определение."},
{"q":"Чем static_assert полезнее обычной проверки при старте?","options":["Она работает быстрее","Ошибочная прошивка просто не соберётся","Она следит за значениями датчиков во время работы"],"answer":1,"why":"Ошибка видна до прошивки платы и не занимает места. Но проверять можно только то, что известно при сборке."}
]
```

## Источники

- [Черновик стандарта: constexpr](https://eel.is/c++draft/dcl.constexpr)
- [C++ Core Guidelines: Per.11, T.1](https://isocpp.github.io/CppCoreGuidelines/CppCoreGuidelines)
- [GCC: поддержка стандартов C++](https://gcc.gnu.org/projects/cxx-status.html)
- [CMSIS: адреса и регистры STM32F446](https://raw.githubusercontent.com/STMicroelectronics/cmsis-device-f4/master/Include/stm32f446xx.h)
