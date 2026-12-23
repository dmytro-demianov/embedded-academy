---
id: linux-driver-image
title: Свой образ Linux с драйвером датчика
level: 5
hours: 45
hardware: [Raspberry Pi 4 или Zero 2 W, карта microSD, датчик света BH1750, адаптер USB–UART на 3.3 В, компьютер или виртуальная машина с Linux]
skills: [c, linux, emblinux, kernel, uboot, sbc, i2c, bash]
lessons: [bus-i2c, lnx-overview, lnx-boot, lnx-cross, lnx-userspace, lnx-devicetree, lnx-driver, lnx-buildroot, lnx-ipc]
noterms: [Cache]
summary: Образ, собранный из исходников, в котором ваш модуль ядра отдаёт освещённость через стандартный интерфейс IIO.
---
## Что получится

Одна команда собирает образ карты. Плата с ним грузится за секунды, сама поднимает ваш драйвер и сервис. Приложение читает освещённость из файла в `/sys`, не зная, какая микросхема стоит на шине.

Обычный дистрибутив на Raspberry Pi удобен для опытов, но не для изделия: состав меняется с каждым обновлением. В [Buildroot](https://buildroot.org/downloads/manual/manual.html) вы сами решаете, что попадёт в систему, и можете собрать её заново.

:::analogy
Конфигурация Buildroot — это Dockerfile и lock-файл для целой системы: версии ядра, библиотек и компилятора закреплены в репозитории. Разница в том, что слоёв и кеша по слоям нет: после смены параметров пакеты приходится пересобирать, иногда целиком.
:::

## Железо и схема

| Raspberry Pi | Куда | Назначение |
|---|---|---|
| контакт 1 (3V3) | BH1750 VCC | питание |
| контакт 6 (GND) | BH1750 GND, ADDR | земля, адрес 0x23 |
| контакт 3 (GPIO2) | BH1750 SDA | данные |
| контакт 5 (GPIO3) | BH1750 SCL | такты |
| контакт 8 (GPIO14) | USB–UART RX | консоль |
| контакт 10 (GPIO15) | USB–UART TX | консоль |
| контакт 14 (GND) | USB–UART GND | земля |

```wiring
{
  "title": "BH1750 и консоль UART к Raspberry Pi",
  "board": "rpi",
  "rows": 8,
  "use": {"GPIO2": "I2C1_SDA", "GPIO3": "I2C1_SCL", "GPIO14": "UART_TXD", "GPIO15": "UART_RXD"},
  "parts": [
    {"id": "bh", "type": "bh1750", "at": "h3"},
    {"id": "con", "type": "usbuart"}
  ],
  "wires": [
    ["контакт 1", "L+1"], ["контакт 6", "L-2"], ["L+3", "f3"], ["L-4", "f4"],
    ["GPIO3", "f5"], ["GPIO2", "f6"], ["L-7", "f7"], ["GPIO14", "con.RX"],
    ["GPIO15", "con.TX"], ["контакт 14", "con.GND"]
  ]
}
```

:::warning
Выводы Raspberry Pi не переносят 5 В. Адаптер USB–UART берите с уровнями 3,3 В, а его провод питания не подключайте.
:::

## Этап 1. Система в QEMU

Buildroot работает на Linux. На Mac поднимите виртуальную машину с Linux и собирайте на её собственном диске: общая папка macOS по умолчанию не различает регистр имён, и сборка ломается. Отведите не меньше 30 ГБ.

```bash
make qemu_aarch64_virt_defconfig
make
ls output/images
```

- [ ] **Этап 1. Первый запуск.** **Готово, когда** система грузится в QEMU до приглашения входа, а вы можете назвать каждый файл в `output/images`. Плата не нужна.

## Этап 2. Та же система на плате

Возьмите готовую конфигурацию: `raspberrypi4_64_defconfig` или `raspberrypizero2w_64_defconfig`. Свои файлы держите отдельно, в дереве `BR2_EXTERNAL`, а не внутри Buildroot.

```text
academy/
  external.desc            имя дерева
  external.mk
  Config.in
  configs/                 ваш defconfig
  board/overlay/           файлы поверх корневой системы
  package/bh1750-academy/  драйвер
```

Шина I²C в готовой конфигурации не включена: добавьте `dtparam=i2c_arm=on` в свой `config.txt`, пакет `i2c-tools` и загрузите модуль `i2c-dev`.

- [ ] **Этап 2. Консоль на плате.** **Готово, когда** плата грузится с вашей карты, видна консоль UART, а `i2cdetect -y 1` показывает адрес 0x23. Нужны плата, датчик и адаптер.

Запись образа командой `dd` стирает диск. Дважды сверьте имя устройства.

## Этап 3. Драйвер

В ядре уже есть драйвер `bh1750`. Напишите свой упрощённый с другим `compatible`, чтобы они не спорили за устройство, а потом сравните с настоящим.

Подсистема IIO создана для датчиков. Она сама сделает файлы `in_illuminance_raw` и `in_illuminance_scale`. Датчик отдаёт 16 бит, люксы — это сырое значение, делённое на 1,2.

```c
#include <linux/delay.h>
#include <linux/i2c.h>
#include <linux/iio/iio.h>
#include <linux/module.h>
#include <linux/mutex.h>

#define CMD_ONE_TIME_H_RES 0x20

struct academy_light {
	struct i2c_client *client;
	struct mutex lock; /* команда и чтение — одна операция */
};

static int academy_light_read(struct academy_light *st, int *val)
{
	__be16 raw;
	int ret;

	mutex_lock(&st->lock);
	ret = i2c_smbus_write_byte(st->client, CMD_ONE_TIME_H_RES);
	if (ret < 0)
		goto out;
	msleep(180);
	ret = i2c_master_recv(st->client, (char *)&raw, sizeof(raw));
	if (ret == sizeof(raw)) {
		*val = be16_to_cpu(raw);
		ret = 0;
	} else if (ret >= 0) {
		ret = -EIO;
	}
out:
	mutex_unlock(&st->lock);
	return ret;
}

static int academy_light_read_raw(struct iio_dev *indio, struct iio_chan_spec const *chan,
				  int *val, int *val2, long mask)
{
	int ret;

	switch (mask) {
	case IIO_CHAN_INFO_RAW:
		ret = academy_light_read(iio_priv(indio), val);
		return ret ? ret : IIO_VAL_INT;
	case IIO_CHAN_INFO_SCALE:
		*val = 0;
		*val2 = 833333; /* 1 / 1,2 */
		return IIO_VAL_INT_PLUS_MICRO;
	default:
		return -EINVAL;
	}
}

static const struct iio_info academy_light_info = {
	.read_raw = academy_light_read_raw,
};

static const struct iio_chan_spec academy_light_channels[] = {
	{
		.type = IIO_LIGHT,
		.info_mask_separate = BIT(IIO_CHAN_INFO_RAW) | BIT(IIO_CHAN_INFO_SCALE),
	},
};

static int academy_light_probe(struct i2c_client *client)
{
	struct academy_light *st;
	struct iio_dev *indio;

	indio = devm_iio_device_alloc(&client->dev, sizeof(*st));
	if (!indio)
		return -ENOMEM;

	st = iio_priv(indio);
	st->client = client;
	mutex_init(&st->lock);

	indio->name = "academy-light";
	indio->info = &academy_light_info;
	indio->channels = academy_light_channels;
	indio->num_channels = ARRAY_SIZE(academy_light_channels);
	indio->modes = INDIO_DIRECT_MODE;

	return devm_iio_device_register(&client->dev, indio);
}

static const struct of_device_id academy_light_of_match[] = {
	{ .compatible = "academy,light" },
	{ }
};
MODULE_DEVICE_TABLE(of, academy_light_of_match);

static struct i2c_driver academy_light_driver = {
	.driver = {
		.name = "academy-light",
		.of_match_table = academy_light_of_match,
	},
	.probe = academy_light_probe,
};
module_i2c_driver(academy_light_driver);

MODULE_DESCRIPTION("Учебный драйвер датчика света");
MODULE_LICENSE("GPL");
```

:::note
Этот драйвер написан по документации ядра и образцу `drivers/iio/light/bh1750.c`, но при подготовке проекта не собирался и на плате не проверялся. Сверьте сигнатуры со своей версией ядра.
:::

Узел в Device Tree связывает адрес на шине с драйвером:

```dts
&i2c1 {
    status = "okay";
    light-sensor@23 {
        compatible = "academy,light";
        reg = <0x23>;
    };
};
```

- [ ] **Этап 3. Модуль.** Соберите модуль пакетом Buildroot на основе `kernel-module`. **Готово, когда** модуль грузится сам по записи в Device Tree, показания меняются от фонарика, 100 циклов загрузки и выгрузки не оставляют ошибок в `dmesg`, а чтение при снятом датчике возвращает ошибку. Проверьте код скриптом `checkpatch.pl`.

## Этап 4. Изделие

- [ ] **Этап 4. Готовый образ.** Добавьте сервис, который читает датчик и пишет в MQTT или в файл. Сделайте корневую систему доступной только для чтения, данные вынесите на отдельный раздел. **Готово, когда** чистый клон репозитория собирается одной командой, образ переживает 20 отключений питания подряд, а в README записаны размер образа и время от включения до первого показания.

## Типичные проблемы

- **`invalid module format`.** Модуль собран под другую версию или конфигурацию ядра.
- **`probe` не вызывается.** Не совпал `compatible`, узел выключен или Device Tree не тот, который загрузил загрузчик. Смотрите `/proc/device-tree`.
- **Правка конфигурации не попала в образ.** Buildroot не отслеживает все зависимости. Пересоберите пакет через `make <пакет>-rebuild` или всё с `make clean`.
- **В консоли тишина.** Перепутаны RX и TX или консоль ядра настроена на другой порт.

## Как усложнить

- Буферный режим IIO с меткой времени.
- Обновление с двумя корневыми разделами и откатом.
- Тот же образ на [Yocto](#/l/lnx-yocto) и сравнение времени сборки.
- Профилирование загрузки: на что уходит каждая секунда.

## Что показать в README

- Команду полной сборки и версии Buildroot и ядра.
- Дерево `BR2_EXTERNAL` с пояснением каждого файла.
- Журнал загрузки с отметками времени.
- Сравнение вашего драйвера с драйвером из ядра: чего у вас нет и почему.
