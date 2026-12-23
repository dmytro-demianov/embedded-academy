---
id: lnx-yocto
title: "Yocto: слои и рецепты"
minutes: 60
skills: [emblinux, linux, docker, bash]
summary: Научитесь читать слои и рецепты Yocto, создать свой слой с программой и собрать образ для QEMU.
---
В вакансиях embedded Linux слово Yocto встречается чаще, чем Buildroot. Причина простая: производители чипов отдают поддержку своих плат в виде слоёв Yocto, а большие компании выпускают десятки изделий из общей базы. Инструмент тяжёлый, и пугает он в основном словарём. С него и начнём.

## Словарь

- **Yocto Project** — проект-зонтик: инструменты, документация, релизы.
- **BitBake** — исполнитель задач. Читает рецепты, строит [[граф зависимостей :: Что после чего выполнять: библиотеку раньше программы, которой она нужна. Независимые ветви идут одновременно.]], запускает задачи параллельно.
- **Рецепт** (`.bb`) — как получить, собрать и разложить по пакетам одну программу.
- **Дополнение** (`.bbappend`) — правка чужого рецепта без изменения его файла.
- **Класс** (`.bbclass`) — общая логика: `cmake`, `systemd`, `kernel`.
- **Слой** (layer, `meta-*`) — каталог с рецептами и настройками на одну тему.
- **OpenEmbedded-Core** — базовый слой с основными рецептами.
- **Poky** — эталонный дистрибутив для проверки. Для изделия делают свой.
- **BSP-слой** — поддержка плат, например `meta-raspberrypi`.

Три переменные отвечают на три вопроса: `MACHINE` — для какой платы, `DISTRO` — по каким общим правилам, имя образа — что внутри. Их можно менять независимо. В этом и сила: тот же образ собирается для другой платы сменой одного слова.

:::analogy
Слои похожи на бандлы Symfony с переопределением: базовый даёт поведение, ваш слой меняет нужное, не трогая чужой код. `.bbappend` — это декоратор сервиса. Аналогия ломается на порядке: значение переменной складывается из многих файлов, и результат по одному файлу не угадать. Итог показывает `bitbake -e`.
:::

## Чем отличается от Buildroot

| | Buildroot | Yocto |
|---|---|---|
| Результат | образ целиком | образ и пакеты |
| Пересборка | вы решаете, что устарело | по хэшам входных данных, с кэшем |
| Много изделий | отдельные конфигурации | общие слои, разные `MACHINE` |
| Порог входа | вечер | недели |
| Диск | десятки гигабайт | больше сотни |

Для одного прибора и маленькой команды Buildroot обычно разумнее. Yocto окупается на линейке устройств и там, где производитель чипа поддерживает только его.

## Версии

Релизы выходят весной и осенью и носят имена. LTS живут четыре года: на декабрь 2026 года это 6.0 Wrynose (до апреля 2030) и 5.0 Scarthgap (до апреля 2028). Ветки всех слоёв должны совпадать по имени. Смешали `wrynose` и `scarthgap` — BitBake откажется работать или сборка упадёт.

Если в статье написано `git clone poky` и `source oe-init-build-env`, она про прежний порядок. В Wrynose основной путь — утилита `bitbake-setup`.

## Анатомия рецепта

```text
SUMMARY = "Hello from the academy"
LICENSE = "MIT"
LIC_FILES_CHKSUM = "file://${COMMON_LICENSE_DIR}/MIT;md5=0835ade698e0bcf8506ecda2f7b4f302"

SRC_URI = "file://hello.c"
S = "${UNPACKDIR}"

do_compile() {
    ${CC} ${CFLAGS} ${LDFLAGS} hello.c -o hello
}

do_install() {
    install -d ${D}${bindir}
    install -m 0755 hello ${D}${bindir}
}
```

