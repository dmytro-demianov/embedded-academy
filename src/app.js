// Интерфейс: hash-роутинг, прогресс в localStorage. Данные собирает scripts/build.mjs.
const D = JSON.parse(document.getElementById('data').textContent)
const LESSONS = D.modules.flatMap(m => m.lessons.map(l => D.lessons[l.id] ?? { ...l, draft: true }))
const LESSON = Object.fromEntries(LESSONS.map(l => [l.id, l]))
const MODULE = Object.fromEntries(D.modules.map(m => [m.id, m]))
const PROJECT = Object.fromEntries(D.projects.map(p => [p.id, p]))
const M = D.market
const DEMAND = Object.fromEntries((M?.groups ?? []).flatMap(g => g.skills.map(s => [s.id, { ...s, group: g.group }])))
const skillName = id => DEMAND[id]?.name ?? D.skills[id] ?? id
let widgets = {}

/* ---------- мелочи ---------- */
const $ = (s, el = document) => el.querySelector(s)
const $$ = (s, el = document) => [...el.querySelectorAll(s)]
const raw = s => ({ raw: String(s ?? '') })
const val = v => Array.isArray(v) ? v.map(val).join('') : v == null || v === false ? '' : v.raw ?? String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`)
// Всё подставленное экранируется, кроме raw() и вложенных html``.
const html = (s, ...v) => raw(s.reduce((a, x, i) => a + val(v[i - 1]) + x))
const plural = (n, one, few, many) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many}`
const strip = h => { const t = document.createElement('template'); t.innerHTML = h; return t.content.textContent.replace(/\s+/g, ' ').trim() }
const safeUrl = u => /^https?:\/\//.test(u) ? u : '#/market'
const today = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 6e4) / 864e5)
const ICON = {
  search: '<circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3.5 3.5"/>',
  menu: '<path d="M2 4.5h12M2 8h12M2 11.5h12"/>',
  check: '<path d="m3 8.5 3.2 3L13 4.5"/>',
  cross: '<path d="m4 4 8 8M12 4l-8 8"/>',
  ext: '<path d="M6 3H3v10h10v-3M9 3h4v4M13 3 7.5 8.5"/>',
  theme: '<circle cx="8" cy="8" r="5.5"/><path d="M8 2.5v11a5.5 5.5 0 0 0 0-11" fill="currentColor"/>',
}
const icon = n => raw(`<svg class="i" viewBox="0 0 16 16" aria-hidden="true">${ICON[n]}</svg>`)

