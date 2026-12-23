---
id: bus-i2c
title: I²C
minutes: 50
skills: [i2c, stm32, scope, drivers]
summary: Научитесь читать транзакцию I²C на анализаторе, выбирать подтяжки и оживлять зависшую шину.
---
На плате датчик температуры, часы, маленький дисплей и память. Вести к каждому отдельные провода — ноги закончатся. I²C (inter-integrated circuit) вешает всех на два провода и различает по адресу. Плата за это — подтяжки, скромная скорость и умение шины зависать так, что помогает только снятие питания.

## Две линии и открытый сток

SCL — тактовая линия, SDA — данные. Ни одно устройство не выдаёт на них единицу. Оно умеет только притянуть линию к земле или отпустить. Это называется открытый сток (open drain), как у [ноги GPIO](#/l/mcu-gpio/что-внутри-одной-ноги). Единицу создаёт резистор подтяжки к 3,3 В.

<svg viewBox="0 0 680 190" role="img" aria-label="Шина I2C: линии SDA и SCL подтянуты резисторами к 3,3 В, каждое устройство может только притянуть линию к земле" font-family="sans-serif" font-size="13" fill="currentColor">
<path d="M60 80H650M60 110H650" stroke="var(--accent)" stroke-width="2" fill="none"/>
<path d="M100 20H150M110 20V32M110 62V80M140 20V32M140 62V110" stroke="currentColor" stroke-width="1.5" fill="none"/>
<g fill="none" stroke="currentColor" stroke-width="1.5"><rect x="104" y="32" width="12" height="30"/><rect x="134" y="32" width="12" height="30"/>
<rect x="190" y="138" width="130" height="36"/><rect x="350" y="138" width="130" height="36"/><rect x="510" y="138" width="130" height="36"/>
<path d="M230 138V80M280 138V110M390 138V80M440 138V110M550 138V80M600 138V110"/></g>
<text x="20" y="85">SDA</text><text x="20" y="115">SCL</text><text x="160" y="25">3,3 В</text><text x="156" y="52">4,7 кОм</text>
<g text-anchor="middle"><text x="255" y="161">STM32</text><text x="415" y="161">BME280, 0x76</text><text x="575" y="161">дисплей, 0x3C</text></g>
</svg>

Отсюда два следствия. Замыкания не будет, даже если двое заговорят разом: победит ноль. И любой участник может придержать SCL внизу, чтобы выиграть время, — это растяжение такта (clock stretching).

:::analogy
Открытый сток — это `wired-AND`: линия равна 1, только если все «за». Похоже на `array_reduce($votes, fn($a, $b) => $a && $b, true)`. Ломается аналогия на времени: переход в единицу не мгновенный, его делает резистор, заряжая [[ёмкость проводов :: Два проводника рядом работают как маленький конденсатор. Чем длиннее линия и больше устройств, тем он больше.]].
:::

## Подтяжки

Резистор вместе с ёмкостью линии образует [RC-цепь](#/l/elec-cap). Слишком большой — фронт не успевает подняться. Слишком маленький — устройство не может притянуть линию к нулю: стандарт требует не больше 0,4 В при токе 3 мА.

| Режим | Скорость | Фронт не дольше |
|---|---|---|
| Standard | 100 кГц | 1000 нс |
| Fast | 400 кГц | 300 нс |
| Fast-mode Plus | 1 МГц | 120 нс |

Границы считаются так (UM10204, раздел 7.1):

```text
R min = (3,3 − 0,4) / 3 мА           ≈ 1 кОм
R max = t фронта / (0,8473 · C)
  100 пФ, 100 кГц:  1000 нс / 84,7 пФ ≈ 11,8 кОм
  100 пФ, 400 кГц:   300 нс / 84,7 пФ ≈ 3,5 кОм
```

:::more Откуда коэффициент 0,8473?
Напряжение на линии растёт по закону заряда конденсатора: быстро в начале, медленно в конце. Стандарт измеряет время подъёма не от нуля до питания, а между порогами 30 % и 70 %.

До доли `k` от питания заряд идёт время `R × C × ln(1 / (1 − k))`:

- до 30 %: 0,357 × R × C;
- до 70 %: 1,204 × R × C.

Разница — 0,847 × R × C. Осталось приравнять её к предельному времени фронта и выразить R.
:::

Для макетки разумно 4,7 кОм на 100 кГц и 2,2 кОм на 400 кГц. Готовые модули часто уже имеют подтяжки; пять модулей по 10 кОм [параллельно](#/l/elec-ohm/последовательно-и-параллельно) — это 2 кОм. Встроенные подтяжки STM32 (30–50 кОм) для I²C слабы.

## Транзакция

Правило одно: пока SCL высокий, SDA не меняется. Исключений два, и они отмечают границы: спад SDA при высоком SCL — START, подъём — STOP.

<svg viewBox="0 0 700 114" role="img" aria-label="Начало транзакции I2C: START, адрес 0x76, бит записи и подтверждение от устройства" font-family="sans-serif" font-size="13" fill="currentColor">
<text x="4" y="30">SCL</text>
<path d="M60 12H81.7H103.4V38H125.2V12H146.9V38H168.6H190.3V12H212.1V38H233.8H255.5V12H277.2V38H299H320.7V12H342.4V38H364.1H385.9V12H407.6V38H429.3H451V12H472.8V38H494.5H516.2V12H537.9V38H559.7H581.4V12H603.1V38H624.8H646.6V12H668.3V38H690" fill="none" stroke="currentColor" stroke-width="2"/>
<text x="4" y="68">SDA</text>
<path d="M60 50H81.7V76H103.4V50H125.2H146.9H168.6H190.3H212.1H233.8H255.5H277.2H299V76H320.7H342.4H364.1V50H385.9H407.6H429.3H451H472.8H494.5V76H516.2H537.9H559.7H581.4H603.1H624.8H646.6H668.3H690" fill="none" stroke="var(--accent)" stroke-width="2"/>
<text x="81.7" y="101" text-anchor="middle" fill="var(--muted)">S</text>
<text x="136" y="101" text-anchor="middle" fill="var(--muted)">A6=1</text>
<text x="201.2" y="101" text-anchor="middle" fill="var(--muted)">A5=1</text>
<text x="266.4" y="101" text-anchor="middle" fill="var(--muted)">A4=1</text>
<text x="331.6" y="101" text-anchor="middle" fill="var(--muted)">A3=0</text>
<text x="396.7" y="101" text-anchor="middle" fill="var(--muted)">A2=1</text>
<text x="461.9" y="101" text-anchor="middle" fill="var(--muted)">A1=1</text>
<text x="527.1" y="101" text-anchor="middle" fill="var(--muted)">A0=0</text>
<text x="592.2" y="101" text-anchor="middle" fill="var(--muted)">W=0</text>
<text x="657.4" y="101" text-anchor="middle" fill="var(--muted)">ACK</text>
</svg>

Первый байт — семь бит адреса и бит направления: 0 — запись, 1 — чтение. На девятом такте передатчик отпускает SDA. Приёмник притягивает её вниз — ACK. Линия осталась высокой — NACK: такого адреса нет, или устройство занято.

Чтение регистра состоит из двух частей. Сначала пишем номер регистра, потом без STOP даём повторный START и читаем:

<svg viewBox="0 0 700 76" role="img" aria-label="Чтение регистра 0xD0 датчика с адресом 0x76: запись номера регистра, повторный START, чтение байта 0x60" font-family="sans-serif" font-size="13" fill="currentColor">
<text x="4" y="30">кадр</text>
<rect x="61" y="12" width="31.2" height="26" fill="none" stroke="currentColor" stroke-width="1.5"/><text x="76.6" y="30" text-anchor="middle">S</text>
<rect x="94.2" y="12" width="97.5" height="26" fill="none" stroke="currentColor" stroke-width="1.5"/><text x="142.9" y="30" text-anchor="middle">0x76+W</text>
<rect x="193.6" y="12" width="31.2" height="26" fill="none" stroke="currentColor" stroke-width="1.5"/><text x="209.2" y="30" text-anchor="middle">A</text>
<rect x="226.8" y="12" width="97.5" height="26" fill="none" stroke="currentColor" stroke-width="1.5"/><text x="275.5" y="30" text-anchor="middle">0xD0</text>
<rect x="326.3" y="12" width="31.2" height="26" fill="none" stroke="currentColor" stroke-width="1.5"/><text x="341.8" y="30" text-anchor="middle">A</text>
<rect x="359.4" y="12" width="31.2" height="26" fill="none" stroke="currentColor" stroke-width="1.5"/><text x="375" y="30" text-anchor="middle">Sr</text>
<rect x="392.6" y="12" width="97.5" height="26" fill="none" stroke="currentColor" stroke-width="1.5"/><text x="441.3" y="30" text-anchor="middle">0x76+R</text>
<rect x="492.1" y="12" width="31.2" height="26" fill="none" stroke="currentColor" stroke-width="1.5"/><text x="507.6" y="30" text-anchor="middle">A</text>
<rect x="525.2" y="12" width="97.5" height="26" fill="none" stroke="currentColor" stroke-width="1.5"/><text x="573.9" y="30" text-anchor="middle">0x60</text>
<rect x="624.7" y="12" width="31.2" height="26" fill="none" stroke="currentColor" stroke-width="1.5"/><text x="640.3" y="30" text-anchor="middle">N</text>
<rect x="657.8" y="12" width="31.2" height="26" fill="none" stroke="currentColor" stroke-width="1.5"/><text x="673.4" y="30" text-anchor="middle">P</text>
<text x="4" y="63">кто</text>
<text x="142.9" y="63" text-anchor="middle" fill="var(--muted)">мы</text>
<text x="209.2" y="63" text-anchor="middle" fill="var(--muted)">чип</text>
<text x="275.5" y="63" text-anchor="middle" fill="var(--muted)">мы</text>
<text x="341.8" y="63" text-anchor="middle" fill="var(--muted)">чип</text>
<text x="441.3" y="63" text-anchor="middle" fill="var(--muted)">мы</text>
<text x="507.6" y="63" text-anchor="middle" fill="var(--muted)">чип</text>
<text x="573.9" y="63" text-anchor="middle" fill="var(--muted)">чип</text>
<text x="640.3" y="63" text-anchor="middle" fill="var(--muted)">мы</text>
</svg>

Зачем повторный START, а не STOP? Между STOP и новым START шину мог бы занять [[другой контроллер :: Контроллер — тот, кто начинает обмен и даёт такты. В старых документах он называется master, а отвечающий — slave.]], и номер регистра пропал бы. Некоторые датчики после STOP сами забывают номер. BME280 разрешает оба варианта, но привычка делать [[Sr :: Repeated START — повторный START без STOP перед ним. Так его обозначают на диаграммах.]] безопаснее. В HAL всю последовательность выполняет один вызов — `HAL_I2C_Mem_Read`.

Последний байт читающий не подтверждает (N) — так он говорит «хватит».

:::widget i2c
:::

## Адрес и HAL

В документации адрес семибитный: `0x76`. На проводе он сдвинут влево: `0xEC` для записи и `0xED` для чтения. HAL ждёт уже сдвинутое значение: `0x76 << 1`. Половина вопросов «датчик не отвечает» — отсюда. Анализатор может показать любой из вариантов.

Начинайте знакомство с шиной со сканера:

```c
void i2c_scan(void (*found)(uint8_t addr7)) {
    for (uint8_t a = 0x08; a <= 0x77; a++)
        if (HAL_I2C_IsDeviceReady(&hi2c1, (uint16_t)(a << 1), 2, 5) == HAL_OK)
            found(a);
}
```

Крайние адреса (`0x00–0x07` и `0x78–0x7F`) [[зарезервированы :: Стандарт отвёл их под служебные нужды. Например, `0x00` — обращение сразу ко всем устройствам.]].

На Nucleo I2C1 — это PB8 (SCL) и PB9 (SDA), подписи D15 и D14.

## Зависшая шина

Плата перезагрузилась посреди чтения. Датчик об этом не знает: он выдал ноль и ждёт такта. SDA внизу, контроллер видит «шина занята» и ничего не начинает. Сброс микроконтроллера не помогает: датчик не сбрасывался.

<svg viewBox="0 0 700 114" role="img" aria-label="Восстановление шины: датчик держит SDA внизу, контроллер даёт такты, датчик отпускает линию, затем STOP" font-family="sans-serif" font-size="13" fill="currentColor">
<text x="4" y="30">SCL</text>
<path d="M60 12H99.4H138.8H178.1H217.5V38H256.9V12H296.2V38H335.6V12H375V38H414.4V12H453.8V38H493.1V12H532.5V38H571.9H611.2V12H650.6H690" fill="none" stroke="currentColor" stroke-width="2"/>
<text x="4" y="68">SDA</text>
<path d="M60 76H99.4H138.8H178.1H217.5H256.9H296.2H335.6H375H414.4H453.8V50H493.1H532.5H571.9V76H611.2H650.6V50H690" fill="none" stroke="var(--accent)" stroke-width="2"/>
<text x="138.8" y="101" text-anchor="middle" fill="var(--muted)">датчик держит SDA</text>
<text x="375" y="101" text-anchor="middle" fill="var(--muted)">такты вручную</text>
<text x="611.2" y="101" text-anchor="middle" fill="var(--muted)">STOP</text>
</svg>

То же случается без перезагрузки: помеха добавила лишний такт, и датчик сбился со счёта. Поэтому восстановление шины — обязательная часть кода устройства, которое работает без присмотра.

Стандарт предлагает дать до девяти тактов вручную. Датчик досчитает свой байт и отпустит линию:

```c
#define SCL_PIN GPIO_PIN_8
#define SDA_PIN GPIO_PIN_9

HAL_StatusTypeDef i2c_bus_recover(void) {
    GPIO_InitTypeDef io = { .Pin = SCL_PIN | SDA_PIN, .Mode = GPIO_MODE_OUTPUT_OD,
                            .Pull = GPIO_NOPULL, .Speed = GPIO_SPEED_FREQ_LOW };
    HAL_I2C_DeInit(&hi2c1);
    HAL_GPIO_WritePin(GPIOB, SCL_PIN | SDA_PIN, GPIO_PIN_SET);   /* отпущены */
    HAL_GPIO_Init(GPIOB, &io);
    delay_us(5);
    for (int i = 0; i < 9 && HAL_GPIO_ReadPin(GPIOB, SDA_PIN) == GPIO_PIN_RESET; i++) {
        HAL_GPIO_WritePin(GPIOB, SCL_PIN, GPIO_PIN_RESET); delay_us(5);
        HAL_GPIO_WritePin(GPIOB, SCL_PIN, GPIO_PIN_SET);   delay_us(5);
    }
    /* STOP: SDA снизу вверх при высоком SCL */
    HAL_GPIO_WritePin(GPIOB, SCL_PIN, GPIO_PIN_RESET); delay_us(5);
    HAL_GPIO_WritePin(GPIOB, SDA_PIN, GPIO_PIN_RESET); delay_us(5);
    HAL_GPIO_WritePin(GPIOB, SCL_PIN, GPIO_PIN_SET);   delay_us(5);
    HAL_GPIO_WritePin(GPIOB, SDA_PIN, GPIO_PIN_SET);   delay_us(5);
    if (HAL_GPIO_ReadPin(GPIOB, SDA_PIN) == GPIO_PIN_RESET) return HAL_ERROR;
    return HAL_I2C_Init(&hi2c1);     /* MspInit вернёт выводам функцию I2C */
}
```

:::more Почему хватает девяти тактов?
Худший случай: датчик только начал отдавать байт. За восемь тактов он выдаст все восемь бит. На девятом датчик отпускает SDA и ждёт подтверждения от контроллера.

Подтверждать некому: линия остаётся высокой, это NACK. Для датчика он значит «больше не нужно», и он прекращает передачу. Если байт был уже на середине, тактов уйдёт меньше, поэтому цикл в коде выходит, как только SDA поднялась.
:::

Вызывайте это при старте и после ошибки. Если линия внизу держится и после девяти тактов, остаётся сброс датчика или питания. Поэтому в серийных платах питание датчиков часто делают управляемым.

:::warning
Подтяжка — к питанию самого низковольтного участника. Подтянули шину к 5 В, а датчик рассчитан на 3,6 В максимум — он может сгореть. Для разных напряжений нужен [преобразователь уровня](#/l/elec-levels).
:::

## Как выглядят ошибки на экране

<svg viewBox="0 0 700 130" role="img" aria-label="Форма SDA при нормальной подтяжке, слишком слабой и при отсутствии подтяжки" font-family="sans-serif" font-size="13" fill="currentColor">
<text x="4" y="30">норма</text>
<path d="M110 12H168H226V38H284V12H342V38H400H458V12H516H574V38H632V12H690" fill="none" stroke="currentColor" stroke-width="2"/>
<text x="4" y="68">слабая</text>
<path d="M110 76C124.5 57.8 139 52 168 50H226V76H284C298.5 57.8 313 52 342 50V76H400H458C472.5 57.8 487 52 516 50H574V76H632C646.5 57.8 661 52 690 50" fill="none" stroke="var(--accent)" stroke-width="2"/>
<text x="4" y="106">нет подтяжки</text>
<path d="M110 114H168H226H284H342H400H458H516H574H632H690" fill="none" stroke="currentColor" stroke-width="2"/>
</svg>

- **Нет подтяжки** — обе линии внизу или плавают. HAL возвращает `HAL_BUSY`.
- **Слабая** — вместо прямоугольников «акульи плавники». На 100 кГц работает, на 400 кГц нет.
- **NACK на адресе** — форма отличная, девятый бит высокий. Адрес, питание датчика или его выводы выбора интерфейса.
- **SDA и SCL перепутаны** — START не распознаётся, анализатор не находит ни одного кадра, на «SDA» ровные такты.

Логический анализатор «плавников» не покажет: он видит только 0 и 1. Форму фронта смотрят [осциллографом](#/l/elec-measure).

## Типичные ошибки

- Игнорируют код возврата `HAL_I2C_*`: программа считает по мусору из буфера.
- Ставят бесконечный таймаут. Один отвалившийся провод останавливает всё устройство.
- Вешают [[два одинаковых датчика :: Ответят оба сразу, и данные смешаются. У многих датчиков есть вывод, который меняет последний бит адреса.]] с одним адресом.
- Тянут I²C метровым кабелем. Это шина для одной платы: предел ёмкости 400 пФ.

Схема для практики. На большинстве модулей подтяжки SCL и SDA уже стоят; если их нет, добавьте два резистора по 4,7 кОм к 3,3 В.

```wiring
{
  "title": "Модуль I²C на примере BME280",
  "board": "nucleo",
  "rows": 9,
  "use": {"D15": "I2C1_SCL", "D14": "I2C1_SDA"},
  "parts": [
    {"id": "bme", "type": "bme280", "at": "h3"}
  ],
  "wires": [
    ["3V3", "L+1"], ["GND", "L-2"], ["L+3", "f3"], ["L-4", "f4"],
    ["D15", "f5"], ["D14", "f6"], ["L+7", "f7"], ["L-8", "f8"]
  ]
}
```

:::task Сканер и поломки
Нужны Nucleo и любой модуль I²C; сканер можно сначала запустить в Wokwi.

1. Выведите в терминал список найденных адресов.
2. Снимите анализатором чтение любого регистра. Найдите START, адрес, ACK, повторный START, NACK.
3. Отключите датчик и посмотрите на девятый бит.
4. При отключённом питании соедините SDA с GND через 100 Ом, включите плату. Что вернул HAL и через сколько?
5. Добавьте `i2c_bus_recover` и убедитесь, что после снятия перемычки связь восстанавливается без перезагрузки.

Готово, когда программа переживает выдернутый и вставленный обратно датчик.
:::

## Проверка себя

```quiz
[{"q":"Датчик с адресом 0x76 не отвечает, вызов HAL_I2C_Master_Transmit(&hi2c1, 0x76, …). В чём дело?","options":["Нужен повторный START","Адрес нужно сдвинуть влево на бит","Скорость шины слишком высока"],"answer":1,"why":"HAL ждёт 8-битную форму. Без сдвига на шину уйдёт адрес 0x3B."},{"q":"На 100 кГц датчик работает, на 400 кГц — сбои, фронты пологие. Что сделать?","options":["Уменьшить сопротивление подтяжек","Увеличить сопротивление подтяжек","Включить внутренние подтяжки вместо внешних"],"answer":0,"why":"Меньшее сопротивление быстрее заряжает ёмкость линии. Но не ниже 1 кОм при 3,3 В."},{"q":"После сброса кнопкой шина занята, SDA внизу. Почему сброс не помог?","options":["Регистры I2C сохраняются при сбросе","Подтяжки отключились вместе с контроллером","Датчик не сбрасывался и держит линию посреди байта"],"answer":2,"why":"У датчика своё состояние. Его выводят тактами на SCL или снятием питания."},{"q":"Что означает NACK после последнего прочитанного байта?","options":["Данные приняты с ошибкой","Читающий сообщает, что больше байт не нужно","Устройство не поддерживает чтение подряд"],"answer":1,"why":"Это штатное завершение чтения. Ошибка — NACK после адреса или записанного байта."}]
```

## Источники

- [NXP UM10204, I²C-bus specification](https://www.nxp.com/docs/en/user-guide/UM10204.pdf) — таблицы 10 и 11 (уровни и времена), 3.1.16 (очистка шины), 7.1 (подтяжки).
- [TI SLVA689, I²C Bus Pullup Resistor Calculation](https://www.ti.com/lit/an/slva689/slva689.pdf) — расчёт подтяжек с примерами.
- [RM0390, раздел I2C](https://www.st.com/resource/en/reference_manual/rm0390-stm32f446xx-advanced-armbased-32bit-mcus-stmicroelectronics.pdf).
