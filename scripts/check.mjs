// npm run check — контент против контракта из FORMAT.md. Код выхода 1, если есть ошибки.
import { existsSync, readdirSync } from 'node:fs'
import { ROOT, WIDGETS, text, json, frontmatter, render, curriculum, projectIds, skillNames } from './content.mjs'
import { interview, glossary, sources, KINDS } from './lists.mjs'

const errors = []
const skills = skillNames(), modules = curriculum(), projects = projectIds()
const lessons = new Set(modules.flatMap(m => m.lessons.map(l => l.id)))
const TAGS = new Set('a abbr b br code dd del details div dl dt em figcaption figure i img kbd li ol p s small span strong sub summary sup table tbody td th thead tr ul'.split(' '))
const LEVELS = ['junior', 'middle', 'senior']
const PAGES = new Set(['', 'plan', 'course', 'projects', 'market', 'skills', 'sandbox', 'interview', 'glossary', 'sources'])

const anchors = [], ids = {} // разделы проверяем в конце, когда прочитаны все страницы
function links(list, where) {
  for (const href of list) {
    if (/^(https?|mailto):/.test(href)) continue
    const [page, id, anchor] = href.replace(/^#\/?/, '').split('/')
    const ok = href.startsWith('#/') && (page === 'l' ? lessons.has(id) : page === 'p' ? projects.includes(id) : PAGES.has(page))
    if (!ok) errors.push(`${where}: ссылка в никуда — ${href}`)
    else if (anchor && page.length === 1) anchors.push([where, href, id, anchor])
  }
}
function page(path, need, id) {
  const { meta, body } = frontmatter(text(path))
  if (need.length && !meta) errors.push(`${path}: нет frontmatter`)
  else for (const k of need) if (!meta[k]?.length) errors.push(`${path}: в frontmatter нет ${k}`)
  if (id && meta?.id && meta.id !== id) errors.push(`${path}: id «${meta.id}» не совпадает с именем файла`)
  for (const s of [meta?.skills ?? []].flat()) if (!skills[s]) errors.push(`${path}: неизвестный навык ${s}`)
  const r = render(body)
  errors.push(...r.errors.map(e => `${path}: ${e}`))
  for (const w of r.widgets) if (!WIDGETS.includes(w)) errors.push(`${path}: неизвестный интерактив ${w}`)
  for (const t of new Set(r.tags)) if (!TAGS.has(t)) errors.push(`${path}: <${t}> браузер примет за тег — возьмите в обратные кавычки`)
  links(r.links, path)
  if (id) ids[id] = r.toc.map(t => t.id)
  return r
}

let written = 0
for (const m of modules) for (const l of m.lessons) {
  const path = `content/${m.id}/${l.id}.md`
  if (!text(path)?.trim()) { errors.push(`${path}: урока нет`); continue }
  written++
  if (!page(path, ['id', 'title', 'minutes', 'skills', 'summary'], l.id).quiz.length) errors.push(`${path}: нет теста`)
}
for (const m of modules) if (existsSync(`${ROOT}content/${m.id}`)) for (const f of readdirSync(`${ROOT}content/${m.id}`))
  if (f.endsWith('.md') && !lessons.has(f.slice(0, -3))) errors.push(`content/${m.id}/${f}: такого урока нет в curriculum.json`)
for (const id of projects) if (!page(`content/projects/${id}.md`, ['title', 'summary'], id).steps) errors.push(`content/projects/${id}.md: нет этапов — строк «- [ ] …»`)
if (!projects.length) errors.push('content/projects: проектов нет')
if (text('content/plan.md')) page('content/plan.md', [])
else errors.push('content/plan.md: файла нет')

for (const [name, read] of Object.entries({ interview, glossary, sources })) {
  const path = `content/${name}.json`
  if (text(path) === null) { errors.push(`${path}: файла нет`); continue }
  const src = json(path, errors)
  if (!src) continue
  const got = read(src).flatMap(x => x.items ?? x)
  const total = (Array.isArray(src) ? src : Object.values(src).find(Array.isArray) ?? []).length
  if (!got.length || got.length < total) errors.push(`${path}: понято записей ${got.length} из ${total}, формат — в README`)
  const ids = got.map(x => x.id ?? x.term ?? x.url)
  for (const d of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) errors.push(`${path}: повтор — ${d}`)
  for (const x of got) {
    links([...`${x.a ?? ''} ${x.def ?? ''} ${x.note ?? ''}`.matchAll(/\]\((#[^)]+)\)/g)].map(m => m[1]), path)
    if (x.lesson && !lessons.has(x.lesson)) errors.push(`${path}: «${x.term ?? x.q}» ссылается на урок ${x.lesson}, его нет`)
    for (const m of x.modules ?? []) if (!modules.some(y => y.id === m)) errors.push(`${path}: «${x.title}» — неизвестный модуль ${m}`)
    if (x.modules && !KINDS[x.kind]) errors.push(`${path}: «${x.title}» — неизвестный kind ${x.kind}`)
    if (name === 'interview' && !LEVELS.includes(x.level)) errors.push(`${path}: неизвестный уровень ${x.level}`)
    if (x.url && !/^https?:\/\//.test(x.url)) errors.push(`${path}: адрес не http(s) — ${x.url}`)
  }
}

const market = json('research/market.json', errors)
if (!market) errors.push('research/market.json: нет данных')
else for (const v of market.vacancies) if (!/^https:\/\//.test(v.url)) errors.push(`research/market.json: странный адрес вакансии ${v.url}`)

const widgets = {}
for (const f of ['widgets', 'widgets-pins', 'widgets-steps', 'widgets-3d']) {
  if (!existsSync(`${ROOT}src/${f}.js`)) { errors.push(`src/${f}.js: файла нет`); continue }
  try { Object.assign(widgets, (await import(`../src/${f}.js`)).widgets) } catch (e) { errors.push(`src/${f}.js: ${e.message}`) }
}
for (const id of WIDGETS) {
  const w = widgets[id]
  if (!w?.title || !w.about || typeof w.mount !== 'function') errors.push(`интерактив ${id}: нет или не хватает title, about, mount`)
}
for (const [where, href, id, a] of anchors) if (!ids[id]?.includes(a)) errors.push(`${where}: нет такого раздела — ${href}`)
console.log(errors.length ? errors.join('\n') : 'Ошибок нет.')
console.log(`\nУроков ${written} из ${lessons.size}, проектов ${projects.length}, ошибок ${errors.length}`)
process.exitCode = errors.length ? 1 : 0