/* ---------- прогресс ---------- */
const KEY = 'embedded-academy'
const isObj = x => x && typeof x === 'object' && !Array.isArray(x)
// Чужой или повреждённый файл не должен ломать страницы: берём только поля нужного вида.
function clean(x) {
  const pick = (o, ok) => Object.fromEntries(Object.entries(isObj(o) ? o : {}).filter(([, v]) => ok(v)))
  return {
    done: pick(x?.done, Number.isFinite),
    notes: pick(x?.notes, v => typeof v === 'string'),
    quiz: pick(x?.quiz, v => isObj(v) && Number.isFinite(v.right) && Number.isFinite(v.total)),
    steps: pick(x?.steps, v => Array.isArray(v) && v.every(Number.isInteger)),
    cards: pick(x?.cards, v => isObj(v) && Number.isInteger(v.box) && Number.isInteger(v.due)),
    last: typeof x?.last === 'string' ? x.last : '',
    theme: ['light', 'dark'].includes(x?.theme) ? x.theme : '',
  }
}
let stored = true
function load() { try { return clean(JSON.parse(localStorage.getItem(KEY) || '{}')) } catch { return clean() } }
let S = load()
function save() {
  let ok = true
  try { localStorage.setItem(KEY, JSON.stringify(S)) } catch { ok = false }
  if (ok !== stored) { stored = ok; drawTop() }
}
const isDone = id => id in S.done
const doneIn = list => list.filter(l => isDone(l.id)).length
function nextLesson() {
  const last = LESSON[S.last]
  if (last && !last.draft && !isDone(last.id)) return last
  const open = l => !l.draft && !isDone(l.id)
  return LESSONS.slice(LESSONS.indexOf(last) + 1).find(open) ?? LESSONS.find(open)
}
function exportState() {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(S, null, 1)], { type: 'application/json' }))
  a.download = `embedded-academy-${new Date().toLocaleDateString('sv')}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
async function importState(file) {
  let x
  try { x = JSON.parse(await file.text()) } catch { /* ниже */ }
  if (!isObj(x) || !isObj(x.done)) return alert('Это не файл прогресса: нужен JSON, выгруженный этой платформой.')
  const next = clean(x)
  const count = s => `пройдено уроков — ${Object.keys(s.done).length}, заметок — ${Object.keys(s.notes).length}, карточек — ${Object.keys(s.cards).length}`
  if (!confirm(`Заменить текущий прогресс данными из файла?\n\nСейчас: ${count(S)}.\nВ файле: ${count(next)}.`)) return
  S = next
  save(); applyTheme(); route()
}

/* ---------- карточки: вопросы и термины ---------- */
const DAYS = [0, 1, 2, 4, 8, 16] // интервал в днях для коробок 1–5
const lessonRef = id => LESSON[id] && html`<p class="ref">Урок: <a href="#/l/${id}">${LESSON[id].title}</a></p>`
const CARDS = [
  ...D.interview.map(x => ({ id: 'q:' + x.id, topic: x.topic, level: x.level, front: x.q, back: x.a + val(lessonRef(x.lesson)) })),
  ...D.glossary.map(x => ({ id: 't:' + x.term, topic: 'terms', level: '', front: val(x.term), back: val(x.full && html`<p>${x.full}</p>`) + val(x.ru && html`<p>${x.ru}</p>`) + x.def + val(lessonRef(x.lesson)) })),
]
const dueCards = () => CARDS.filter(c => S.cards[c.id]?.due <= today())
const topicName = t => t === 'terms' ? 'Термины' : MODULE[t]?.title ?? t
const LEVEL = { junior: 'Junior', middle: 'Middle', senior: 'Senior' }

/* ---------- общие куски ---------- */
const meter = (n, total, label) => html`<span class="meter" role="img" aria-label="${label}: ${n} из ${total}"><i style="width:${total ? n / total * 100 : 0}%"></i></span>`
const lessonLink = l => html`<a class="lesson ${isDone(l.id) ? 'is-done' : ''}" href="#/l/${l.id}"><span class="mark">${isDone(l.id) && icon('check')}</span><span><i class="no">${numberOf(l)}</i>${l.title}${isDone(l.id) && html`<span class="vh"> — пройден</span>`}</span><small>${l.draft ? 'готовится' : l.minutes ? `${l.minutes} мин` : ''}</small></a>`
const empty = what => html`<p class="empty">${what} — готовится. Раздел появится после следующей сборки (<code>npm run build</code>), когда будет файл с данными.</p>`
const bar = (share, tip) => html`<span class="bar" data-tip="${tip}"><i style="width:${share}%"></i></span>`
const pct = n => Math.round(n * 100 / M.total)
const options = (list, cur) => list.map(([v, t]) => html`<option value="${v}" ${v === cur && raw('selected')}>${t}</option>`)

/* ---------- страницы: каждая возвращает { title, body, after } ---------- */
const pages = {
  ''() {
    const next = nextLesson(), started = Object.keys(S.done).length || S.last
    const due = dueCards().length
    const weak = LESSONS.filter(l => S.quiz[l.id] && S.quiz[l.id].right < S.quiz[l.id].total)
    const written = LESSONS.filter(l => !l.draft)
    const left = written.filter(l => !isDone(l.id)).reduce((a, l) => a + l.minutes, 0)
    return {
      title: 'Сегодня', body: html`
      <section class="next">
        ${next ? html`<p class="over">${started ? 'Продолжить' : 'Начать'} · ${MODULE[next.module].title}</p>
          <h1><a href="#/l/${next.id}">${next.title}</a></h1>
          <p class="lead">${next.summary}</p>
          <p><a class="btn main" href="#/l/${next.id}">Открыть урок${next.minutes ? ` · ${next.minutes} мин` : ''}</a></p>`
        : written.length ? html`<p class="over">Курс</p><h1>Все готовые уроки пройдены</h1><p class="lead">Дальше — <a href="#/projects">проекты</a> и <a href="#/interview">вопросы с собеседований</a>.</p>`
        : html`<p class="over">Курс</p><h1>Уроки готовятся</h1><p class="lead">План уже есть: ${plural(LESSONS.length, 'урок', 'урока', 'уроков')} в ${D.modules.length} модулях. Тексты появятся после следующей сборки.</p>`}
      </section>
      ${(due > 0 || weak.length > 0) && html`<section><h2>Повторить</h2><ul class="plain">
          ${due > 0 && html`<li><a href="#/interview/cards">${plural(due, 'карточка', 'карточки', 'карточек')}</a> — подошёл срок</li>`}
          ${weak.map(l => html`<li><a href="#/l/${l.id}">${l.title}</a> — в тесте ${S.quiz[l.id].right} из ${S.quiz[l.id].total}</li>`)}
        </ul></section>`}
      <section><h2 class="vh">Прогресс</h2>
        <p class="total" style="margin-top:104px">${doneIn(LESSONS)} из ${LESSONS.length} уроков${left > 0 && html`<br><span>впереди примерно ${plural(Math.max(1, Math.round(left / 60)), 'час', 'часа', 'часов')}</span>`}</p>
        <div class="modules">${D.modules.map(m => html`<div class="mod">
          <a href="#/course/${m.id}">${m.title}</a>
          <span class="cells">${m.lessons.map(l => html`<a tabindex="-1" aria-hidden="true" href="#/l/${l.id}" data-tip="${l.title}" class="${isDone(l.id) ? 'on' : LESSON[l.id].draft ? 'draft' : ''} ${next?.id === l.id ? 'cur' : ''}"></a>`)}</span>
          <small>${doneIn(m.lessons)} / ${m.lessons.length}</small></div>`)}</div>
      </section>
      <section class="file">
        <p class="muted">Прогресс хранится в этом браузере, отдельно для файла и для <code>127.0.0.1:4170</code>. Выгружайте его, чтобы не потерять.</p>
        <p class="row" style="gap:10px"><button class="btn" id="export">Выгрузить</button><label class="btn">Загрузить<input type="file" id="import" accept=".json,application/json" class="vh"></label></p>
      </section>`,
      after(el) {
        $('#export', el).onclick = exportState
        $('#import', el).onchange = e => { if (e.target.files[0]) importState(e.target.files[0]); e.target.value = '' }
      },
    }
  },

  plan: () => ({
    title: 'Маршрут', body: html`<h1>Маршрут</h1>${D.plan ? html`<div class="prose plan">${raw(D.plan.html)}</div>` : empty('Маршрут')}`,
    after: el => mountSteps(el, 'plan'),
  }),

  course(mod) {
    return {
      title: 'Курс', body: html`<h1>Курс</h1>
      <p class="lead">${plural(LESSONS.length, 'урок', 'урока', 'уроков')} по порядку. Пройдено ${doneIn(LESSONS)}.</p>
      ${D.modules.map((m, i) => html`<section class="course-mod" id="m-${m.id}">
        <div><h2 tabindex="-1"><span>${i + 1}</span>${m.title}</h2><p class="muted">${m.about}</p>${meter(doneIn(m.lessons), m.lessons.length, 'Пройдено')}</div>
        <div class="lessons">${m.lessons.map(l => lessonLink(LESSON[l.id]))}</div></section>`)}`,
      after: el => MODULE[mod] && jump($(`#m-${mod} h2`, el)),
    }
  },

  l(id, anchor) {
    const l = LESSON[id]
    if (!l) return pages.missing()
    const i = LESSONS.indexOf(l), prev = LESSONS[i - 1], next = LESSONS[i + 1], m = MODULE[l.module]
    const known = (l.skills ?? []).filter(s => DEMAND[s])
    const asked = known.length ? M.vacancies.filter(v => known.some(s => v.skills.includes(s))).length : 0
    if (!l.draft && S.last !== id) { S.last = id; save() }
    const toc = (l.toc ?? []).filter(t => t.depth < 3)
    const tocList = html`<ul>${toc.map(t => html`<li><a href="#/l/${id}/${t.id}">${raw(t.text)}</a></li>`)}</ul>`
    return {
      title: l.title, body: html`<div class="with-toc"><article>
        <p class="over"><a href="#/course/${m.id}">${m.title}</a> · урок ${numberOf(l)}</p>
        <h1>${l.title}</h1>
        ${l.draft ? empty('Урок') : html`
        <p class="lead">${l.summary}</p>
        <div class="facts">${l.minutes > 0 && html`<p>${l.minutes} мин</p>`}
          ${known.length > 0 && html`<p>Просят ${asked} из ${M.total} вакансий: ${known.map((s, k) => html`${k > 0 && ', '}<a href="#/market/${s}">${skillName(s)}</a> ${DEMAND[s].share}%`)}</p>`}</div>
        ${toc.length > 1 && html`<details class="toc-mobile"><summary>Содержание</summary>${tocList}</details>`}
        <div class="prose">${raw(l.html)}</div>
        ${l.lab && html`<section class="note task"><p class="note-title">Лабораторная на компьютере</p><p>Заготовка и тесты лежат в папке <code>labs/${id}</code>. Из папки проекта:</p>
          <div class="code"><div class="code-bar"><span>Терминал</span><button type="button" class="copy">Копировать</button></div><pre tabindex="0"><code>cd labs/${id} && make</code></pre></div>
          <p><code>make</code> проверяет ваше решение, <code>make solution</code> — готовое.</p></section>`}
        <section class="own"><label for="note"><b>Заметка к уроку</b></label>
          <textarea id="note" rows="4" placeholder="Что запомнить, что проверить на плате">${S.notes[id]}</textarea></section>
        <p><button class="btn main" id="done" aria-pressed="${isDone(id)}"></button></p>`}
        <nav class="pager" aria-label="Соседние уроки">${prev ? html`<a href="#/l/${prev.id}"><small>Предыдущий</small>${prev.title}</a>` : html`<span></span>`}${next && html`<a href="#/l/${next.id}"><small>Следующий</small>${next.title}</a>`}</nav>
      </article>${toc.length > 1 && html`<aside class="toc" aria-label="Содержание урока"><p class="over">Содержание</p>${tocList}</aside>`}</div>`,
      after(el) {
        if (l.draft) return
        const btn = $('#done', el)
        const label = () => { btn.innerHTML = isDone(id) ? icon('check').raw + 'Пройдено — снять отметку' : 'Отметить пройденным'; btn.setAttribute('aria-pressed', isDone(id)) }
        label()
        btn.onclick = () => { isDone(id) ? delete S.done[id] : S.done[id] = Date.now(); save(); label(); drawSide() }
        $('#note', el).oninput = e => { e.target.value.trim() ? S.notes[id] = e.target.value : delete S.notes[id]; save() }
        for (const q of $$('.quiz', el)) mountQuiz(q, l)
        mountTerms(el, id, l.noterms); mountAnchors(el, '#/l/' + id); mountWidgets(el); mountSteps(el, 'l:' + id)
        if (anchor) jump(document.getElementById(anchor))
      },
    }
  },

  projects: () => ({
    title: 'Проекты', body: html`<h1>Проекты</h1><p class="lead">Собрать своими руками и показать на собеседовании.</p>
    ${D.projects.length ? html`<ul class="list">${D.projects.map(p => {
      const n = (S.steps['p:' + p.id] ?? []).filter(x => x < p.steps).length
      return html`<li><h2><a href="#/p/${p.id}">${p.title}</a></h2><p>${p.summary}</p><p class="muted">${projectFacts(p)}</p>${p.steps > 0 && html`<p class="muted steps-line">${meter(n, p.steps, 'Этапы')} ${n} из ${p.steps}</p>`}</li>`
    })}</ul>` : empty('Проекты')}`,
  }),

  p(id, anchor) {
    const p = PROJECT[id]
    if (!p) return D.projects.length ? pages.missing() : pages.projects()
    const toc = p.toc.filter(t => t.depth < 3)
    const tocList = html`<ul>${toc.map(t => html`<li><a href="#/p/${id}/${t.id}">${raw(t.text)}</a></li>`)}</ul>`
    return {
      title: p.title, body: html`<div class="with-toc"><article><p class="over"><a href="#/projects">Проекты</a></p><h1>${p.title}</h1>
      <p class="lead">${p.summary}</p><div class="facts"><p>${projectFacts(p)}</p>${p.steps > 0 && html`<p id="steps-count"></p>`}
      ${[p.skills ?? []].flat().length > 0 && html`<p>Навыки: ${[p.skills].flat().map((s, k) => html`${k > 0 && ', '}<a href="#/market/${s}">${skillName(s)}</a>`)}</p>`}</div>
      ${toc.length > 1 && html`<details class="toc-mobile"><summary>Содержание</summary>${tocList}</details>`}
      <div class="prose">${raw(p.html)}</div>
      <section class="own"><label for="note"><b>Заметка к проекту</b></label><textarea id="note" rows="4">${S.notes['p:' + id]}</textarea></section></article>
      ${toc.length > 1 && html`<aside class="toc" aria-label="Содержание проекта"><p class="over">Содержание</p>${tocList}</aside>`}</div>`,
      after(el) {
        const count = () => { if (p.steps) $('#steps-count', el).textContent = `Сделано этапов: ${(S.steps['p:' + id] ?? []).filter(x => x < p.steps).length} из ${p.steps}` }
        $('#note', el).oninput = e => { e.target.value.trim() ? S.notes['p:' + id] = e.target.value : delete S.notes['p:' + id]; save() }
        for (const q of $$('.quiz', el)) mountQuiz(q, p)
        mountTerms(el, '', p.noterms); mountAnchors(el, '#/p/' + id); mountWidgets(el); mountSteps(el, 'p:' + id, count); count()
        if (anchor) jump(document.getElementById(anchor))
      },
    }
  },

  market(skill) {
    if (!M) return { title: 'Рынок', body: html`<h1>Рынок</h1>${empty('Данные по вакансиям')}` }
    if (!DEMAND[skill]) skill = ''
    const order = (rows, list) => [...rows].sort((a, b) => list.findIndex(x => a[0].startsWith(x)) - list.findIndex(x => b[0].startsWith(x)))
    const rows = (list, name = x => x) => html`<div class="bars">${list.map(([k, n]) => html`<div class="bar-row"><span>${name(k)}</span>${bar(pct(n), `${n} из ${M.total} вакансий`)}<b>${pct(n)}%</b></div>`)}</div>`
    const years = k => k === 'не указан' ? k : +k >= 10 ? '10 лет и больше' : `от ${plural(+k, 'года', 'лет', 'лет')}`
    return {
      title: 'Рынок', body: html`<h1>Что требуют вакансии</h1>
      <p class="lead">${plural(M.total, 'вакансия', 'вакансии', 'вакансий')} embedded${M.listed > M.total && ` из ${M.listed} в списке`}, собрано ${new Date(M.collected + 'T12:00').toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' }).replace(' г.', '')}. Источник — <a href="${safeUrl(M.source)}" target="_blank" rel="noopener">jobs.dou.ua</a>.</p>
      <p class="muted">Процент — доля вакансий, где требование встречается в тексте. Поиск по словам, поэтому возможны пропуски. Нажмите на навык, чтобы увидеть вакансии.</p>
      <div class="figures"><p><b>${pct(M.remote)}%</b> можно удалённо</p><p><b>${pct(M.reservation)}%</b> упоминают бронирование</p><p><b>${M.salaries.length}</b> указали зарплату</p></div>
      <h2>Навыки</h2><div class="charts">${M.groups.map(g => html`<section><h3>${g.group}</h3><div class="bars">${g.skills.filter(s => s.count).map(s =>
        html`<a class="bar-row ${s.id === skill ? 'cur' : ''}" href="#/market/${s.id}"><span>${s.name}</span>${bar(s.share, `${s.count} из ${M.total} вакансий, для Junior — ${s.junior}`)}<b>${s.share}%</b></a>`)}</div></section>`)}</div>
      <h2>Условия</h2><div class="charts">
        <section><h3>Уровень в названии</h3>${rows(order(M.levels, ['Junior', 'Middle', 'Senior', 'Lead', 'Не']))}</section>
        <section><h3>Минимальный опыт</h3>${rows(M.years, years)}</section>
        <section><h3>Английский</h3>${rows(order(M.english, ['A2', 'B1', 'B2', 'C1', 'не']))}</section>
        <section><h3>Отрасли</h3>${rows(M.domains)}</section>
        <section><h3>Города</h3>${rows(M.cities)}</section>
        <section><h3>Зарплаты из вакансий</h3>${M.salaries.length ? html`<div class="scroll" tabindex="0"><table><thead><tr><th>Вакансия</th><th>Уровень</th><th class="num">Зарплата</th></tr></thead><tbody>${M.salaries.map(s => html`<tr><td>${s.title}<br><small class="muted">${s.company}</small></td><td>${s.level}</td><td class="num">${s.salary}</td></tr>`)}</tbody></table></div>` : html`<p class="muted">Ни одна вакансия не указала сумму.</p>`}</section>
      </div>
      <h2 id="vac" tabindex="-1">Вакансии</h2>
      <p class="row"><label>Навык <select id="f-skill"><option value="">любой</option>${M.groups.map(g => html`<optgroup label="${g.group}">${options(g.skills.filter(s => s.count).map(s => [s.id, `${s.name} (${s.count})`]), skill)}</optgroup>`)}</select></label>
        <label>Уровень <select id="f-level"><option value="">любой</option>${options(order(M.levels, ['Junior', 'Middle', 'Senior', 'Lead', 'Не']).map(x => [x[0], x[0]]))}</select></label></p>
      <div id="vac-list" aria-live="polite"></div>`,
      after(el) {
        const draw = () => {
          const lvl = $('#f-level', el).value
          const list = M.vacancies.filter(v => (!skill || v.skills.includes(skill)) && (!lvl || v.level === lvl))
          $('#vac-list', el).innerHTML = html`<p class="muted">Найдено: ${list.length}</p><ul class="list vac">${list.map(v => html`<li><h3><a href="${safeUrl(v.url)}" target="_blank" rel="noopener">${v.title}${icon('ext')}</a></h3>
            <p>${[v.company, v.cities, v.salary].filter(Boolean).join(' · ')}</p><p class="muted">${v.skills.map(skillName).join(', ')}</p></li>`)}</ul>`.raw
        }
        draw()
        $('#f-level', el).onchange = draw
        $('#f-skill', el).onchange = e => location.hash = '#/market' + (e.target.value && '/' + e.target.value)
        if (skill) jump($('#vac', el))
      },
    }
  },

  skills() {
    const list = Object.keys({ ...D.skills, ...DEMAND }).map(id => {
      const ls = LESSONS.filter(l => l.skills?.includes(id)), done = doneIn(ls), share = DEMAND[id]?.share ?? 0
      return { id, name: skillName(id), ls, done, share, next: ls.find(l => !isDone(l.id)), gain: ls.length ? share * (1 - done / ls.length) : -1 }
    })
    const SORT = {
      next: ['что учить дальше', (a, b) => b.gain - a.gain || b.share - a.share], share: ['спрос', (a, b) => b.share - a.share],
      done: ['мой прогресс', (a, b) => b.done / (b.ls.length || 1) - a.done / (a.ls.length || 1) || b.share - a.share], name: ['название', (a, b) => a.name.localeCompare(b.name, 'ru')],
    }
    return {
      title: 'Мои навыки', body: html`<h1>Мои навыки</h1><p class="lead">Что просят вакансии, где это в курсе и сколько вы уже прошли.</p>
      <p class="row"><label>Сортировка <select id="sort">${options(Object.entries(SORT).map(([k, v]) => [k, v[0]]))}</select></label></p>
      <p class="muted">«Что учить дальше» — сначала навыки с большим спросом, по которым осталось больше уроков.${!M && ' Данные по вакансиям ещё готовятся.'}</p>
      <div class="skills" id="skills"></div>`,
      after(el) {
        const draw = () => {
          $('#skills', el).innerHTML = html`<div class="skill head" aria-hidden="true"><span>Навык</span><span>Доля вакансий</span><span>Пройдено уроков</span><span>Уроки</span></div>${[...list].sort(SORT[$('#sort', el).value][1]).map(s => html`<div class="skill">
            <a href="#/market/${s.id}">${s.name}</a>
            <span class="bar-row">${bar(s.share, `${DEMAND[s.id]?.count ?? 0} вакансий`)}<b>${s.share}%</b></span>
            <span class="sk-done">${s.ls.length ? html`${meter(s.done, s.ls.length, 'Пройдено уроков')} ${s.done} из ${s.ls.length}` : html`<span class="muted">отдельного урока нет</span>`}</span>
            <span>${s.ls.length > 0 && html`<details><summary>${s.next ? `Дальше: ${s.next.title}` : 'Все пройдены'}</summary><div class="lessons">${s.ls.map(lessonLink)}</div></details>`}</span></div>`)}`.raw
        }
        draw(); $('#sort', el).onchange = draw
      },
    }
  },

  sandbox(id) {
    const ids = Object.keys(widgets)
    if (!ids.length) return { title: 'Песочница', body: html`<h1>Песочница</h1>${empty('Интерактивы')}` }
    const w = widgets[id], used = w ? LESSONS.filter(l => l.html?.includes(`data-widget="${id}"`)) : []
    return w ? {
      title: w.title, body: html`<p class="over"><a href="#/sandbox">Песочница</a></p><h1>${w.title}</h1>${used.length > 0 && html`<p class="muted">В уроках: ${used.map((l, k) => html`${k > 0 && ', '}<a href="#/l/${l.id}">${l.title}</a>`)}</p>`}
      <div class="widget-slot" data-widget="${id}"></div>
      <h2>Другие интерактивы</h2><p class="chips">${ids.filter(x => x !== id).map(x => html`<a href="#/sandbox/${x}">${widgets[x].title}</a>`)}</p>`, after: mountWidgets,
    } : { title: 'Песочница', body: html`<h1>Песочница</h1><p class="lead">Покрутить параметры и увидеть, что изменится.</p><ul class="list two">${ids.map(x => html`<li><h2><a href="#/sandbox/${x}">${widgets[x].title}</a></h2><p>${widgets[x].about}</p></li>`)}</ul>` }
  },

  interview(mode) {
    if (!CARDS.length) return { title: 'Собеседование', body: html`<h1>Собеседование</h1>${empty('Вопросы')}` }
    const cards = mode === 'cards'
    const topics = [...new Set(CARDS.map(c => c.topic))], levels = [...new Set(D.interview.map(x => x.level))].filter(Boolean)
    return {
      title: cards ? 'Карточки на память' : 'Вопросы собеседований', body: html`<h1>${cards ? 'Карточки на память' : 'Вопросы собеседований'}</h1>
      <p class="row"><label>Тема <select id="f-topic"><option value="">все</option>${options(topics.map(t => [t, topicName(t)]), filter.topic)}</select></label>
        <label>Уровень <select id="f-level"><option value="">любой</option>${options(levels.map(x => [x, LEVEL[x] ?? x]), filter.level)}</select></label></p>
      <div id="deck"></div>`,
      after(el) {
        const draw = () => {
          filter.topic = $('#f-topic', el).value; filter.level = $('#f-level', el).value
          const list = CARDS.filter(c => (!filter.topic || c.topic === filter.topic) && (!filter.level || c.level === filter.level))
          if (cards) return runDeck($('#deck', el), list)
          $('#deck', el).innerHTML = html`<p class="muted">Найдено: ${list.length}</p>${list.map(c => html`<details class="qa"><summary><span>${raw(c.front)}</span><small>${[topicName(c.topic), LEVEL[c.level] ?? c.level].filter(Boolean).join(' · ')}</small></summary><div class="prose">${raw(c.back)}</div></details>`)}`.raw
        }
        for (const s of $$('select', el)) s.onchange = draw
        draw()
      },
    }
  },

  glossary(term) {
    return {
      title: 'Глоссарий', body: html`<h1>Глоссарий</h1>${D.glossary.length ? html`<p class="row"><label>Найти термин <input type="search" id="g"></label><a href="#/interview/cards" id="g-cards">Учить карточками</a></p>
      <dl class="terms">${D.glossary.map((x, i) => html`<div id="t-${i}" tabindex="-1"><dt>${x.term} <small>${[x.full, x.ru].filter(Boolean).join(' — ')}</small></dt><dd>${raw(x.def)}${lessonRef(x.lesson)}</dd></div>`)}</dl>` : empty('Глоссарий')}`,
      after(el) {
        if (!D.glossary.length) return
        $('#g-cards', el).onclick = () => { filter.topic = 'terms'; filter.level = '' }
        const items = $$('.terms > div', el)
        $('#g', el).oninput = e => { const q = e.target.value.trim().toLowerCase(); items.forEach(d => d.hidden = !d.textContent.toLowerCase().includes(q)) }
        if (term) jump(document.getElementById('t-' + term))
      },
    }
  },

  sources: () => ({
    title: 'Источники', body: html`<h1>Источники</h1><p class="lead">Документация, книги и курсы, на которые опирается материал.</p>
    ${D.sources.length ? D.sources.map(g => html`<h2>${g.group}</h2><ul class="list tight">${g.items.map(x => html`<li><a href="${safeUrl(x.url)}" target="_blank" rel="noopener">${x.title}${icon('ext')}</a>${x.paid && html` <small class="paid">платно</small>`}${x.meta && html`<br><small class="muted">${x.meta}</small>`}<p>${raw(x.note)}</p>${x.modules.length > 0 && html`<p class="muted"><small>К модулям: ${x.modules.map((m, k) => html`${k > 0 && ', '}<a href="#/course/${m}">${MODULE[m]?.title ?? m}</a>`)}</small></p>`}</li>`)}</ul>`) : empty('Список источников')}`,
  }),

  missing: () => ({ title: 'Не найдено', body: html`<h1>Такой страницы нет</h1><p>Проверьте адрес или откройте <a href="#/course">список уроков</a>.</p>` }),
}
const filter = { topic: '', level: '' }
const projectFacts = p => [LEVEL[p.level] ?? p.level, p.hours && `${p.hours} ч`, p.budget].filter(Boolean).join(' · ')

