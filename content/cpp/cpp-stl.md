---
id: cpp-stl
title: Что можно брать из STL
minutes: 40
skills: [cpp, oop]
summary: Научитесь отличать части стандартной библиотеки, безопасные для прошивки, от тех, что тянут кучу и лишний код.
---
На ревью спорят о строке `#include <algorithm>`. Один говорит: «STL в прошивке нельзя». Второй показывает, что `std::sort` на массиве не выделяет ни байта. Запрет «всей STL» звучит надёжно, но лишает вас проверенных поиска и сортировки и заставляет писать их заново, с ошибками.

Правильный вопрос не «STL или нет», а **«трогает ли это кучу и бросает ли исключения»**.

## Можно без оговорок

| Что | Зачем |
|---|---|
| `<cstdint>`, `<limits>` | Типы точного размера и их границы |
| `std::array` | Массив, который знает свою длину |
| `<algorithm>`, `<numeric>` | Поиск, сортировка, сумма поверх любых массивов |
| `std::optional`, `std::variant` | Значение, которого может не быть; одно из нескольких |
| `std::string_view` | Кусок текста без копирования |
| `<type_traits>`, `<utility>` | Инструменты этапа сборки |
| `std::span` (C++20) | Указатель и длина в одном объекте |
| `std::bit_cast` (C++20) | Разобрать байты `float` без неопределённого поведения |

Оговорка про `optional` и `variant`: методы `value()` и `std::get` при ошибке [[бросают исключение :: В прошивке с `-fno-exceptions` ловить его нечем, и программа аварийно остановится.]]. Пользуйтесь проверкой с `*` и `std::get_if`.

Стандарт отдельно описывает набор для систем без ОС, [[freestanding :: «Отдельно стоящая» среда: программа без операционной системы. Противоположность — hosted.]]. С новыми версиями он растёт: в текущем черновике там есть `array`, `optional`, `expected`, `span` и часть `algorithm`. Но опираться на это рано: у обычного `arm-none-eabi-gcc` вся [[libstdc++ :: Стандартная библиотека C++ из состава GCC.]] под рукой, важно лишь выбрать нужное.

## Нельзя или с большой осторожностью

| Что | Почему | Замена |
|---|---|---|
| `std::vector`, `std::string`, `std::deque` | Куча | `etl::vector`, `etl::string`, `std::array` |
| `std::map`, `std::unordered_map` | Куча на каждый элемент | Отсортированный массив, `etl::map` |
| `std::function` | Может выделить память | Указатель на функцию, шаблон, `etl::delegate` |
| `std::shared_ptr` | Куча и счётчик | Ссылка на долгоживущий объект |
| `<iostream>`, `<regex>` | Огромный код | `printf`, разбор вручную |
| `std::thread`, `std::mutex` | Нужна поддержка ОС | Объекты RTOS |
| `std::stable_sort` | Может занять временный буфер из кучи | `std::sort` |

ESP32 — отдельный случай. Памяти больше, ESP-IDF поддерживает `std::thread`, и `std::string` при разборе JSON никого не удивит. Правило про кучу мягче, но для кода, который работает месяцами, оно остаётся.

:::analogy
STL похожа на набор компонентов Symfony: берут отдельные пакеты, а не всё разом. Каждый подключают, поняв, что он тянет за собой. Отличие в том, как видно последствия. Лишний пакет в `vendor/` полежит на диске. Лишний `<iostream>` может занять больше Flash, чем вся ваша прошивка.
:::

## Алгоритмы вместо циклов

Пример: медианный фильтр, поиск в таблице и разбор команды. Кучи нет нигде.

```cpp
#include <algorithm>
#include <array>
#include <cstdint>
#include <cstdio>
#include <optional>
#include <string_view>

struct CalPoint {
    std::uint16_t adc;
    std::int16_t  temp_c10;
};

constexpr std::array<CalPoint, 4> table{{
    {500, -100}, {1200, 100}, {2100, 300}, {3300, 700},
}};

std::uint16_t median(std::array<std::uint16_t, 5> s)      // копия, исходный цел
{
    std::nth_element(s.begin(), s.begin() + 2, s.end());
    return s[2];
}

std::optional<std::int16_t> to_temp(std::uint16_t adc)
{
    const auto hi = std::lower_bound(table.begin(), table.end(), adc,
        [](const CalPoint &p, std::uint16_t v) { return p.adc < v; });
    if (hi == table.end() || (hi == table.begin() && adc < hi->adc)) {
        return std::nullopt;                              // вне таблицы
    }
    if (hi->adc == adc) {
        return hi->temp_c10;
    }
    const auto lo = hi - 1;
    const int num = (adc - lo->adc) * (hi->temp_c10 - lo->temp_c10);
    return static_cast<std::int16_t>(lo->temp_c10 + num / (hi->adc - lo->adc));
}

bool is_command(std::string_view line, std::string_view name)
{
    return line.substr(0, name.size()) == name;
}

int main()
{
    const std::uint16_t adc = median({1650, 1648, 4095, 1651, 1649});
    if (const auto t = to_temp(adc)) {
        std::printf("adc %u -> %d.%d C\n", unsigned{adc}, *t / 10, *t % 10);   // только для t >= 0
    }
    std::printf("%s\n", is_command("led on", "led") ? "команда led" : "нет");
}
```

