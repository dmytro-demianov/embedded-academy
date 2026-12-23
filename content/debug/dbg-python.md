---
id: dbg-python
title: Python для стендов и логов
minutes: 50
skills: [python, tests, uart]
summary: Научитесь записывать двоичный лог с платы, разбирать его на Python, проверять разбор тестами и видеть сбои на графике.
---
Прибор работал сутки и трижды перезагрузился. Есть запись порта на двадцать мегабайт. Глазами её не прочесть, а ответ в ней лежит: просело ли питание перед сбоем, терялись ли показания, рос ли период. Программа на сорок строк ответит за секунду.

В наших 165 вакансиях DOU Python упоминают 58 %. Прошивку на нём обычно не пишут. На нём пишут всё вокруг: запись, разбор, графики, проверку плат. Синтаксис вы освоите быстро, поэтому здесь только то, чего нет в бэкенде: байты, порт и время.

## Подготовка

Библиотеки ставят в отдельное окружение проекта, это местный `vendor/`:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install pyserial pytest matplotlib
pip freeze > requirements.txt
```

Последняя строка записывает версии. Без неё стенд через год соберётся с другими библиотеками.

## Сначала записать, потом разбирать

<svg viewBox="0 0 690 96" role="img" aria-label="Порт даёт сырой файл, из него декодер получает показания, а из них — сводку, таблицу и график" font-family="sans-serif" font-size="13" fill="currentColor">
<g fill="none" stroke="currentColor" stroke-width="1.5"><rect x="5" y="25" width="100" height="44" rx="6"/><rect x="305" y="25" width="120" height="44" rx="6"/><rect x="475" y="25" width="210" height="44" rx="6"/><path d="M105 47H145M255 47H305M425 47H475"/></g>
<rect x="145" y="25" width="110" height="44" rx="6" fill="none" stroke="var(--accent)" stroke-width="2.5"/>
<g text-anchor="middle"><text x="55" y="52">порт</text><text x="200" y="52">run.bin</text><text x="365" y="52">декодер</text><text x="580" y="52">сводка, CSV, график</text><text x="200" y="88" fill="var(--muted)">сырые байты</text></g>
</svg>

Сырые байты пишут в файл без обработки. Ошибка в разборе тогда ничего не стоит: исправили и запустили снова. Если разбирать на лету и хранить только результат, вторую попытку даст лишь новый суточный прогон.

```python
import sys
import time
import serial

port, seconds, path = sys.argv[1], float(sys.argv[2]), sys.argv[3]
end = time.monotonic() + seconds
with serial.Serial(port, 115200, timeout=0.2) as link, open(path, "wb") as out:
    while time.monotonic() < end:
        out.write(link.read(link.in_waiting or 1))