/* ---------- части страниц ---------- */
function mountQuiz(box, owner) {
  const list = owner.quiz.slice(+box.dataset.from, +box.dataset.to)
  let right = 0, answered = 0
  box.innerHTML = html`${!/^H\d$/.test(box.previousElementSibling?.tagName) && html`<h2>Проверьте себя</h2>`}${list.map((q, i) => html`<fieldset data-i="${i}"><legend>${i + 1}. ${raw(q.q)}</legend>${q.options.map((o, k) => html`<button type="button" class="opt" data-k="${k}"><span class="mark"></span><span>${raw(o)}</span></button>`)}<p class="why" role="status"></p></fieldset>`)}<p class="score" role="status"></p>`.raw
  const prev = S.quiz[owner.id], score = $('.score', box)
  if (prev) score.textContent = `Прошлый результат: ${prev.right} из ${prev.total}.`
  box.onclick = e => {
    if (e.target.closest('.again')) return mountQuiz(box, owner)
    const btn = e.target.closest('.opt'), set = btn?.closest('fieldset')
    if (!btn || set.dataset.done) return
    const q = list[set.dataset.i], ok = +btn.dataset.k === q.answer
    set.dataset.done = 1; answered++; right += ok
    for (const b of $$('.opt', set)) {
      b.setAttribute('aria-disabled', 'true')
      if (+b.dataset.k === q.answer) { b.classList.add('ok'); $('.mark', b).innerHTML = icon('check').raw }
      else if (b === btn) { b.classList.add('bad'); $('.mark', b).innerHTML = icon('cross').raw }
    }
    $('.why', set).innerHTML = `<b>${ok ? 'Верно.' : 'Неверно.'}</b> ${q.why}`
    if (answered < list.length) return
    S.quiz[owner.id] = { right, total: list.length, at: Date.now() }; save()
    score.innerHTML = `Результат: ${right} из ${list.length}. <button type="button" class="btn again">Пройти ещё раз</button>`
  }
}

