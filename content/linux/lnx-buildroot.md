---
id: lnx-buildroot
title: "Buildroot: свой образ"
minutes: 60
skills: [emblinux, linux, docker, gcc]
summary: Научитесь собирать на Mac минимальный Linux с собственной программой и запускать его в QEMU.
---
Прибор работает на Raspberry Pi OS: рабочий стол, сотни пакетов, минута до запуска. Клиенту нужны одна программа и сеть. Можно удалять лишнее руками, но тогда никто не повторит этот образ через год. Нужен обратный путь: начать с пустоты и описать в файле всё, что входит в систему.

Buildroot делает именно это. Он берёт один файл настроек, скачивает исходники, собирает кросс-компилятор, ядро, программы и выдаёт готовый образ диска.

## Как устроен

Это набор Makefile и меню настроек Kconfig, того же, что у ядра.

<svg viewBox="0 0 700 74" role="img" aria-label="Конвейер Buildroot: defconfig, тулчейн, пакеты, rootfs, образ" font-family="sans-serif" font-size="13" fill="currentColor">
<rect x="5.0" y="8" width="120.4" height="56" rx="6" fill="none" stroke="var(--accent)" stroke-width="1.5"/>
<text x="65.2" y="32" text-anchor="middle">defconfig</text>
<text x="65.2" y="51" text-anchor="middle" font-size="12" fill="var(--muted)">что собрать</text>
<path d="M128.4 36h14m-5 -4l5 4l-5 4" fill="none" stroke="var(--muted)" stroke-width="1.5"/>
<rect x="147.4" y="8" width="120.4" height="56" rx="6" fill="none" stroke="var(--line)" stroke-width="1.5"/>
<text x="207.6" y="32" text-anchor="middle">Тулчейн</text>
<text x="207.6" y="51" text-anchor="middle" font-size="12" fill="var(--muted)">output/host</text>
<path d="M270.8 36h14m-5 -4l5 4l-5 4" fill="none" stroke="var(--muted)" stroke-width="1.5"/>
<rect x="289.8" y="8" width="120.4" height="56" rx="6" fill="none" stroke="var(--line)" stroke-width="1.5"/>
<text x="350.0" y="32" text-anchor="middle">Пакеты</text>
<text x="350.0" y="51" text-anchor="middle" font-size="12" fill="var(--muted)">output/build</text>
<path d="M413.2 36h14m-5 -4l5 4l-5 4" fill="none" stroke="var(--muted)" stroke-width="1.5"/>
<rect x="432.2" y="8" width="120.4" height="56" rx="6" fill="none" stroke="var(--line)" stroke-width="1.5"/>
<text x="492.4" y="32" text-anchor="middle">Rootfs</text>
<text x="492.4" y="51" text-anchor="middle" font-size="12" fill="var(--muted)">output/target</text>
<path d="M555.6 36h14m-5 -4l5 4l-5 4" fill="none" stroke="var(--muted)" stroke-width="1.5"/>
<rect x="574.6" y="8" width="120.4" height="56" rx="6" fill="none" stroke="var(--line)" stroke-width="1.5"/>
<text x="634.8" y="32" text-anchor="middle">Образ</text>
<text x="634.8" y="51" text-anchor="middle" font-size="12" fill="var(--muted)">output/images</text>
</svg>