```

`timeout` не даёт `read` ждать вечно. `in_waiting` — сколько байтов уже пришло; забираем их разом, а если пусто, ждём один. Для измерения длительности берут `time.monotonic()`: обычные часы могут [[прыгнуть при синхронизации :: Компьютер сверяет время по сети и подводит часы. Разность двух показаний тогда соврёт.]].

Порт открывает кто-то один. Если `capture.py` не может его занять, закройте монитор порта в IDE.

## Байты: модуль struct

Текстовый лог удобен, но дорог: [строка занимает порт на миллисекунды](#/l/dbg-log). Двоичное показание короче. Возьмём кадр из [урока про протокол](#/l/bus-framing/формат), внутри — номер, время, температура в сотых и питание в милливольтах. Это 10 байт данных и 6 служебных. На 115200 такой кадр [[идёт 1,4 мс :: 16 байт × 10 бит / 115 200 бит/с = 0,00139 с.]].

Модуль `struct` переводит байты в числа по строке формата:

| Символ | Тип в C | Байт |
|---|---|---|
| `B` / `b` | `uint8_t` / `int8_t` | 1 |
| `H` / `h` | `uint16_t` / `int16_t` | 2 |
| `I` / `i` | `uint32_t` / `int32_t` | 4 |
| `f` | `float` | 4 |
| `<` в начале | младший байт первым, без выравнивания | — |

Первый символ обязателен. Без него Python возьмёт порядок и [[выравнивание :: Перед 4-байтным числом вставляются пустые байты, чтобы его адрес делился на 4.]] вашего компьютера: `HIhH` займёт 12 байт, а `<HIhH` — 10. Причина та же, что у [структур в C](#/l/c-structs).

:::analogy
`struct` — это `pack()` и `unpack()` из PHP, даже идея строки формата общая. Аналогия ломается на источнике: в PHP вы обычно разбираете целый файл или ответ. Порт отдаёт куски произвольной длины, и половина числа может прийти в следующем вызове.
:::

## Декодер

Поэтому нужен объект, который помнит недочитанное. В прошивке ту же работу делает [автомат](#/l/bus-framing/приём-автомат-по-одному-байту):

```python
"""Разбор двоичного лога: A5 01 TYPE LEN PAYLOAD CRC_LO CRC_HI."""
import struct
from binascii import crc_hqx
from typing import NamedTuple

SOF, VERSION, MAX_PAYLOAD = 0xA5, 1, 64
MSG_SAMPLE = 0x20
SAMPLE = struct.Struct("<HIhH")      # номер, мс, сотые °C, мВ


class Sample(NamedTuple):
    seq: int
    ms: int
    temp: float
    mv: int


def encode(kind: int, payload: bytes) -> bytes:
    body = bytes([VERSION, kind, len(payload)]) + payload
    return bytes([SOF]) + body + struct.pack("<H", crc_hqx(body, 0xFFFF))


class Decoder:
    """Принимает куски любого размера, отдаёт целые кадры."""

    def __init__(self):
        self.buf = bytearray()
        self.bad_crc = 0
        self.skipped = 0             # байты вне верных кадров

    def feed(self, chunk: bytes):
        self.buf += chunk
        while len(self.buf) >= 4:
            sof, version, kind, size = self.buf[:4]
            if sof != SOF or version != VERSION or size > MAX_PAYLOAD:
                self._skip()
                continue
            end = 4 + size
            if len(self.buf) < end + 2:
                return               # кадр ещё не пришёл целиком
            (crc,) = struct.unpack_from("<H", self.buf, end)
            if crc != crc_hqx(self.buf[1:end], 0xFFFF):
                self.bad_crc += 1
                self._skip()         # один байт, а не весь кадр
                continue
            payload = bytes(self.buf[4:end])
            del self.buf[:end + 2]
            yield kind, payload

    def _skip(self):
        del self.buf[0]
        self.skipped += 1


def samples(frames):
    for kind, payload in frames:
        if kind == MSG_SAMPLE and len(payload) >= SAMPLE.size:
            seq, ms, centi, mv = SAMPLE.unpack_from(payload)
            yield Sample(seq, ms, centi / 100, mv)


def summary(rows: list[Sample]) -> dict:
    if len(rows) < 2:
        raise ValueError(f"мало данных: {len(rows)} показаний")
    pairs = list(zip(rows, rows[1:]))
    steps = [(b.seq - a.seq) & 0xFFFF for a, b in pairs]
    periods = [b.ms - a.ms for a, b in pairs]
    return {
        "принято": len(rows),
        "потеряно": sum(s - 1 for s in steps),
        "период, мс": (min(periods), max(periods)),
        "темп., °C": (min(r.temp for r in rows), max(r.temp for r in rows)),
        "питание мин., мВ": min(r.mv for r in rows),
    }
