# Лабораторные

Задания на C и C++ для компьютера: железо не нужно. Нужны `clang` и `make` из Xcode Command Line Tools (`xcode-select --install`).

```bash
cd labs/c-bits
make            # собрать task.c и прогнать тесты — в начале они падают
make solution   # прогнать готовое решение
```

В каждой папке: `README.md` — условие, `task.*` — ваш файл с `TODO`, `test.*` — тесты, `solution.*` — решение. У заданий на C описание функций лежит в `task.h`.

| Папка | Что делаете |
|---|---|
| [c-bits](c-bits/) | биты, поля, регистры GPIO |
| [c-pointers](c-pointers/) | диапазоны, копирование слов, список |
| [c-arrays-strings](c-arrays-strings/) | строки без выхода за границы, разбор команды |
| [c-memory](c-memory/) | пул блоков вместо `malloc` |
| [c-structs](c-structs/) | бинарный кадр датчика |
| [c-callbacks](c-callbacks/) | шина событий, таблица команд |
| [c-fsm](c-fsm/) | кнопка: дребезг, клик, удержание |
| [c-ringbuf](c-ringbuf/) | кольцевой буфер между прерыванием и циклом |
| [c-fixed](c-fixed/) | Q16.16, Q15, пересчёт ADC |
| [bus-framing](bus-framing/) | кадр с CRC-16 и автомат приёма |
| [cpp-raii](cpp-raii/) | владение ресурсом через RAII |
| [cpp-noheap](cpp-noheap/) | вектор фиксированного размера без кучи |
| [ctrl-pid](ctrl-pid/) | PID с антивиндапом |

Сборка идёт с AddressSanitizer и UndefinedBehaviorSanitizer. Если программа упала с длинным отчётом, читайте первую строку (`runtime error` или `ERROR: AddressSanitizer`) и первую строку стека, где есть ваш файл.

Из корня проекта:

```bash
make -C labs solutions     # прогнать все решения
make -C labs check-tasks   # заготовки собираются и падают на тестах
```