function mountWidgets(el) {
  for (const slot of $$('.widget-slot', el)) {
    const w = widgets[slot.dataset.widget]
    slot.innerHTML = html`<p class="note-title">${w?.title ?? 'Интерактив'}</p>${w ? html`<p class="muted">${w.about}</p><div class="widget"></div>` : html`<p class="muted">Готовится.</p>`}`.raw
    if (!w) continue
    try { w.mount($('.widget', slot)) } catch (e) { console.error(slot.dataset.widget, e); $('.widget', slot).textContent = 'Интерактив не запустился. Ошибка — в консоли браузера.' }
  }
}

function mountSteps(el, key, changed) {
  for (const box of $$('.step', el)) {
    const n = +box.dataset.step
    box.checked = S.steps[key]?.includes(n) ?? false
    box.onchange = () => {
      const set = new Set(S.steps[key]); box.checked ? set.add(n) : set.delete(n)
      set.size ? S.steps[key] = [...set] : delete S.steps[key]
      save(); changed?.()
    }
  }
}

function runDeck(box, list) {
  const due = list.filter(c => S.cards[c.id]?.due <= today()), fresh = list.filter(c => !S.cards[c.id]).slice(0, 10)
  const queue = [...due, ...fresh], failed = new Set()
  let seen = 0
  const show = () => {
    const c = queue[0]
    if (!c) {
      const more = list.some(x => !S.cards[x.id])
      box.innerHTML = html`<p>${seen ? `Готово: ${plural(seen, 'карточка', 'карточки', 'карточек')} за подход.` : 'На сегодня карточек нет.'} Остальные вернутся в свой срок.</p>${more && html`<p><button class="btn" id="more">Ещё новые</button></p>`}`.raw
      if (more) $('#more', box).onclick = () => runDeck(box, list)
      return
    }
    const st = S.cards[c.id]
    box.innerHTML = html`<p class="muted">Осталось ${queue.length} · ${topicName(c.topic)} · ${st ? `коробка ${st.box} из 5` : 'новая'}</p>
      <div class="card-q">${raw(c.front)}</div><p><button class="btn main" id="flip">Показать ответ <kbd>Пробел</kbd></button></p>`.raw
    const flip = $('#flip', box)
    flip.focus({ preventScroll: true })
    flip.onclick = () => {
      flip.parentElement.outerHTML = html`<div class="prose card-a" tabindex="-1">${raw(c.back)}</div><p class="row"><button class="btn" data-ok="0">Не помню <kbd>1</kbd></button><button class="btn main" data-ok="1">Помню <kbd>2</kbd></button></p>`.raw
      $('.card-a', box).focus({ preventScroll: true })
      for (const b of $$('[data-ok]', box)) b.onclick = () => {
        const ok = b.dataset.ok === '1'
        queue.shift()
        if (!ok) { failed.add(c.id); S.cards[c.id] = { box: 1, due: today() + DAYS[1] }; queue.push(c) }
        else {
          seen++
          if (!failed.has(c.id)) { const n = Math.min(5, (st?.box ?? 1) + 1); S.cards[c.id] = { box: n, due: today() + DAYS[n] } }
        }
        save(); show()
      }
    }
  }
  show()
}