```

Три решения здесь важнее синтаксиса.

**CRC берётся из стандартной библиотеки.** `binascii.crc_hqx` считает с [[полиномом `0x1021` :: Число, которое задаёт вариант CRC. У обеих сторон обмена оно должно совпадать.]]; при старте `0xFFFF` это тот же вариант, что в прошивке.

**При ошибке выбрасывается один байт, а не весь кадр.** Если испорчена длина, внутри «кадра» могут лежать начала следующих, целых.

**Потери видны.** Номер показания растёт на единицу, разрыв — это потеря. Маска `& 0xFFFF` нужна, потому что счётчик 16-битный и после 65535 идёт ноль. `bad_crc` и `skipped` говорят, где искать: порча в линии или кадры, которых плата не отправила.

:::more Как маска & 0xFFFF чинит переполнение счётчика?
В прошивке после 65535 идёт 0. В Python целые числа не переполняются, поэтому обычная разность даёт бессмыслицу: `2 − 65535 = −65533`.

Маска оставляет младшие 16 бит, как это сделал бы `uint16_t`: `−65533 & 0xFFFF = 3`. Три шага: были номера 0, 1 и 2, дошёл последний — потеряно два.

Есть предел: если пропало ровно 65 536 показаний, разность снова равна 1, и потеря не видна. При десяти показаниях в секунду это почти два часа тишины — её выдаст время в показаниях.
:::

## Проверка без платы

Сделаем запись с известными дефектами:

```python
"""Учебная запись: 600 показаний, помехи и две просадки питания."""
import random
from benchlog import MSG_SAMPLE, SAMPLE, encode

random.seed(7)
raw = bytearray(b"boot fw 1.4.2\r\n")
for i in range(600):
    seq = (65300 + i) & 0xFFFF                     # счётчик переполнится по дороге
    temp = round(2400 + i * 0.8 + random.gauss(0, 5))
    mv = 3300 + random.randint(-8, 8) - (260 if i in (200, 201, 430) else 0)
    frame = bytearray(encode(MSG_SAMPLE, SAMPLE.pack(seq, i * 100, temp, mv)))
    if i % 97 == 50:
        frame[random.randrange(len(frame))] ^= 0x10    # помеха
    if i == 333:
        del frame[5:9]                                 # потеряли четыре байта
    raw += frame
open("run.bin", "wb").write(raw)
```

И отчёт:

```python
import csv
import sys
from benchlog import Decoder, samples, summary

dec = Decoder()
with open(sys.argv[1], "rb") as f:
    rows = list(samples(dec.feed(f.read())))

for name, value in summary(rows).items():
    print(f"{name}: {value}")
print(f"ошибок CRC: {dec.bad_crc}, пропущено байтов: {dec.skipped}")
for r in rows:
    if r.mv < 3100:
        print(f"просадка: {r.ms} мс, {r.mv} мВ")

with open("run.csv", "w", newline="") as f:
    out = csv.writer(f)
    out.writerow(rows[0]._fields)
    out.writerows(rows)
```

Команды `python3 make_log.py` и `python3 report.py run.bin` дают:

```text
принято: 593
потеряно: 7
период, мс: (100, 200)
темп., °C: (23.99, 28.87)
питание мин., мВ: 3038
ошибок CRC: 7, пропущено байтов: 123
просадка: 20000 мс, 3048 мВ
просадка: 20100 мс, 3038 мВ
просадка: 43000 мс, 3045 мВ
```

Мы испортили семь кадров, и семь потеряно: соседние уцелели. Стартовая строка `boot fw…` разбору не помешала. На настоящей записи строка «просадка» и была бы ответом, с чего начать.

## Тесты для разборщика

Декодер — тоже программа, и ошибка в нём выглядит как ошибка прошивки. Проверяют его раньше, чем плату. `pytest` находит функции `test_*` сам, вместо методов сравнения — обычный `assert`:

```python
import pytest
from benchlog import MSG_SAMPLE, SAMPLE, Decoder, Sample, encode, samples, summary

FRAME = encode(MSG_SAMPLE, SAMPLE.pack(1, 100, -1250, 3300))