- Имя файла `hello_1.0.bb` задаёт имя пакета и версию.
- `SRC_URI` — откуда брать исходники. Локальный файл ищется в папке рядом с рецептом.
- `UNPACKDIR` — куда они распакованы. В старых рецептах на этом месте `WORKDIR`, в новых версиях так уже нельзя.
- `${CC}` уже содержит нужный кросс-компилятор и [`--sysroot`](#/l/lnx-cross/что-такое-sysroot).
- `${D}` — временный корень. Без него команда запишет файл в систему, где идёт сборка.
- `LDFLAGS` обязателен: без него проверка качества пакета (QA) выдаст ошибку.

<svg viewBox="0 0 700 74" role="img" aria-label="Задачи рецепта: fetch, unpack, configure, compile, install, package" font-family="sans-serif" font-size="13" fill="currentColor">
<rect x="5.0" y="8" width="96.7" height="56" rx="6" fill="none" stroke="var(--accent)" stroke-width="1.5"/>
<text x="53.3" y="32" text-anchor="middle">fetch</text>
<text x="53.3" y="51" text-anchor="middle" font-size="12" fill="var(--muted)">скачать</text>
<path d="M104.7 36h14m-5 -4l5 4l-5 4" fill="none" stroke="var(--muted)" stroke-width="1.5"/>
<rect x="123.7" y="8" width="96.7" height="56" rx="6" fill="none" stroke="var(--line)" stroke-width="1.5"/>
<text x="172.0" y="32" text-anchor="middle">unpack</text>
<text x="172.0" y="51" text-anchor="middle" font-size="12" fill="var(--muted)">patch</text>
<path d="M223.3 36h14m-5 -4l5 4l-5 4" fill="none" stroke="var(--muted)" stroke-width="1.5"/>
<rect x="242.3" y="8" width="96.7" height="56" rx="6" fill="none" stroke="var(--line)" stroke-width="1.5"/>
<text x="290.7" y="41" text-anchor="middle">configure</text>
<path d="M342.0 36h14m-5 -4l5 4l-5 4" fill="none" stroke="var(--muted)" stroke-width="1.5"/>
<rect x="361.0" y="8" width="96.7" height="56" rx="6" fill="none" stroke="var(--line)" stroke-width="1.5"/>
<text x="409.3" y="41" text-anchor="middle">compile</text>
<path d="M460.7 36h14m-5 -4l5 4l-5 4" fill="none" stroke="var(--muted)" stroke-width="1.5"/>
<rect x="479.7" y="8" width="96.7" height="56" rx="6" fill="none" stroke="var(--line)" stroke-width="1.5"/>
<text x="528.0" y="32" text-anchor="middle">install</text>
<text x="528.0" y="51" text-anchor="middle" font-size="12" fill="var(--muted)">в ${D}</text>
<path d="M579.3 36h14m-5 -4l5 4l-5 4" fill="none" stroke="var(--muted)" stroke-width="1.5"/>
<rect x="598.3" y="8" width="96.7" height="56" rx="6" fill="none" stroke="var(--line)" stroke-width="1.5"/>
<text x="646.7" y="41" text-anchor="middle">package</text>
</svg>

Результат каждой задачи кэшируется по хэшу её входных данных. Это называется shared state (sstate). Изменили флаг — пересоберётся только то, что от него зависит.

## Рабочий путь на Apple Silicon

Документация просит много: не меньше 140 ГБ диска и 32 ГБ памяти для графического `core-image-sato`. Мы соберём `core-image-minimal`, ему нужно меньше, и ограничим число потоков. На Mac с 16 ГБ это медленно, но попробовать можно. Если есть доступ к серверу с Linux, берите его.

Хосты arm64 проект использует и в собственной автоматической проверке, поэтому контейнер запускаем [[нативный :: Под процессор самого Mac, arm64, без эмуляции x86.]]. BitBake отказывается работать от root и требует файловую систему с учётом регистра. Отсюда пользователь и том. В Docker Desktop поднимите лимит диска до 150 ГБ, памяти — до 12 ГБ.

`Dockerfile`:

```text
FROM debian:trixie
RUN apt-get update && apt-get install -y build-essential chrpath cpio \
    debianutils diffstat file gawk gcc git iputils-ping libacl1 libcrypt-dev \
    locales python3 python3-git python3-jinja2 python3-pexpect python3-pip \
    python3-subunit python3-websockets socat texinfo unzip wget xz-utils zstd \
 && echo "en_US.UTF-8 UTF-8" >> /etc/locale.gen && locale-gen \
 && useradd -m builder && mkdir /work && chown builder /work
ENV LANG=en_US.UTF-8
USER builder
WORKDIR /work
```

```bash
docker build -t embedded-yocto .
docker run -it --name embedded-yocto -v embedded-yocto:/work embedded-yocto bash
```

Внутри контейнера:

```bash
git clone -b 2.18 https://git.openembedded.org/bitbake
./bitbake/bin/bitbake-setup init --non-interactive \
    poky-wrynose poky distro/poky machine/qemuarm64
```

Ветка `2.18` — версия BitBake для Wrynose. Команда скачает слои и напечатает путь к каталогу сборки. Подключите окружение из него, путь подставьте свой:

```bash
source …/build/init-build-env
bitbake-config-build list-fragments
bitbake-config-build enable-fragment core/yocto/root-login-with-empty-password
```

В `conf/local.conf` добавьте ограничения:

```text
BB_NUMBER_THREADS = "4"
PARALLEL_MAKE = "-j 4"
INHERIT += "rm_work"
```

`rm_work` удаляет рабочие файлы пакета сразу после сборки и сильно экономит диск. Скачивать готовые артефакты вместо сборки позволяет фрагмент `core/yocto/sstate-mirror-cdn`; он полезен при быстрой и стабильной сети.

```bash
bitbake core-image-minimal
runqemu qemuarm64 nographic slirp snapshot
```

`slirp` — сеть без прав root, `snapshot` — не сохранять изменения диска. Логин — `root`, выход — `Ctrl-A`, `X`.

:::note
Команды взяты из руководства и настроек ветки Wrynose. Полную сборку при подготовке урока не запускали.
:::

## Свой слой

```bash
bitbake-layers create-layer ../layers/meta-academy
bitbake-layers add-layer ../layers/meta-academy
mkdir -p ../layers/meta-academy/recipes-apps/hello/files
```

Положите `hello_1.0.bb` в `recipes-apps/hello/`, а `hello.c` — в `files/`. Добавьте пакет в образ, в `local.conf`:

```text
IMAGE_INSTALL:append = " hello"
```

Пробел после кавычки обязателен: `:append` просто склеивает строки. Для изделия вместо `local.conf` делают свой рецепт образа в слое: `local.conf` остаётся на машине разработчика и в git обычно не попадает.

:::more Чем `:append` отличается от `+=`?
`+=` срабатывает сразу, в том месте, где написано. Если позже другой файл присвоит переменной значение через `=`, ваша добавка исчезнет.

`:append` BitBake откладывает: сначала прочитает все файлы и выполнит все присваивания, а потом приклеит хвост. Поэтому добавка сохраняется, где бы она ни стояла. Плата за это — строка клеится как есть, без пробела: `core-image` и `hello` превратились бы в `core-imagehello`.
:::

Плату Raspberry Pi добавляют так же: клонируют `meta-raspberrypi` ветки `wrynose`, подключают слой и включают фрагмент `machine/raspberrypi5`. Для Wi-Fi и Bluetooth потребуется явно [[принять лицензию :: Код для Wi-Fi-чипа производитель отдаёт только готовым файлом и на своих условиях.]] прошивки в `LICENSE_FLAGS_ACCEPTED`, порядок описан в Quick Build.

## Чем искать ошибки

| Вопрос | Команда |
|---|---|
| Откуда взялось значение переменной | `bitbake-getvar -r hello SRC_URI` |
| Какие слои подключены | `bitbake-layers show-layers` |
| Кто дополняет рецепт | `bitbake-layers show-appends` |
| Пересобрать одну программу | `bitbake -c cleansstate hello && bitbake hello` |
| Войти в среду сборки пакета | `bitbake -c devshell hello` |

Полный лог упавшей задачи — в файле `log.do_compile`, путь BitBake печатает сам. Читайте его с первой ошибки, а не с последней строки.

## Типичные ошибки

- Править рецепт в чужом слое. При обновлении правка пропадёт, для этого есть `.bbappend`.
- Использовать `+=` вместо `:append` в `local.conf`: порядок присваиваний может стереть ваше значение.
- Брать `SRCREV = "${AUTOREV}"` в изделии. Сборка перестаёт быть [[повторяемой :: Собрали через год тот же коммит — получили тот же образ. С AUTOREV каждый раз берётся последняя версия чужого кода.]].
- Держать `/work` на диске Mac: BitBake проверит регистр и остановится.
- Закрыть глаза на QA-предупреждения. Чаще всего они указывают на настоящую ошибку.

:::task Слой с программой
Железо не нужно, нужны место на диске и терпение.

1. Соберите `core-image-minimal` для `qemuarm64` и войдите в систему.
2. Создайте `meta-academy` с рецептом `hello`.
3. Соберите сначала только `bitbake hello`, потом образ.
4. Измените текст в `hello.c`, пересоберите и посмотрите, сколько задач BitBake взял из кэша.

Если диска не хватает, выполните шаги 2 и 3 на бумаге: напишите рецепт и объясните каждую строку.

Готово, когда `hello` печатает текст внутри QEMU или вы можете без подсказки объяснить `S`, `D`, `SRC_URI` и `IMAGE_INSTALL`.
:::

:::answer Частые причины неудачи
- `Nothing PROVIDES 'hello'` — слой не подключён или рецепт лежит не по шаблону `recipes-*/*/*.bb`.
- `do_fetch` не находит файл — `hello.c` должен быть в `files/` или `hello/` рядом с рецептом.
- Пакет собран, но в образе его нет — забыт пробел в `IMAGE_INSTALL:append`.
- Процесс убит без объяснений — кончилась память. Уменьшите число потоков.
:::

```quiz
[
{"q":"Нужно изменить один флаг сборки в рецепте из чужого слоя. Как правильно?","options":["Исправить файл в чужом слое и записать это","Скопировать весь чужой слой","Создать .bbappend в своём слое"],"answer":2,"why":"Дополнение живёт в вашем слое и накладывается сверху. Чужой слой можно спокойно обновлять."},
{"q":"Что задаёт MACHINE?","options":["Плату, для которой собирают","Компьютер, на котором идёт сборка","Список программ в образе"],"answer":0,"why":"MACHINE выбирает архитектуру, ядро, загрузчик и DTB. Набор программ задаёт рецепт образа."},
{"q":"Зачем в do_install писать ${D}${bindir}, а не /usr/bin?","options":["Так короче","D — это временный корень, из которого делают пакет","Иначе компилятор не найдёт заголовки и библиотеки"],"answer":1,"why":"Файлы сначала собирают в отдельном каталоге. Путь без D указывал бы на систему, где идёт сборка."},
{"q":"Почему повторная сборка после мелкой правки короткая?","options":["BitBake при повторном запуске пропускает проверку качества пакетов","Собирается только ядро","Задачи с прежними входными данными берутся из sstate"],"answer":2,"why":"Для каждой задачи считается хэш всех её входов. Совпал — результат берётся из кэша."}
]
```

## Источники

- [Yocto Project Quick Build](https://docs.yoctoproject.org/brief-yoctoprojectqs/index.html)
- [Yocto: работа со слоями](https://docs.yoctoproject.org/dev-manual/layers.html)
- [Yocto: новый рецепт](https://docs.yoctoproject.org/dev-manual/new-recipe.html)
- [Yocto: релизы и сроки поддержки](https://www.yoctoproject.org/development/releases/)
