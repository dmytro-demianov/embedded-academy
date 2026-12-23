# Embedded Academy

Локальная платформа для самообучения embedded: 114 уроков, проекты, интерактивы, карточки и требования вакансий с DOU. Работает без сети.

Сайт: https://dmytro-demianov.github.io/embedded-academy/ — обновляется после каждого пуша в `main` (`.github/workflows/pages.yml`).

```bash
npm install      # один раз
npm run build    # собирает dist/index.html — открывается двойным кликом
npm start        # сборка и http://127.0.0.1:4170
npm run check    # контент против контракта FORMAT.md, код выхода 1 при ошибках
npm run smoke    # все страницы в headless Chrome; нужен playwright-core, путь — в переменной PLAYWRIGHT
```

После правок в `content/`, `src/` или `research/` нужна новая сборка. Чего ещё нет — на страницах помечено «готовится».

## Прогресс
Хранится в localStorage браузера, отдельно для `file://` и для `127.0.0.1:4170`. Выгрузка и загрузка файла — внизу страницы «Сегодня».

## Где что лежит
- `curriculum.json` — модули и порядок уроков; `FORMAT.md` — формат уроков.
- `content/projects/<id>.md` — frontmatter `title, summary, level, hours, budget, skills`; этапы — строки `- [ ] …`.
- `content/plan.md` — маршрут на странице «Сегодня».
- `content/interview.json` — `[{id, topic, level, q, a, lesson}]`: `topic` — id модуля, `level` — junior, middle или senior.
- `content/glossary.json` — `[{term, full, ru, def, lesson}]`.
- `content/sources.json` — `[{title, author, kind, lang, level, free, url, why, modules, start}]`: `start` выносит источник в «С чего начать», `free: false` — пометка «платно».
- `labs/<урок>/` — задания на C; если есть `Makefile`, урок покажет команду запуска.
- `research/market.json` — делает `python3 research/analyze.py`.

В `q`, `a`, `def`, `why` работает Markdown, HTML экранируется.

## Клавиши
`/` — поиск, `↑` `↓` `Enter` — по результатам. В карточках `Пробел` открывает ответ, `1` — не помню, `2` — помню.