def decode(raw, step=None):
    dec = Decoder()
    step = step or len(raw)
    chunks = [raw[i:i + step] for i in range(0, len(raw), step)]
    return dec, [s for c in chunks for s in samples(dec.feed(c))]

def test_matches_firmware():
    # эталон из урока про кадры: его же печатает код на C
    assert encode(0x10, bytes.fromhex("CC092D")).hex(" ") == "a5 01 10 03 cc 09 2d f7 c8"

@pytest.mark.parametrize("step", [1, 3, 16, 1000])
def test_any_chunk_size(step):
    _, rows = decode(FRAME * 5, step)
    assert rows == [Sample(1, 100, -12.5, 3300)] * 5

def test_damage_costs_one_frame():
    broken = bytearray(FRAME)
    broken[6] ^= 0x01
    dec, rows = decode(FRAME + broken + FRAME)
    assert len(rows) == 2 and dec.bad_crc == 1

def test_counter_wraps():
    rows = [Sample(65535, 0, 20.0, 3300), Sample(2, 300, 20.0, 3300)]
    assert summary(rows)["потеряно"] == 2

def test_empty_log_is_an_error():
    with pytest.raises(ValueError, match="мало данных"):
        summary([])
```

Первый тест сверяет Python с байтами, которые печатает код на C. Так обе стороны держатся за один эталон. `parametrize` — это `dataProvider` из PHPUnit: один тест на четырёх размерах куска. Именно тут ловится самая частая ошибка — расчёт на то, что кадр придёт целиком.

## Та же проверка на плате

[Урок про HIL](#/l/dbg-hil) показывает стенд «команда — ответ» и запуск в CI. Поток данных проверяют иначе: слушают минуту и смотрят на сводку. Порт передают ключом, а без платы тест пропускается. Файл `conftest.py` pytest подхватывает сам:

```python
import pytest
import serial

def pytest_addoption(parser):
    parser.addoption("--port", help="порт платы: /dev/cu.usbmodem…")

@pytest.fixture
def board(request):
    port = request.config.getoption("--port")
    if not port:
        pytest.skip("нет --port: тест с платой пропущен")
    with serial.Serial(port, 115200, timeout=0.2) as link:
        link.reset_input_buffer()
        yield link
```

```python
import time
from benchlog import Decoder, samples, summary

def test_stream_for_a_minute(board):
    dec, rows = Decoder(), []
    end = time.monotonic() + 60
    while time.monotonic() < end:
        rows += samples(dec.feed(board.read(board.in_waiting or 1)))
    result = summary(rows)
    assert result["потеряно"] == 0, result
    assert result["период, мс"][1] <= 110, result
```

Фикстура до `yield` готовит порт, после — закрывает, даже если тест упал. Запуск: `pytest --port /dev/cu.usbmodem1103`. Порог 110 мс — это период 100 и запас на неточность прошивки. Время берём из показаний, а не с компьютера: USB и операционная система добавляют свои миллисекунды.

## График

```python
import csv
import matplotlib.pyplot as plt

with open("run.csv", newline="") as f:
    rows = list(csv.DictReader(f))
t = [int(r["ms"]) / 1000 for r in rows]