/* ---------- подсказки у терминов ---------- */
// Термины глоссария подсвечиваются при первом упоминании; [[слово :: пояснение]] размечено при сборке.
const plain = s => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
const FORMS = D.glossary.flatMap((x, i) => [
  { i, src: plain(x.term), flags: /[A-Z].*[A-Z]/.test(x.term) || x.term.length < 5 ? 'u' : 'iu' },
  ...x.forms.map(f => ({ i, src: /[а-яё]$/.test(f) ? f + '[а-яё]*' : f, flags: 'iu' })),
]).map(f => ({ ...f, re: new RegExp(`(?<![\\p{L}\\p{N}_.])${f.src}(?![\\p{L}\\p{N}_]|-\\d)`, f.flags) })).sort((a, b) => b.src.length - a.src.length)
const NO_TERMS = 'a, code, pre, h1, h2, h3, h4, button, summary, svg, table, .note-title, .quiz, .widget-slot, .term, .code'
function mountTerms(el, own, skip = []) {
  const left = FORMS.filter(f => D.glossary[f.i].lesson !== own && !skip.includes(D.glossary[f.i].term))
  // Автор уже пояснил слово на этой странице — второй раз не подсвечиваем.
  for (const t of $$('.term', el)) for (const { i } of left.filter(f => f.re.test(t.textContent))) for (let k = left.length; k--;) if (left[k].i === i) left.splice(k, 1)
  for (const box of $$('.prose', el)) {
    const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT), nodes = []
    while (walk.nextNode()) if (!walk.currentNode.parentElement.closest(NO_TERMS)) nodes.push(walk.currentNode)
    for (let node of nodes) for (;;) {
      let hit
      for (const f of left) {
        const m = f.re.exec(node.data)
        if (m && (!hit || m.index < hit.m.index)) hit = { f, m }
      }
      if (!hit) break
      const word = node.splitText(hit.m.index), span = document.createElement('span')
      node = word.splitText(hit.m[0].length)
      span.className = 'term'; span.dataset.term = hit.f.i
      word.replaceWith(span); span.append(word)
      for (let k = left.length; k--;) if (left[k].i === hit.f.i) left.splice(k, 1)
    }
  }
  for (const t of $$('.term', el)) { t.tabIndex = 0; t.setAttribute('role', 'button'); t.setAttribute('aria-expanded', 'false') }
}
let tip = null, tipTimer
function hideTip() { clearTimeout(tipTimer); tip?.term.setAttribute('aria-expanded', 'false'); tip?.box.remove(); tip = null }
function showTip(term, pinned) {
  clearTimeout(tipTimer)
  if (tip?.term === term) { tip.pinned ||= pinned; return }
  hideTip()
  const x = D.glossary[term.dataset.term], box = document.createElement('span')
  box.className = 'tip'; box.popover = 'manual'; box.setAttribute('role', 'note')
  box.innerHTML = x ? html`<b>${x.term}</b>${(x.full || x.ru) && html`<small>${[x.full, x.ru].filter(Boolean).join(' — ')}</small>`}<span>${raw(x.def)}</span>${LESSON[x.lesson] && html`<a href="#/l/${x.lesson}">Урок: ${LESSON[x.lesson].title}</a>`}`.raw : `<span>${term.dataset.note}</span>`
  term.after(box) // сразу за словом: Tab ведёт из слова в ссылку подсказки
  box.showPopover()
  const r = term.getClientRects()[0], w = box.offsetWidth, h = box.offsetHeight
  const below = r.bottom + h + 16 < innerHeight || r.top < h + 90
  box.style.left = `${Math.max(12, Math.min(r.left - 20, document.documentElement.clientWidth - w - 12))}px`
  box.style.top = `${scrollY + (below ? r.bottom + 8 : r.top - h - 8)}px`
  term.setAttribute('aria-expanded', 'true')
  tip = { term, box, pinned }
}
function listenTips() {
  const at = e => e.target.closest?.('.term')
  document.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse') return
    if (at(e)) { clearTimeout(tipTimer); const t = at(e); if (!tip?.pinned) tipTimer = setTimeout(() => showTip(t, false), 120) }
    else if (e.target.closest?.('.tip')) clearTimeout(tipTimer)
    else if (!tip) clearTimeout(tipTimer)
    else if (!tip.pinned) { clearTimeout(tipTimer); tipTimer = setTimeout(hideTip, 250) }
  })
  document.addEventListener('click', e => {
    if (at(e)) { const t = at(e); tip?.term === t && tip.pinned ? hideTip() : showTip(t, true) }
    else if (!e.target.closest('.tip')) hideTip()
  })
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && tip) hideTip()
    else if (at(e) && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.target.click() }
  })
}
// Ссылка на раздел появляется рядом с заголовком.
function mountAnchors(el, base) {
  for (const h of $$('.prose :is(h2, h3)[id]', el)) h.insertAdjacentHTML('beforeend', html`<a class="anchor" href="${base}/${h.id}" aria-label="Ссылка на раздел">#</a>`.raw)
}