- **defconfig** — короткий файл отличий от значений по умолчанию. Его хранят в git.
- **`.config`** — полная развёрнутая конфигурация, её создаёт make.
- **`output/host`** — кросс-компилятор и [sysroot](#/l/lnx-cross/что-такое-sysroot).
- **`output/target`** — почти готовый корень. Без прав и [[файлов устройств :: Файлы в `/dev`: через них программа обращается к железу. Создать их обычный пользователь не может.]], поэтому копировать его на карту напрямую нельзя.
- **`output/images`** — то, что записывают на носитель.

Пакетного менеджера на устройстве нет. Систему обновляют целиком, новым образом.

:::more Почему не поставить apt?
На сервере пакеты обновляют по одному, и за годы две одинаковые машины становятся разными. Для тысячи приборов в поле это беда: невозможно проверить каждое сочетание версий.

Когда образ единый, состояние прибора описывается одним номером. Проверили версию 2.4 на столе — в поле ровно она. Отключение питания посреди обновления тоже проще пережить: новый образ пишут рядом и переключаются одним действием.
:::

:::analogy
Buildroot похож на Dockerfile с `FROM scratch`: один файл описывает всю систему, результат неизменяемый. Аналогия ломается на кэше. Docker сам видит, какой слой устарел, а Buildroot не отслеживает последствия изменений. Убрали пакет из настроек — его файлы останутся в образе до полной пересборки.
:::

Корень собирают из небольших частей. Вместо десятков утилит GNU стоит BusyBox: одна программа, которая откликается на имена `ls`, `sh`, `mount` и сотню других. Она же по умолчанию служит [[init :: Первый процесс системы: запускает остальные и подбирает завершившиеся.]]. systemd можно выбрать в меню, но образ заметно вырастет. Поэтому не удивляйтесь, если привычного ключа у команды нет.

## Версии

Релизы выходят четыре раза в год, номер — год и месяц. Для изделия берут LTS: на декабрь 2026 года это ветка 2025.02 с поддержкой до марта 2028 года. Точку выпуска смотрите на странице загрузки, в примерах — 2025.02.21.

## Рабочий путь на Apple Silicon

Buildroot работает только на Linux. Проект публикует образ контейнера для своей [[CI :: Автоматическая сборка и проверка на сервере проекта после каждого изменения.]], и он есть под arm64. Две особенности Mac:

- Исходники и `output` держите в **томе Docker**, а не в папке macOS. Файловая система Mac обычно не различает регистр букв, а сборке ядра и ряда пакетов это необходимо. Том ещё и быстрее.
- Часть готовых внешних тулчейнов, например Bootlin, работает только на x86-64. На arm64 проще оставить вариант по умолчанию: Buildroot соберёт компилятор сам. Это дольше, но один раз.

На диске Docker освободите не меньше 20 ГБ, памяти дайте от 8 ГБ.

## Своё — отдельно от чужого

Не правьте исходники Buildroot. Своё держат в отдельном дереве, его подключают переменной `BR2_EXTERNAL`. Создайте на Mac такую структуру:

```text
academy/
├── external.desc
├── external.mk
├── Config.in
├── configs/academy_qemu_defconfig
├── board/linux.fragment
└── package/blink/
    ├── Config.in
    ├── blink.mk
    └── src/blink.c
```

`external.desc` — имя дерева, из него получится переменная `BR2_EXTERNAL_ACADEMY_PATH`:

```text
name: ACADEMY
desc: Learning tree
```

`external.mk`:

```text
include $(sort $(wildcard $(BR2_EXTERNAL_ACADEMY_PATH)/package/*/*.mk))
```

`Config.in`:

```text
source "$BR2_EXTERNAL_ACADEMY_PATH/package/blink/Config.in"
```

`package/blink/Config.in` — пункт меню и зависимости:

```text
config BR2_PACKAGE_BLINK
	bool "blink"
	depends on BR2_TOOLCHAIN_HEADERS_AT_LEAST_5_10
	depends on !BR2_PACKAGE_LIBGPIOD
	select BR2_PACKAGE_LIBGPIOD2
	help
	  Blink a GPIO line with libgpiod v2.
```

`package/blink/blink.mk` — рецепт. Отступы внутри `define` — табуляция:

```text
BLINK_VERSION = 1.0
BLINK_SITE = $(BR2_EXTERNAL_ACADEMY_PATH)/package/blink/src
BLINK_SITE_METHOD = local
BLINK_DEPENDENCIES = libgpiod2

define BLINK_BUILD_CMDS
	$(TARGET_CC) $(TARGET_CFLAGS) $(TARGET_LDFLAGS) \
		-o $(@D)/blink $(@D)/blink.c -lgpiod
endef

define BLINK_INSTALL_TARGET_CMDS
	$(INSTALL) -D -m 0755 $(@D)/blink $(TARGET_DIR)/usr/bin/blink
endef

$(eval $(generic-package))
```

Файл `blink.c` возьмите из урока про [GPIO из userspace](#/l/lnx-userspace/gpio-только-через-gpiochip) без изменений.

Железа в QEMU нет, зато в ядре есть симулятор GPIO. Включим его [[фрагментом настроек :: Несколько строк, которые накладывают поверх основной конфигурации ядра.]] `board/linux.fragment`:

```text
CONFIG_GPIOLIB=y
CONFIG_GPIO_CDEV=y
CONFIG_CONFIGFS_FS=y
CONFIG_GPIO_SIM=y
```

## Сборка

```bash
IMG=registry.gitlab.com/buildroot.org/buildroot/base:20250218.2110
docker volume create embedded-br
docker run --rm -u root -v embedded-br:/work $IMG chown br-user:br-user /work
docker run -it --rm -v embedded-br:/work -v "$PWD/academy":/academy -w /work $IMG bash
```

Дальше внутри контейнера:

```bash
curl -LO https://buildroot.org/downloads/buildroot-2025.02.21.tar.xz
tar xf buildroot-2025.02.21.tar.xz && cd buildroot-2025.02.21

# основа — готовая конфигурация для QEMU arm64
cp configs/qemu_aarch64_virt_defconfig /tmp/base
{ grep -v BR2_ROOTFS_POST_SCRIPT_ARGS /tmp/base
  cat <<'EOF'
BR2_ROOTFS_POST_SCRIPT_ARGS="qemu_aarch64_virt_defconfig"
BR2_LINUX_KERNEL_CONFIG_FRAGMENT_FILES="$(BR2_EXTERNAL_ACADEMY_PATH)/board/linux.fragment"
BR2_PACKAGE_LIBGPIOD2=y
BR2_PACKAGE_LIBGPIOD2_TOOLS=y
BR2_PACKAGE_BLINK=y
EOF
} > /academy/configs/academy_qemu_defconfig

make BR2_EXTERNAL=/academy academy_qemu_defconfig
make 2>&1 | tee build.log
output/images/start-qemu.sh
```

Если запись в `/academy` запрещена, создайте defconfig на Mac руками. Первая сборка идёт долго, от получаса до нескольких часов: собирается даже компилятор и сам QEMU. Скачанное лежит в `dl/`, готовое — в томе, поэтому повторные сборки короче.

Логин в системе — `root` без пароля. Выход из QEMU — `Ctrl-A`, затем `X`.

## Виртуальный светодиод

Внутри запущенной системы создайте контроллер на 32 линии и мигните:

```bash
mount -t configfs none /sys/kernel/config
cd /sys/kernel/config/gpio-sim
mkdir -p demo/bank0
echo 32 > demo/bank0/num_lines
echo 1 > demo/live
cat demo/bank0/chip_name

blink &
for i in 1 2 3 4 5 6; do
  cat /sys/devices/platform/gpio-sim.*/gpiochip*/sim_gpio17/value
  usleep 250000
done
```

Должны чередоваться единицы и нули. Симулятор стал `gpiochip0`, если других контроллеров нет. Иначе поправьте имя в `blink.c` по значению `chip_name`.

:::note
Рецепты и команды сверены с руководством и исходниками ветки 2025.02. Полная сборка этого примера при подготовке урока не запускалась.
:::

## Что пересобирать

| Что изменили | Команда |
|---|---|
| Исходник своего пакета | `make blink-rebuild all` |
| Настройки ядра | `make linux-reconfigure all` |
| Файлы в overlay | `make` |
| Добавили пакет | `make` |
| Удалили пакет, сменили архитектуру или тулчейн | `make clean all` |

Настраивать удобно через `make menuconfig`, а потом сохранить отличия командой `make savedefconfig BR2_DEFCONFIG=/academy/configs/academy_qemu_defconfig`.

Свои файлы, например `/etc/network/interfaces`, кладут в каталог и указывают его в `BR2_ROOTFS_OVERLAY`. Он копируется поверх корня в конце сборки.

## На настоящую плату

Для Raspberry Pi есть `raspberrypi4_64_defconfig` и `raspberrypi5_defconfig`. Результат — `output/images/sdcard.img`. Его забирают из тома через `docker cp` или общую папку и пишут на карту программой Raspberry Pi Imager.

:::warning
Запись образа стирает весь носитель. Если пишете через `dd`, трижды сверьте номер диска в `diskutil list`: ошибка в одной цифре уничтожит данные Mac. Imager показывает только съёмные накопители и поэтому безопаснее.
:::

Перед выпуском изделия выполните `make legal-info`: Buildroot соберёт лицензии и исходники пакетов. Для [[GPL :: Лицензия с условием: отдали кому-то программу — предоставьте и её исходники со своими изменениями.]]-программ это не вежливость, а обязанность.

## Типичные ошибки

- Хранить `.config` вместо defconfig: в нём тысячи строк, и отличия не видны.
- Править файлы в `output/target`. Следующая чистая сборка всё сотрёт.
- Оставить root без пароля в изделии.
- Собирать в папке macOS и получить странные ошибки ядра из-за регистра имён.

:::task Образ со своей программой
Железо не нужно. Время — вечер, большую часть работает компьютер.

1. Соберите образ по уроку и войдите в систему.
2. Помигайте виртуальной линией.
3. Измените период в `blink.c`, выполните `make blink-rebuild all` и проверьте.
4. Посмотрите размер `output/images/rootfs.ext4` и вывод `du -sh output/target`.

Готово, когда изменённая программа работает в пересобранном образе, а папку `academy` можно отдать коллеге и он получит то же самое.
:::

:::answer Если что-то не так
- `blink: not found` — пакет не включён: проверьте `grep BLINK .config`. Зависимость не выполнена — строка пропадёт молча.
- Нет `/sys/kernel/config/gpio-sim` — фрагмент не попал в ядро: `make linux-reconfigure all`.
- Нет `start-qemu.sh` — скрипт ищет команду по имени defconfig, поэтому в примере задан `BR2_ROOTFS_POST_SCRIPT_ARGS`.
:::

```quiz
[
{"q":"Вы убрали пакет из настроек и выполнили make. Что с его файлами?","options":["Удалены из образа при ближайшем make","Остались, нужна полная пересборка","Перенесены в output/host"],"answer":1,"why":"Buildroot не знает, какой пакет положил какой файл. Удаление работает только через make clean all."},
{"q":"Зачем нужен BR2_EXTERNAL?","options":["Чтобы хранить своё отдельно и легко обновлять Buildroot","Чтобы собирать быстрее за счёт общего кэша пакетов","Чтобы скачивать пакеты с GitHub"],"answer":0,"why":"Свои пакеты, конфигурации и файлы плат живут в отдельном репозитории, а Buildroot остаётся нетронутым."},
{"q":"Почему сборка лежит в томе Docker, а не в папке Mac?","options":["Docker Desktop не умеет подключать папки Mac к контейнеру","Тома шифруются","Там различается регистр имён и быстрее диск"],"answer":2,"why":"В исходниках ядра есть файлы, имена которых отличаются только регистром. На обычном диске Mac они затрут друг друга."},
{"q":"Что из этого хранят в git?","options":["defconfig и дерево academy","Каталог output","Файл .config и каталог dl"],"answer":0,"why":"Из defconfig и своего дерева воспроизводится всё остальное."}
]
```

## Источники

- [Руководство Buildroot](https://buildroot.org/downloads/manual/manual.html)
- [Buildroot: версии и сроки поддержки](https://buildroot.org/download.html)
- [Ядро: симулятор GPIO](https://docs.kernel.org/admin-guide/gpio/gpio-sim.html)