fig, (top, bottom) = plt.subplots(2, 1, sharex=True, figsize=(9, 5))
top.plot(t, [float(r["temp"]) for r in rows])
top.set_ylabel("температура, °C")
bottom.plot(t, [int(r["mv"]) / 1000 for r in rows])
bottom.axhline(3.1, linestyle="--")
bottom.set_ylabel("питание, В")
bottom.set_xlabel("время, с")
fig.savefig("run.png", dpi=150)
```

Две оси друг под другом с общим временем (`sharex`) отвечают на главный вопрос стенда: что было с остальными сигналами в момент сбоя. Подписывайте единицы: через месяц «3.1» без «В» ничего не скажет.

:::note
`make_log.py`, `report.py` и декодер запускались на Python 3.15. Библиотек pyserial, pytest и matplotlib на той машине не было. Тесты и запись порта прошли с простыми заглушками вместо библиотек, `plot.py` проверен только на синтаксис, с платой ничего не запускалось.
:::

## Типичные ошибки

- **Нет `<` в строке формата.** Числа выглядят правдоподобно, но сдвинуты.
- **`read(16)` как «прочитать кадр».** По тайм-ауту вернётся меньше, и всё дальше поедет.
- **`except: pass` вокруг разбора.** Отчёт получится чистым, потому что плохие данные выброшены молча. Считайте их.
- **Сырой файл не сохранён.** Повторить анализ нельзя.
- **Нет версии прошивки рядом с записью.** Кладите её в имя файла или в первый кадр.
- **Файл лежит рядом под именем `serial.py` или `struct.py`.** Python загрузит его вместо библиотеки.

:::task Чёрный ящик
Шаги 1–4 без железа, для 5–6 нужна Nucleo.

1. Соберите файлы урока и получите ту же сводку.
2. Запустите `pytest`. Уберите в декодере проверку «кадр ещё не пришёл целиком» и посмотрите, какие тесты упадут.
3. Добавьте в показание байт с [причиной сброса](#/l/mcu-watchdog/почему-мы-перезагрузились). Старые записи должны читаться по-прежнему.
4. Постройте график и найдите на нём обе просадки.
5. Отправляйте с платы такой же кадр каждые 100 мс, запишите десять минут.
6. Вставьте в главный цикл `HAL_Delay(30)` раз в секунду. Видно ли это в сводке?

Готово, когда отчёт по чужой записи занимает одну команду, а каждый дефект из `make_log.py` виден в сводке или на графике.
:::

:::answer Подсказка к шагу 3
Новое поле добавляют в конец. Заведите второй `Struct("<HIhHB")` и выбирайте его по длине данных. Условие `len(payload) >= SAMPLE.size` уже пропускает более длинные кадры, поэтому старый скрипт тоже прочтёт новую запись.
:::

## Проверка себя

```quiz
[{"q":"Прошивка шлёт упакованные uint16_t и uint32_t. unpack('HI', …) требует 8 байт вместо 6. Почему?","options":["uint32_t в Python занимает 6 байт","Без < действует выравнивание компьютера","Порт добавил два служебных байта"],"answer":1,"why":"По умолчанию struct ведёт себя как компилятор C на этой машине и вставляет два пустых байта перед четырёхбайтным числом."},{"q":"В сводке: потеряно 40, ошибок CRC 0, лишних байтов 0. Где искать?","options":["В наводках на провод","В скорости порта","В прошивке: кадры не были отправлены"],"answer":2,"why":"Всё, что дошло, целое. Скорее всего, переполнился буфер отправки или запись пропускала показания."},{"q":"Зачем тест, который подаёт кадр по одному байту?","options":["Порт отдаёт данные кусками любой длины","Так тест быстрее","Так проверяется CRC"],"answer":0,"why":"Граница куска может попасть в середину числа. Декодер обязан дождаться остатка."},{"q":"Разбор дал странные числа, прогон длился сутки. Что спасёт от повторного прогона?","options":["Более короткий тайм-аут","График в высоком разрешении","Сохранённый сырой файл"],"answer":2,"why":"Декодер можно исправить и запустить на той же записи."}]
```

## Источники

- [struct](https://docs.python.org/3/library/struct.html) — символы формата, порядок байтов, выравнивание.
- [pySerial API](https://pyserial.readthedocs.io/en/latest/pyserial_api.html) — тайм-ауты, `in_waiting`.
- [pytest: фикстуры](https://docs.pytest.org/en/stable/how-to/fixtures.html).
- [Matplotlib: быстрый старт](https://matplotlib.org/stable/users/explain/quick_start.html).
- [venv](https://docs.python.org/3/library/venv.html).