Выброс 4095 не испортил результат. `lower_bound` делает [[двоичный поиск :: Каждый шаг отбрасывает половину таблицы: в 1000 строк нужное место находят за 10 сравнений.]], поэтому таблица должна быть отсортирована. Это легко закрепить: напишите `constexpr`-проверку порядка и поставьте её в `static_assert`.

## Лямбды

Лямбда — функция на месте. В примере она объясняет, как сравнить элемент таблицы с числом.

Лямбда без захвата `[]` превращается в обычный указатель на функцию и годится в [колбэк C](#/l/c-callbacks/колбэк-и-контекст):

```cpp
xTaskCreate([](void *arg) { static_cast<App *>(arg)->run(); },
            "app", 512, &app, 2, nullptr);
```

Лямбда с захватом `[&x]` — объект с полями. Сама по себе кучу она не трогает. Память может понадобиться, когда её кладут в `std::function`. И помните о жизни ссылок: колбэк, который хранит `&x` на локальную переменную и вызовется позже, прочитает мусор.

:::more Почему захват мешает стать указателем на функцию?
Указатель на функцию — это один адрес кода. Лямбда без захвата им и является: всё нужное приходит через аргументы.

Лямбда с захватом хранит ещё и данные: значения или ссылки. В один адрес кода они не помещаются. Поэтому колбэки в C принимают пару «функция и `void *arg`»: данные едут отдельно. В примере с `xTaskCreate` этой второй частью служит `&app`.
:::

## string_view и span

Оба не владеют данными. Это пара «адрес и длина», которой так не хватает в C.

```cpp
void send(std::span<const std::uint8_t> data);   // C++20

std::array<std::uint8_t, 8> frame{};
send(frame);                                     // длина известна сама
send(std::span(frame).first(3));                 // первые три байта
```

<svg viewBox="0 0 560 184" role="img" aria-label="Буфер с текстом led on. line и line.substr(0, 3) хранят один и тот же адрес и разную длину; после буквы d стоит пробел, а не ноль" font-family="sans-serif" font-size="13" fill="currentColor">
<defs><marker id="view-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker><marker id="view-b" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="var(--accent)"/></marker></defs>
<text x="10" y="20">буфер</text>
<rect x="10" y="30" width="60" height="36" fill="var(--accent)" fill-opacity=".25" stroke="var(--accent)" stroke-width="1.5"/>
<text x="40" y="53" text-anchor="middle">'l'</text>
<rect x="70" y="30" width="60" height="36" fill="var(--accent)" fill-opacity=".25" stroke="var(--accent)" stroke-width="1.5"/>
<text x="100" y="53" text-anchor="middle">'e'</text>
<rect x="130" y="30" width="60" height="36" fill="var(--accent)" fill-opacity=".25" stroke="var(--accent)" stroke-width="1.5"/>
<text x="160" y="53" text-anchor="middle">'d'</text>
<rect x="190" y="30" width="60" height="36" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="220" y="53" text-anchor="middle">' '</text>
<rect x="250" y="30" width="60" height="36" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="280" y="53" text-anchor="middle">'o'</text>
<rect x="310" y="30" width="60" height="36" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="340" y="53" text-anchor="middle">'n'</text>
<rect x="370" y="30" width="60" height="36" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="400" y="53" text-anchor="middle">0</text>
<text x="440" y="45" fill="var(--muted)">нуль — только</text>
<text x="440" y="62" fill="var(--muted)">в конце</text>
<rect x="10" y="122" width="90" height="34" fill="none" stroke="var(--accent)" stroke-width="2.5"/>
<text x="55" y="144" text-anchor="middle">адрес</text>
<rect x="100" y="122" width="60" height="34" fill="none" stroke="var(--accent)" stroke-width="2.5"/>
<text x="130" y="144" text-anchor="middle">3</text>
<text x="10" y="176">line.substr(0, 3)</text>
<rect x="290" y="122" width="90" height="34" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="335" y="144" text-anchor="middle">адрес</text>
<rect x="380" y="122" width="60" height="34" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="410" y="144" text-anchor="middle">6</text>
<text x="290" y="176">line</text>
<path d="M30 122V68" fill="none" stroke="var(--accent)" stroke-width="1.5" marker-end="url(#view-b)"/>
<path d="M335 122V94H50V68" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#view-a)"/>
</svg>

Две ловушки. `string_view` **не обязан заканчиваться нулём**, поэтому в `printf("%s")` его передавать нельзя: пишите `printf("%.*s", int(v.size()), v.data())`. И оба указывают на чужой буфер: переписали буфер UART — изменился и ваш «текст команды».

## std::atomic

Для обмена с прерыванием или другой задачей `std::atomic` точнее, чем `volatile`: он обещает неделимость и [[порядок :: Записи до атомарной операции другой поток увидит раньше неё самой. Обычные переменные компилятор и процессор могут переставить.]].

```cpp
static std::atomic<std::uint32_t> ticks{0};
static_assert(std::atomic<std::uint32_t>::is_always_lock_free);
```

Проверка в `static_assert` не лишняя. На Cortex-M4 32-битные операции выполняются без блокировок, а для 64-битных или на ядре без нужных команд (Cortex-M0) компилятор позовёт библиотечную функцию. Её может не оказаться, а в прерывании она и вовсе опасна.

Регистры периферии при этом остаются `volatile`: там важен сам факт каждого обращения.

## Embedded Template Library

[ETL](https://github.com/ETLCPP/etl) — открытая библиотека (MIT) со знакомыми именами и фиксированной ёмкостью: `etl::vector<T, N>`, `etl::string<N>`, `etl::map<K, V, N>`, пулы, автоматы, `etl::expected`. Работает со старыми стандартами и не требует STL. Настройте, что она делает при переполнении: вызывает обработчик, срабатывает `assert` или бросает исключение.

## Типичные ошибки

- **`std::array` без `{}`.** Локальный массив чисел содержит мусор, как и в C.
- **`operator[]` за границей.** Проверки нет. `at()` проверяет, но бросает исключение.
- **`list.remove()` в стиле других языков.** `std::remove` ничего не удаляет, а сдвигает оставшиеся и возвращает новый конец.
- **Подключить тяжёлый заголовок ради мелочи.** После каждого нового `#include` сравните размер прошивки.

:::task Проверить, кто трогает кучу
Железо не нужно.

1. Соберите пример выше ключами `-std=c++17 -fno-exceptions -fno-rtti`.
2. Переопределите `operator new`, чтобы он печатал размер и вызывал `malloc` (образец — `labs/cpp-noheap/test.cpp`).
3. Предскажите, кто из списка вызовет его: `std::sort` на `std::array`; `std::string s(40, 'x')`; `std::string s("ok")`; `std::vector<int> v(4)`; `std::function` с лямбдой без захвата и с захватом массива на 64 байта.
4. Проверьте запуском.

Готово, когда вы можете объяснить каждый результат.
:::

:::answer Результат
Кучу трогают: строка из 40 символов, вектор и `std::function` с большим захватом. Короткая строка помещается внутрь самого объекта (small string optimization), маленькая лямбда — внутрь `std::function`. Пороги зависят от библиотеки, поэтому полагаться на них в прошивке нельзя.
:::

## Проверка себя

```quiz
[
{"q":"Какой вопрос решает, годится ли часть STL для прошивки?","options":["В каком стандарте она появилась и есть ли она во freestanding","Выделяет ли она память и бросает ли исключения","Есть ли в ней шаблоны"],"answer":1,"why":"Именно куча и исключения дают непредсказуемое время, отказы и лишний код."},
{"q":"string_view указывает на буфер UART. Пришла новая строка. Что с ним?","options":["Он хранит старый текст, пока его не присвоят заново","Он станет пустым","Он показывает уже новые байты"],"answer":2,"why":"Он не копирует данные, а только запоминает адрес и длину."},
{"q":"Чем опасен std::array<int, 4> a; внутри функции?","options":["Значения не определены","Он выделяется в куче","Он теряет длину при передаче"],"answer":0,"why":"Числа без {} не обнуляются. Кучи нет, длина хранится в типе."},
{"q":"Счётчик меняют задача и прерывание на Cortex-M4. Что выбрать?","options":["volatile uint32_t","std::atomic<uint32_t>","std::mutex"],"answer":1,"why":"volatile не делает приращение неделимым, а мьютекс нельзя брать в прерывании."}
]
```

## Источники

- [Черновик стандарта: заголовки freestanding](https://eel.is/c++draft/compliance)
- [Черновик: std::array](https://eel.is/c++draft/array), [std::span](https://eel.is/c++draft/views.span), [std::atomic](https://eel.is/c++draft/atomics.types.generic)
- [Embedded Template Library](https://github.com/ETLCPP/etl)
- [ESP-IDF: C++, потоки и iostream](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-guides/cplusplus.html)