/* ---------- поиск ---------- */
let INDEX
function index() {
  const vac = (M?.vacancies ?? []).map(v => ['Вакансия', v.title, safeUrl(v.url), v.company + ' ' + v.cities])
  return [
    ...LESSONS.map(l => ['Урок', l.title, '#/l/' + l.id, `${l.summary ?? ''} ${strip(l.html ?? '')}`]),
    ...D.projects.map(p => ['Проект', p.title, '#/p/' + p.id, `${p.summary ?? ''} ${strip(p.html)}`]),
    ...D.glossary.map((x, i) => ['Термин', x.term, '#/glossary/' + i, `${x.full} ${x.ru} ${strip(x.def)}`]),
    ...D.interview.map(x => ['Вопрос', strip(x.q), '#/interview/q-' + x.id, strip(x.a)]),
    ...Object.entries(widgets).map(([id, w]) => ['Интерактив', w.title, '#/sandbox/' + id, w.about]),
    ...Object.values(DEMAND).map(s => ['Навык', s.name, '#/market/' + s.id, `${s.share}% вакансий`]),
    ...D.sources.flatMap(g => g.items.map(x => ['Источник', x.title, safeUrl(x.url), strip(x.note)])),
    ...vac,
  ].map(([kind, title, url, body]) => ({ kind, title, url, body, t: norm(title), b: norm(body) }))
}
const norm = s => String(s ?? '').toLowerCase().replaceAll('ё', 'е').replaceAll('²', '2')
function find(q) {
  // Окончания русских слов отбрасываем грубо: «прерываний» находит «прерывания».
  const words = norm(q).split(/[\s,;]+/).filter(Boolean).map(w => /^[а-я]{6,}$/.test(w) ? w.slice(0, -2) : w)
  if (!words.length) return []
  INDEX ??= index()
  return INDEX.map((x, i) => {
    let score = 0
    for (const w of words) {
      const t = x.t.indexOf(w)
      const p = t < 0 ? x.b.indexOf(w) : 0
      if (t < 0 && p < 0) return null
      score += t < 0 ? 1 : x.t === w ? 40 : t === 0 ? 15 : 10
    }
    return { ...x, score, i, at: x.b.indexOf(words[0]) }
  }).filter(Boolean).sort((a, b) => b.score - a.score || a.i - b.i).slice(0, 40)
}
function openSearch() {
  const box = $('#search')
  if (box.open) return
  box.innerHTML = html`<input type="text" id="q" placeholder="Урок, термин, вопрос, навык…" aria-label="Поиск по всему" autocomplete="off" spellcheck="false"><p class="vh" role="status" id="q-count"></p><ul id="found"></ul>`.raw
  box.showModal()
  const q = $('#q', box)
  q.oninput = () => {
    const list = find(q.value)
    $('#q-count', box).textContent = q.value ? `Найдено: ${list.length}` : ''
    $('#found', box).innerHTML = q.value.trim() ? (list.length ? html`${list.map(x => {
      const from = Math.max(0, x.at - 40)
      return html`<li><a href="${x.url}" ${!x.url.startsWith('#') && raw('target="_blank" rel="noopener"')}><small>${x.kind}</small><b>${x.title}</b><span>${from > 0 && '…'}${x.body.slice(from, from + 130)}</span></a></li>`
    })}`.raw : '<li class="muted none">Ничего не нашлось. Попробуйте короче или термин в оригинале.</li>') : ''
  }
}

