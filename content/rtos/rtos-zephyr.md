---
id: rtos-zephyr
title: "Zephyr: devicetree, Kconfig, west"
minutes: 60
skills: [rtos, zephyr, stm32, cmake]
noterms: [Stack]
summary: Научитесь собирать приложение на Zephyr и понимать, что описывают devicetree и Kconfig и чем они отличаются.
---
Прошивку на STM32 просят перенести на чип Nordic. С FreeRTOS и HAL это значит переписать всё, что касается GPIO, UART и SPI: ядро общее, а драйверы у каждого производителя свои. В Zephyr меняют имя платы в команде сборки и файл с описанием проводов. Код приложения часто остаётся прежним.

Цена — порог входа. До первого мигания придётся понять три новых слова: west, devicetree и Kconfig. Они и есть предмет урока.

## Что это такое

FreeRTOS — ядро: задачи, очереди, мьютексы. Zephyr — ядро, драйверы, сетевой стек, Bluetooth, файловые системы, система сборки и описания сотен плат. Проект ведёт Linux Foundation, код открыт под Apache 2.0.

На декабрь 2026 последний стабильный выпуск — 4.5.0 (28 октября 2026), версия с долгой поддержкой — 3.7 LTS. Выпуски выходят раз в полгода, и между ними API меняется. Смотрите документацию своей версии, а не первую найденную статью.

:::analogy
FreeRTOS похожа на библиотеку, Zephyr — на Symfony: каркас, соглашения, контейнер, готовые компоненты и конфигурация отдельно от кода. Devicetree играет роль `services.yaml`: приложение просит «светодиод led0», а что за ним стоит, решает конфигурация. Ломается сравнение на времени связывания. Контейнер Symfony собирает объекты при запуске, а здесь всё решено на этапе сборки, и в прошивку попадают готовые структуры.
:::

## west

`west` — инструмент проекта. Он скачивает Zephyr вместе с модулями (HAL производителей, библиотеки), собирает, прошивает и запускает отладчик. Работает поверх CMake и [[Ninja :: Быстрый исполнитель сборки: CMake пишет ему план, а он запускает компилятор для изменённых файлов.]].

Установка на Mac по официальному руководству (поддерживается только Apple Silicon):

```bash
brew install cmake ninja gperf python3 python-tk ccache qemu dtc libmagic wget openocd
python3 -m venv ~/zephyrproject/.venv
source ~/zephyrproject/.venv/bin/activate
pip install west
west init -m https://github.com/zephyrproject-rtos/zephyr ~/zephyrproject
cd ~/zephyrproject
west update
west packages pip --install
west zephyr-export
cd zephyr
west sdk install
```

Скачивание большое, оставьте его на вечер. Рекомендуемый Python — 3.12. Активируйте окружение в каждом новом терминале, иначе `west` не найдётся.

Первая сборка:

```bash
west build -p always -b nucleo_f446re samples/basic/blinky
west flash --runner openocd
```

`-b` — плата, `-p always` — собрать с чистого листа. Без `--runner` для этой платы берётся STM32CubeProgrammer, его ставят отдельно.

## Devicetree: какое железо

Devicetree — дерево с описанием оборудования: какие блоки есть, по каким адресам, что к чему подключено. Формат пришёл из мира Linux. Вот часть описания Nucleo-F446RE из самого Zephyr:

```dts
/ {
	leds: leds {
		compatible = "gpio-leds";
		green_led_2: led_2 {
			gpios = <&gpioa 5 GPIO_ACTIVE_HIGH>;
			label = "User LD2";
		};
	};

	aliases {
		led0 = &green_led_2;
	};
};
```

Читается так. Есть узел (node) `led_2` с [[меткой :: Короткое имя узла, по которому на него ссылаются из других мест: `&green_led_2`.]] `green_led_2`. Он подключён к ноге 5 порта A, горит [[при высоком уровне :: Светодиод включён между ногой и землёй: 3,3 В на ноге — горит, 0 — погашен.]]. Псевдоним `led0` указывает на него. Строка `compatible` связывает узел с **binding** — файлом YAML, который говорит, какие свойства у такого узла бывают.

