---
id: lnx-driver
title: Первый модуль ядра и драйвер
minutes: 60
skills: [kernel, drivers, c, linux]
summary: Научитесь собирать модуль ядра, писать драйвер с probe и файлом устройства и безопасно его отлаживать.
---
Из userspace вы уже зажигали светодиод через libgpiod. Драйвер нужен, когда этого мало: устройством пользуются несколько программ, надо быстро ответить на прерывание или встроиться в готовую подсистему ядра. К тому же на собеседованиях по embedded Linux просят объяснить, что происходит в `probe()`.

Напишем две вещи: пустой модуль, чтобы понять сборку, и маленький драйвер светодиода, чтобы понять связь с [Device Tree](#/l/lnx-devicetree/как-узел-становится-устройством).

## Чем код ядра отличается от программы

- Нет libc. Вместо `printf` — `pr_info`, вместо `malloc` — `kmalloc` и `kzalloc`.
- Нет защиты памяти от самого себя. Плохой указатель роняет не процесс, а всё ядро или портит чужие данные.
- Стек маленький, обычно 16 КБ на arm64. Больших массивов в функциях не заводят.
- Числа с плавающей точкой [[не используют :: Ядро не сохраняет регистры FPU при входе в себя. Расчёт с `float` испортил бы числа программы, которую прервали.]].
- Код выполняют несколько процессоров сразу, поэтому общие данные защищают.
- В прерывании нельзя спать: ни ждать мьютекс, ни вызывать `kmalloc` с [[`GFP_KERNEL` :: Режим выделения памяти, при котором ядро имеет право усыпить вас, пока память не освободится. В прерывании берут `GFP_ATOMIC`.]].

Последние пункты вам знакомы по [RTOS](#/l/rtos-isr/правило-fromisr): те же правила, другие имена функций.

:::analogy
Модуль ядра — это расширение PHP на C, а не бандл Symfony. Он работает внутри общего процесса, и его ошибка роняет всех. Аналогия ломается на перезапуске: php-fpm поднимет новый процесс за миллисекунды, а упавшее ядро требует перезагрузки платы.
:::

## Модуль «привет»

```c
// SPDX-License-Identifier: GPL-2.0
#include <linux/init.h>
#include <linux/module.h>

static int times = 1;
module_param(times, int, 0444);
MODULE_PARM_DESC(times, "сколько раз поздороваться");

static int __init hello_init(void)
{
	int i;

	if (times < 1 || times > 10)
		return -EINVAL;
	for (i = 0; i < times; i++)
		pr_info("привет из ядра, %d\n", i + 1);
	return 0;
}

static void __exit hello_exit(void)
{
	pr_info("выгружен\n");
}

module_init(hello_init);
module_exit(hello_exit);

MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("Первый модуль");
```

`module_init` вызывается при загрузке, `module_exit` — при выгрузке. Отрицательный код из `init` отменяет загрузку: так ядро сообщает об ошибках, `-EINVAL`, `-ENOMEM`. Строка `MODULE_LICENSE("GPL")` не формальность: часть функций ядра доступна только модулям под GPL.

Сборкой управляет система сборки самого ядра (kbuild). Отступы в `Makefile` — табуляция:

```text
obj-m := hello.o academy_led.o

KDIR ?= /lib/modules/$(shell uname -r)/build

all:
	$(MAKE) -C $(KDIR) M=$(CURDIR) modules

clean:
	$(MAKE) -C $(KDIR) M=$(CURDIR) clean
```

Пока `academy_led.c` не написан, оставьте в `obj-m` только `hello.o`, иначе сборка остановится.

Нужны заголовки ровно того ядра, которое запущено:

```bash
# ВМ с Debian
apt install build-essential linux-headers-arm64
# Raspberry Pi OS, 64 бита
sudo apt install linux-headers-rpi-v8 linux-headers-rpi-2712

make
sudo insmod hello.ko times=3
sudo dmesg | tail -5
sudo rmmod hello
```

Если `apt` обновил ядро, сначала перезагрузитесь: иначе `uname -r` не совпадёт с пакетом. Модуль, собранный под другое ядро, получит отказ `Invalid module format`. Стабильного внутреннего API у Linux нет намеренно, поэтому свой модуль пересобирают под каждую версию. Это главный довод отдавать драйвер в основное ядро.

:::warning
Первые опыты делайте в виртуальной машине, а не на плате с нужными данными. [[Паника ядра :: Ошибка, после которой ядро не может продолжать: останавливает всё и ждёт перезагрузки.]] посреди записи портит файловую систему. Перед `insmod` выполните [[`sync` :: Команда дописывает на диск всё, что пока лежит в памяти.]].
:::

## Драйвер светодиода

Узел в Device Tree говорит, что устройство есть и на каком выводе:

```dts
/dts-v1/;
/plugin/;

/ {
    compatible = "brcm,bcm2835";

    fragment@0 {
        target-path = "/";
        __overlay__ {
            academy_led: academy-led {
                compatible = "academy,led";
                led-gpios = <&gpio 17 0>;   /* GPIO17, активный высокий */
                status = "okay";
            };
        };
    };

    __overrides__ {
        gpio = <&academy_led>, "led-gpios:4";
    };
};
```

Драйвер узнаёт его по строке `academy,led`, берёт вывод и создаёт файл `/dev/academy-led`:

```c
// SPDX-License-Identifier: GPL-2.0
#include <linux/fs.h>
#include <linux/gpio/consumer.h>
#include <linux/miscdevice.h>
#include <linux/mod_devicetable.h>
#include <linux/module.h>
#include <linux/platform_device.h>
#include <linux/uaccess.h>

struct academy_led {
	struct gpio_desc *gpio;
	struct miscdevice misc;
};

static ssize_t led_write(struct file *file, const char __user *ubuf,
			 size_t len, loff_t *ppos)
{
	/* misc_open() кладёт в private_data адрес нашего miscdevice */
	struct academy_led *led = container_of(file->private_data,
					       struct academy_led, misc);
	char c;

	if (len == 0)
		return 0;
	if (get_user(c, ubuf))
		return -EFAULT;
	if (c != '0' && c != '1')
		return -EINVAL;

	gpiod_set_value_cansleep(led->gpio, c == '1');
	return len;
}

static ssize_t led_read(struct file *file, char __user *ubuf,
			size_t len, loff_t *ppos)
{
	struct academy_led *led = container_of(file->private_data,
					       struct academy_led, misc);
	int val = gpiod_get_value_cansleep(led->gpio);
	char out[2] = { val > 0 ? '1' : '0', '\n' };

	if (val < 0)
		return val;
	return simple_read_from_buffer(ubuf, len, ppos, out, sizeof(out));
}

static const struct file_operations led_fops = {
	.owner = THIS_MODULE,
	.read  = led_read,
	.write = led_write,
};

static int led_probe(struct platform_device *pdev)
{
	struct device *dev = &pdev->dev;
	struct academy_led *led;
	int ret;

	led = devm_kzalloc(dev, sizeof(*led), GFP_KERNEL);
	if (!led)
		return -ENOMEM;

	/* свойство led-gpios в узле Device Tree */
	led->gpio = devm_gpiod_get(dev, "led", GPIOD_OUT_LOW);
	if (IS_ERR(led->gpio))
		return dev_err_probe(dev, PTR_ERR(led->gpio), "нет led-gpios\n");

	led->misc.minor  = MISC_DYNAMIC_MINOR;
	led->misc.name   = "academy-led";
	led->misc.fops   = &led_fops;
	led->misc.parent = dev;
	ret = misc_register(&led->misc);
	if (ret)
		return dev_err_probe(dev, ret, "misc_register\n");

	platform_set_drvdata(pdev, led);
	dev_info(dev, "готов: /dev/academy-led\n");
	return 0;
}

static void led_remove(struct platform_device *pdev)
{
	struct academy_led *led = platform_get_drvdata(pdev);

	misc_deregister(&led->misc);
	gpiod_set_value_cansleep(led->gpio, 0);
}

static const struct of_device_id led_of_match[] = {
	{ .compatible = "academy,led" },
	{ }
};
MODULE_DEVICE_TABLE(of, led_of_match);

static struct platform_driver led_driver = {
	.probe  = led_probe,
	.remove = led_remove,
	.driver = {
		.name = "academy-led",
		.of_match_table = led_of_match,
	},
};
module_platform_driver(led_driver);

MODULE_LICENSE("GPL");
MODULE_DESCRIPTION("Светодиод на GPIO, описанный в Device Tree");
```

Что здесь происходит:

1. `module_platform_driver` регистрирует драйвер. `platform` — виртуальная шина для устройств, которые не умеют представляться сами.
2. Ядро находит узел с нужным `compatible` и вызывает `led_probe`.
3. `devm_gpiod_get(dev, "led", …)` ищет свойство `led-gpios`. Номер вывода в коде не встречается ни разу.
4. `misc_register` создаёт файл устройства. Для одного простого файла это короче, чем полный `cdev` с классом и номерами.
5. При выгрузке ядро зовёт `led_remove`.

<svg viewBox="0 0 600 300" role="img" aria-label="Узел Device Tree с compatible academy,led приводит к вызову led_probe, который создаёт файл /dev/academy-led. Запись в файл проходит через led_write к выводу GPIO17" font-family="sans-serif" font-size="13" fill="currentColor">
<defs><marker id="drv-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs>
<path d="M5 84H595M5 236H595" fill="none" stroke="var(--line)" stroke-width="2"/>
<text x="8" y="20" fill="var(--muted)">программа</text>
<text x="8" y="104" fill="var(--muted)">ядро</text>
<text x="8" y="256" fill="var(--muted)">железо</text>
<rect x="110" y="14" width="160" height="46" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="190.0" y="33.0" text-anchor="middle">echo 1</text>
<text x="190.0" y="50.0" text-anchor="middle">write()</text>
<rect x="330" y="14" width="190" height="46" rx="6" fill="var(--accent)" fill-opacity=".25" stroke="var(--accent)" stroke-width="1.5"/>
<text x="425" y="42" text-anchor="middle">/dev/academy-led</text>
<path d="M270 37H328" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#drv-a)"/>
<rect x="110" y="112" width="190" height="48" rx="6" fill="none" stroke="var(--accent)" stroke-width="2.5"/>
<text x="205" y="132" text-anchor="middle">led_write()</text>
<text x="205" y="149" text-anchor="middle">get_user, проверка</text>
<rect x="110" y="184" width="190" height="38" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="205.0" y="207.5" text-anchor="middle">gpiod, драйвер GPIO</text>
<path d="M360 60V98H205V110" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#drv-a)"/>
<path d="M205 160V182" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#drv-a)"/>
<rect x="110" y="248" width="190" height="38" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="205.0" y="271.5" text-anchor="middle">GPIO17, светодиод</text>
<path d="M205 222V246" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#drv-a)"/>
<rect x="400" y="112" width="190" height="48" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="495.0" y="132.0" text-anchor="middle">led_probe()</text>
<text x="495.0" y="149.0" text-anchor="middle">misc_register()</text>
<path d="M470 112V62" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="5 4" marker-end="url(#drv-a)"/>
<text x="478" y="100" fill="var(--muted)">создаёт</text>
<rect x="400" y="184" width="190" height="46" rx="6" fill="none" stroke="currentColor" stroke-width="1.5"/>
<text x="495.0" y="203.0" text-anchor="middle">узел Device Tree</text>
<text x="495.0" y="220.0" text-anchor="middle">academy,led</text>
<path d="M495 184V162" fill="none" stroke="currentColor" stroke-width="1.5" marker-end="url(#drv-a)"/>
<text x="503" y="178" fill="var(--muted)">compatible</text>
</svg>

Функции с приставкой `devm_` привязывают ресурс к устройству: ядро само освободит его при ошибке в `probe` или после `remove`. Это местный [RAII](#/l/cpp-raii/raii). `misc_register` такой приставки не имеет, поэтому его отменяют руками.

`dev_err_probe` печатает ошибку и возвращает её код. Если контроллер GPIO ещё не готов, код будет `-EPROBE_DEFER`: ядро попробует позже, и шуметь в логе не нужно.

Приставка `_cansleep` в `gpiod_set_value_cansleep` означает, что вывод может сидеть на [[расширителе :: Отдельная микросхема, которая добавляет ножки GPIO и управляется по I²C или SPI.]] за I²C, а обмен по шине требует ожидания. В обычном контексте берите её. В прерывании — вариант без приставки, и только для выводов самого чипа.

## Граница с userspace

Указатель `ubuf` пришёл из чужой программы. Он может быть неверным или меняться на ходу. Разыменовывать его напрямую нельзя, только через `get_user`, `copy_from_user`, `simple_read_from_buffer`. Входные данные проверяют так же строго, как тело HTTP-запроса: разница в том, что здесь цена ошибки — права ядра.

:::more Что плохого в прямом обращении к указателю?
Адрес выбирает программа, и доверять ему нельзя. Она может передать адрес внутри самого ядра, и тогда `write()` прочитает или перезапишет чужие данные с правами ядра. Так получают root.

`copy_from_user` сначала проверяет, что весь диапазон принадлежит программе, а потом копирует. Если страница недоступна, она не роняет ядро, а возвращает число нескопированных байтов, и драйвер отвечает `-EFAULT`.

Копия нужна и по другой причине: другой поток программы может менять буфер, пока вы его проверяете. Проверяйте и используйте свою копию.
:::

Проверяем на плате:

```bash
dtc -@ -Hepapr -I dts -O dtb -o academy-led.dtbo academy-led-overlay.dts
sudo cp academy-led.dtbo /boot/firmware/overlays/
sudo dtoverlay academy-led
sudo insmod academy_led.ko
echo 1 | sudo tee /dev/academy-led
sudo cat /dev/academy-led
sudo rmmod academy_led && sudo dtoverlay -r academy-led
```

`dtc` предупредит о `gpios_property` в узле `__overrides__`. Для оверлеев Raspberry Pi это ожидаемо.

:::note
Примеры прошли проверку типов компилятором по заголовкам ядра Raspberry Pi 6.18. На живой плате их не запускали. Сигнатуры меняются: до ядра 6.11 функция `remove` возвращала `int`, поэтому код из старых статей не соберётся.
:::

## А надо ли было

В жизни такой драйвер писать не нужно. В ядре есть `gpio-leds`: узел с `compatible = "gpio-leds"` даёт `/sys/class/leds/…` с миганием и индикацией нагрузки. Порядок поиска готового такой:

1. есть ли драйвер этой микросхемы в ядре — ищите строку `compatible`;
2. есть ли подсистема: `iio` для датчиков, `input` для кнопок, `leds`, `hwmon`, `rtc`, `regmap` для регистров по I²C и SPI;
3. только потом свой файл в `/dev`.

Подсистема даёт готовый интерфейс, который уже понимают чужие программы.

## Отладка

- `dmesg -w` во втором окне — ваш основной лог.
- `dev_dbg` молчит, пока его не включат через dynamic debug: `echo 'module academy_led +p' > /sys/kernel/debug/dynamic_debug/control` от root.
- При падении ядро печатает **Oops**: причину, регистры и стек вызовов. Строка `pc : led_write+0x24/0x80` значит: функция `led_write`, смещение `0x24`. Читают его так же, как [HardFault](#/l/dbg-hardfault).
- Если `rmmod` отвечает `Module is in use`, кто-то держит файл открытым. Это работает поле `.owner = THIS_MODULE`.

## Типичные ошибки

- Забыть пустой элемент `{ }` в конце таблицы `of_device_id`. Ядро пойдёт читать дальше, в чужую память.
- Проверять указатель GPIO на `NULL`. Функции возвращают код ошибки внутри указателя, нужен `IS_ERR`.
- Зарегистрировать файл до того, как готово всё остальное: программа может открыть его в ту же микросекунду.
- Длинное ожидание через `mdelay`: процессор занят впустую. Когда можно спать — `msleep` или `usleep_range`.

:::task Модуль с параметром
Железо не нужно, работайте в ВМ из урока [про платформы](#/l/lnx-overview).

1. Соберите и загрузите `hello.ko` с `times=3`.
2. Загрузите с `times=50` и найдите в выводе причину отказа.
3. Посмотрите `modinfo hello.ko` и `/sys/module/hello/parameters/times`.
4. Добавьте параметр-строку `name` через `module_param(name, charp, 0444)` и здоровайтесь по имени.

Готово, когда модуль загружается и выгружается без предупреждений в `dmesg`, а неверный параметр даёт понятный отказ.
:::

:::answer Что должно получиться
`insmod` с `times=50` ответит `Invalid parameters`: это `-EINVAL` из `hello_init`. В списке `lsmod` модуля не будет. Сообщение о том, что внешний модуль «портит» (taints) ядро, — норма: ядро помечает, что в нём есть чужой код.
:::

```quiz
[
{"q":"Что делает приставка devm_?","options":["Ресурс освободится сам вместе с устройством","Память выделяется быстрее, из отдельного пула","Функция работает в прерывании"],"answer":0,"why":"Ядро ведёт список ресурсов устройства и освобождает их при ошибке probe или после remove."},
{"q":"Почему драйвер не читает буфер программы напрямую по указателю?","options":["Чтение по указателю медленнее копирования","Буфер всегда зашифрован","Указатель пришёл извне и может быть неверным"],"answer":2,"why":"get_user и copy_from_user проверяют адрес и корректно возвращают -EFAULT вместо падения ядра."},
{"q":"Где в драйвере записан номер GPIO светодиода?","options":["В MODULE_LICENSE","Нигде, он в Device Tree","В struct file_operations","В имени файла устройства"],"answer":1,"why":"Драйвер просит вывод по имени led, а номер задаёт свойство led-gpios. Поэтому один драйвер годится для разных плат."},
{"q":"probe вернул -EPROBE_DEFER. Что это значит?","options":["Железо сломано","Драйвер устарел и будет удалён из следующего ядра","Нужный ресурс ещё не готов, ядро попробует снова"],"answer":2,"why":"Порядок запуска драйверов не задан. Отложенная проба позволяет дождаться контроллера GPIO или питания."}
]
```

## Источники

- [Ядро: сборка внешних модулей](https://docs.kernel.org/kbuild/modules.html)
- [Ядро: platform-устройства и драйверы](https://docs.kernel.org/driver-api/driver-model/platform.html)
- [Ядро: GPIO для драйверов](https://docs.kernel.org/driver-api/gpio/consumer.html)
- [Ядро: почему нет стабильного внутреннего API](https://docs.kernel.org/process/stable-api-nonsense.html)
- [Raspberry Pi: заголовки и сборка ядра](https://www.raspberrypi.com/documentation/computers/linux_kernel.html)