/* ---------- каркас ---------- */
// Порядок меню — порядок учёбы: сегодня → курс по модулям → практика → работа → справка.
const NAV = {
  Практика: [['projects', 'Проекты'], ['sandbox', 'Песочница']],
  Работа: [['interview', 'Вопросы собеседований'], ['interview/cards', 'Карточки на память'], ['skills', 'Мои навыки'], ['market', 'Рынок вакансий']],
  Справка: [['glossary', 'Глоссарий'], ['sources', 'Источники']],
}
const numberOf = l => `${D.modules.findIndex(m => m.id === l.module) + 1}.${MODULE[l.module].lessons.findIndex(x => x.id === l.id) + 1}`
const dark = matchMedia('(prefers-color-scheme: dark)')
const applyTheme = () => { document.documentElement.dataset.theme = S.theme || (dark.matches ? 'dark' : 'light') }
const THEMES = { '': 'как в системе', light: 'светлая', dark: 'тёмная' }
function drawTop() {
  const open = document.body.classList.contains('menu')
  $('#top').innerHTML = html`<button class="ghost burger" id="burger" aria-expanded="${open}" aria-controls="side" aria-label="Разделы">${icon('menu')}</button>
    <a class="brand" href="#/">Embedded Academy</a>
    ${!stored && html`<span class="alert">Прогресс не сохраняется: браузер закрыл хранилище. <a href="#/">Выгрузите файл</a></span>`}
    <button class="ghost find" id="find">${icon('search')}<span>Поиск</span><kbd>/</kbd></button>
    <button class="ghost" id="theme" title="Тема: ${THEMES[S.theme]}" aria-label="Тема: ${THEMES[S.theme]}. Сменить">${icon('theme')}</button>`.raw
  $('#burger').onclick = () => menu(!document.body.classList.contains('menu'))
  $('#find').onclick = openSearch
  $('#theme').onclick = () => { const k = Object.keys(THEMES); S.theme = k[(k.indexOf(S.theme) + 1) % 3]; applyTheme(); save(); drawTop(); $('#theme').focus({ preventScroll: true }) }
}
function menu(open) { document.body.classList.toggle('menu', open); $('#burger').setAttribute('aria-expanded', open); if (open) showCurrent() }
// Текущий пункт держим на виду, саму страницу не прокручиваем.
function showCurrent() {
  const side = $('#side')
  const a = $('[aria-current]', side)
  if (a) { const r = a.getBoundingClientRect(), b = side.getBoundingClientRect(); if (r.top < b.top || r.bottom > b.bottom) side.scrollTop += r.top - b.top - b.height / 3 }
}
function drawSide() {
  const [page, id] = parts(), side = $('#side')
  const cur = page === 'p' ? 'projects' : page === 'interview' && id === 'cards' ? 'interview/cards' : page
  const open = page === 'l' ? LESSON[id]?.module : page === 'course' ? id : ''
  const item = ([k, t]) => html`<li><a href="#/${k}" ${k === cur && !(k === 'course' && open) && raw('aria-current="page"')}>${t}</a></li>`
  side.innerHTML = html`<ul>${[['', 'Сегодня'], ['plan', 'Маршрут']].map(item)}</ul>
    <p class="over" id="side-course">Курс</p><ul class="tree" aria-labelledby="side-course">${item(['course', 'Все уроки'])}${D.modules.map((m, i) => {
      const done = doneIn(m.lessons), all = done === m.lessons.length
      return html`<li class="${m.id === open && 'open'}"><a href="#/course/${m.id}" ${page === 'course' && m.id === open && raw('aria-current="page"')}><i>${i + 1}</i><span>${m.title}</span><small>${all ? html`${icon('check')}<span class="vh">пройден</span>` : done > 0 && `${done}/${m.lessons.length}`}</small></a>
        ${m.id === open && html`<ul>${m.lessons.map(l => html`<li><a href="#/l/${l.id}" ${page === 'l' && l.id === id && raw('aria-current="page"')}><i>${numberOf(LESSON[l.id])}</i><span>${l.title}</span><small>${isDone(l.id) && html`${icon('check')}<span class="vh">пройден</span>`}</small></a></li>`)}</ul>`}</li>`
    })}</ul>
    ${Object.entries(NAV).map(([t, list]) => html`<p class="over">${t}</p><ul>${list.map(item)}</ul>`)}`.raw
  showCurrent()
}
const parts = () => { try { return decodeURIComponent(location.hash).replace(/^#\/?/, '').split('/') } catch { return [''] } }
// Прокрутка к месту внутри страницы, с переводом фокуса.
const jump = el => { if (el) { el.scrollIntoView(); el.focus({ preventScroll: true }) } }

let current = null, clicked = false
const scrolls = new Map()
function route() {
  hideTip()
  const [page, ...args] = parts()
  // Переход по содержанию той же страницы: не перерисовываем, чтобы не сбросить тест и интерактивы.
  if (current && ['l', 'p'].includes(page) && current.path === page + args[0] && args[1]) return jump(document.getElementById(args[1]))
  if (page === 'interview' && args[0]?.startsWith('q-')) filter.topic = filter.level = ''
  const p = (Object.hasOwn(pages, page) ? pages[page] : pages.missing)(...args)
  const main = $('#main'), first = !current
  current = { path: page + args[0], hash: location.hash }
  document.title = `${p.title} — Embedded Academy`
  main.className = `page-${page || 'home'}`
  main.innerHTML = val(p.body)
  drawSide(); menu(false)
  if (!first) { scrollTo(0, 0); main.focus({ preventScroll: true }) }
  p.after?.(main)
  if (page === 'interview' && args[0]?.startsWith('q-')) {
    const d = $$('.qa', main)[D.interview.findIndex(x => 'q-' + x.id === args[0])]
    if (d) { d.open = true; jump($('summary', d)) }
  }
  if (!clicked && scrolls.has(location.hash)) scrollTo(0, scrolls.get(location.hash))
  clicked = false
}

export function start(w) {
  widgets = w
  history.scrollRestoration = 'manual'
  applyTheme(); dark.addEventListener('change', applyTheme)
  drawTop(); route(); listenTips()
  addEventListener('hashchange', route)
  addEventListener('scroll', () => { if (current.hash === location.hash) scrolls.set(current.hash, scrollY) }, { passive: true })
  // Другая вкладка сохранила прогресс — подхватываем, чтобы не затереть.
  addEventListener('storage', e => { if (e.key === KEY) { S = load(); applyTheme(); drawTop(); drawSide() } })
  $('#search').addEventListener('click', e => { if (e.target === e.currentTarget || e.target.closest('a')) e.currentTarget.close() })
  document.addEventListener('click', async e => {
    const a = e.target.closest('a')
    if (a?.hash && a.getAttribute('href').startsWith('#')) {
      clicked = true
      if (a.hash === location.hash) { e.preventDefault(); clicked = false; menu(false); const id = parts()[2]; id ? jump(document.getElementById(id)) : scrollTo(0, 0) }
    }
    const copy = e.target.closest('.copy')
    if (copy) {
      const code = $('code', copy.closest('.code'))
      try { await navigator.clipboard.writeText(code.textContent); copy.textContent = 'Скопировано' }
      catch { getSelection().selectAllChildren(code); copy.textContent = 'Выделено, нажмите ⌘C' }
      setTimeout(() => copy.textContent = 'Копировать', 2000)
    }
  })
  document.addEventListener('keydown', e => {
    const search = $('#search')
    if (search.open) {
      const links = $$('#found a'), at = links.indexOf(document.activeElement)
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const n = at + (e.key === 'ArrowDown' ? 1 : -1)
        n < 0 ? $('#q').focus() : links[Math.min(n, links.length - 1)]?.focus()
      } else if (e.key === 'Enter' && e.target.id === 'q') links[0]?.click()
      return
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.matches('input:not([type=checkbox]), textarea, select')) return
    if (e.code === 'Slash' && !e.shiftKey || e.key === '/') { e.preventDefault(); openSearch() }
    if (e.key === 'Escape' && document.body.classList.contains('menu')) { menu(false); $('#burger').focus() }
    if (e.key === '1' || e.key === '2') $(`[data-ok="${e.key - 1}"]`)?.click()
  })
}