Чужой файл платы не правят. Свои изменения кладут в **overlay** рядом с приложением, например `boards/nucleo_f446re.overlay`:

```dts
/ {
	leds {
		ext_led: led_ext {
			gpios = <&gpioa 6 GPIO_ACTIVE_HIGH>;
		};
	};
	aliases {
		led0 = &ext_led;
	};
};
```

Теперь тот же blinky мигает внешним светодиодом на PA6 (не забудьте [резистор](#/l/elec-led/расчёт)). Код не изменился.

## Приложение

```c
#include <zephyr/kernel.h>
#include <zephyr/drivers/gpio.h>

static const struct gpio_dt_spec led = GPIO_DT_SPEC_GET(DT_ALIAS(led0), gpios);

int main(void)
{
	if (!gpio_is_ready_dt(&led)) {
		return 0;
	}
	if (gpio_pin_configure_dt(&led, GPIO_OUTPUT_ACTIVE) < 0) {
		return 0;
	}
	while (1) {
		gpio_pin_toggle_dt(&led);
		k_msleep(500);
	}
}
```

`GPIO_DT_SPEC_GET` достаёт из дерева порт, ногу и полярность **при компиляции**. В прошивке дерева нет, остаются константы. Поэтому опечатка в псевдониме даёт ошибку сборки, правда, длинную: что-то вроде `__device_dts_ord_DT_N_ALIAS_led…` undeclared. Читайте её как «такого узла в дереве нет».

:::more Почему дерево разбирают при сборке, а не при старте?
В Linux ядро читает файл дерева при загрузке и ищет подходящие драйверы. Для этого нужны разборщик, строки с именами и память — на чипе со 128 КБ это заметно.

Zephyr собирают под одну плату, поэтому всё известно заранее. Скрипты превращают дерево в заголовок с макросами, а драйверы получают готовые структуры во Flash. Цена: сменилась плата — нужна пересборка, одним образом две разные платы не обслужить.
:::

## Kconfig: какое программное обеспечение

Devicetree отвечает, **что есть на плате**. Kconfig — **что включить в прошивку**: драйверы, подсистемы, размеры стеков. Настройки приложения лежат в `prj.conf`:

```text
CONFIG_GPIO=y
CONFIG_LOG=y
CONFIG_MAIN_STACK_SIZE=2048
```

Пробелов вокруг `=` быть не должно. У настроек есть зависимости. Если они не выполнены, строка не подействует, а сборка выдаст предупреждение. Поэтому предупреждения Kconfig читают.

Посмотреть всё интерактивно: `west build -t menuconfig`. Итог после слияния лежит в `build/zephyr/.config`, а готовое дерево — в `build/zephyr/zephyr.dts`. Эти два файла — первое, куда смотрят, когда «настройка не работает».

<svg viewBox="0 0 600 264" role="img" aria-label="Описание платы и overlay сливаются в zephyr.dts, настройки по умолчанию и prj.conf — в .config. Компилятор берёт их и main.c и создаёт прошивку" font-family="sans-serif" font-size="13" fill="currentColor">
<defs><marker id="zb-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs>
<rect x="5" y="10" width="170" height="36" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="90.0" y="32.5" text-anchor="middle">описание платы, .dts</text>
<rect x="5" y="56" width="170" height="36" rx="6" fill="none" stroke="var(--accent)" stroke-width="2.5"/>
<text x="90.0" y="78.5" text-anchor="middle">ваш .overlay</text>
<rect x="235" y="30" width="150" height="44" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="310.0" y="48.0" text-anchor="middle">zephyr.dts</text>
<text x="310.0" y="65.0" text-anchor="middle">что на плате</text>
<rect x="5" y="120" width="170" height="36" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="90.0" y="142.5" text-anchor="middle">Kconfig: умолчания</text>
<rect x="5" y="166" width="170" height="36" rx="6" fill="none" stroke="var(--accent)" stroke-width="2.5"/>
<text x="90.0" y="188.5" text-anchor="middle">ваш prj.conf</text>
<rect x="235" y="140" width="150" height="44" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="310.0" y="158.0" text-anchor="middle">.config</text>
<text x="310.0" y="175.0" text-anchor="middle">что включить</text>
<rect x="5" y="222" width="170" height="36" rx="6" fill="none" stroke="var(--accent)" stroke-width="2.5"/>
<text x="90.0" y="244.5" text-anchor="middle">ваш src/main.c</text>
<rect x="460" y="110" width="130" height="56" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="525.0" y="134.0" text-anchor="middle">компилятор</text>
<text x="525.0" y="151.0" text-anchor="middle">и компоновщик</text>
<rect x="460" y="216" width="130" height="40" rx="6" fill="var(--accent)" fill-opacity=".25" stroke="var(--accent)" stroke-width="1.5"/>
<text x="525.0" y="240.5" text-anchor="middle">прошивка</text>
<path d="M175 28H205V45H233" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#zb-a)"/>
<path d="M175 74H205V59H233" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#zb-a)"/>
<path d="M175 138H205V155H233" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#zb-a)"/>
<path d="M175 184H205V169H233" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#zb-a)"/>
<path d="M385 52H525V108" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#zb-a)"/>
<path d="M385 162H422V138H458" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#zb-a)"/>
<path d="M175 240H440V154H458" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#zb-a)"/>
<path d="M525 166V214" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#zb-a)"/>
<text x="400" y="42" fill="var(--muted)">константы</text>
</svg>

| Вопрос | Где ответ |
|---|---|
| На какой ноге датчик? | Devicetree |
| Какая скорость у UART? | Devicetree |
| Нужен ли в прошивке Bluetooth? | Kconfig |
| Какой размер стека у `main`? | Kconfig |
| Как часто мигать? | Код приложения |

Кроме `src/main.c` и `prj.conf` нужен короткий `CMakeLists.txt`:

```cmake
cmake_minimum_required(VERSION 3.28.0)
find_package(Zephyr REQUIRED HINTS $ENV{ZEPHYR_BASE})
project(my_app)
target_sources(app PRIVATE src/main.c)
```

## Ядро: что изменится после FreeRTOS

```c
struct sample { uint32_t t; int32_t value; };

K_MSGQ_DEFINE(samples, sizeof(struct sample), 8, 4);

static void sensor_fn(void *a, void *b, void *c)
{
	struct sample s = {0};
	while (1) {
		s.t = k_uptime_get_32();
		s.value++;
		if (k_msgq_put(&samples, &s, K_NO_WAIT) != 0) {
			printk("queue full\n");
		}
		k_msleep(100);
	}
}

K_THREAD_DEFINE(sensor_tid, 1024, sensor_fn, NULL, NULL, NULL, 5, 0, 0);
```

Объекты создаются макросами при сборке, без кучи. Отличия, на которых спотыкаются:

- **Приоритет наоборот:** меньше число — важнее поток. Отрицательные приоритеты — [[кооперативные :: Поток сам решает, когда отдать процессор: ждёт, засыпает или вызывает `k_yield()`.]], такие потоки не вытесняются другими потоками.
- **Стек в байтах**, а не в словах.
- **Время с типом:** `K_MSEC(100)`, `K_NO_WAIT`, `K_FOREVER`.
- **Нет отдельных [`FromISR`](#/l/rtos-isr/правило-fromisr).** `k_msgq_put` и `k_sem_give` вызывают и из прерывания, но ждать там нельзя, только `K_NO_WAIT`.
- **Успех — это 0**, ошибка — отрицательный код вроде [[`-ENOMSG` :: Коды ошибок взяты из Unix (`errno.h`). Этот значит «сообщений нет».]].

## Без платы

Цель `qemu_cortex_m3` запускает прошивку в эмуляторе:

```bash
west build -p always -b qemu_cortex_m3 samples/hello_world
west build -t run
```

Выход из QEMU: Ctrl+A, затем X. Есть и `native_sim`, где приложение становится [[обычной программой :: Код Zephyr собирается под процессор компьютера и запускается как процесс, без эмуляции чипа.]], но она рассчитана на Linux.

## Типичные ошибки

- **Включить драйвер в Kconfig и забыть узел в дереве**, или наоборот. Нужно и то и другое. Узел со `status = "disabled"` драйвер не получит.
- **Править файлы внутри `zephyr/`.** `west update` их перезапишет или даст конфликт. Используйте overlay.
- **Не проверить готовность устройства.** Датчик не ответил при старте — `gpio_is_ready_dt()` и `device_is_ready()` об этом скажут.
- **Собирать без `-p` после смены платы.** Остатки прошлой конфигурации дают странные ошибки.
- **Учиться по статье для старой версии.** Имена заголовков и настроек менялись.

:::task Мигание и чтение результата сборки
Железо желательно (Nucleo), но первые три шага идут и без него.

1. Соберите и запустите `hello_world` в QEMU.
2. Соберите blinky для `nucleo_f446re`. Найдите в `build/zephyr/zephyr.dts` узел светодиода.
3. Скопируйте пример в свою папку, добавьте overlay со светодиодом на PA6. Проверьте, что `led0` в итоговом `zephyr.dts` указывает на него.
4. С платой: прошейте, убедитесь, что мигает внешний светодиод.
5. Опечатайтесь в псевдониме в коде и прочитайте ошибку.

Готово, когда вы без подсказки говорите, в каком из трёх файлов менять ногу, скорость мигания и размер стека `main`.
:::

:::answer Ответ
Нога — в overlay. Скорость мигания — в `main.c`. Стек `main` — в `prj.conf`, строка `CONFIG_MAIN_STACK_SIZE`.
:::

## Проверка себя

```quiz
[
{"q":"Датчик перенесли с I2C1 на I2C2. Что менять?","options":["prj.conf","Overlay devicetree","Код драйвера датчика"],"answer":1,"why":"Изменились провода, то есть описание железа. Драйвер возьмёт шину из дерева."},
{"q":"Поток A имеет приоритет 3, поток B — 7. Оба готовы. Кто работает в Zephyr?","options":["A","B","По очереди"],"answer":0,"why":"В Zephyr меньшее число важнее. В FreeRTOS было бы наоборот."},
{"q":"В prj.conf добавили CONFIG_X=y, но в build/zephyr/.config её нет. Вероятная причина?","options":["Нужно перезагрузить плату","Не выполнена зависимость настройки","Настройка живёт в devicetree"],"answer":1,"why":"Kconfig отбрасывает значение, если зависимости не удовлетворены, и пишет предупреждение при сборке."},
{"q":"Когда приложение узнаёт из devicetree номер ноги светодиода?","options":["При старте, читая файл из Flash","При первом обращении к драйверу","При компиляции"],"answer":2,"why":"Дерево превращается в заголовок с константами. В самой прошивке его нет."}
]
```

## Источники

- [Zephyr: Getting Started Guide](https://docs.zephyrproject.org/latest/develop/getting_started/index.html)
- [Devicetree HOWTOs](https://docs.zephyrproject.org/latest/build/dts/howtos.html)
- [Настройка Kconfig](https://docs.zephyrproject.org/latest/build/kconfig/setting.html)
- [Плата Nucleo F446RE](https://docs.zephyrproject.org/latest/boards/st/nucleo_f446re/doc/index.html)
- [Потоки](https://docs.zephyrproject.org/latest/kernel/services/threads/index.html) и [очереди сообщений](https://docs.zephyrproject.org/latest/kernel/services/data_passing/message_queues.html)
- [Выпуски и сроки поддержки](https://docs.zephyrproject.org/latest/releases/index.html)
