// Списки из content/*.json приводятся к одному виду (форматы — в README).
import { createHash } from 'node:crypto'
const list = (x, key) => Array.isArray(x) ? x : Array.isArray(x?.[key]) ? x[key] : []
// Номер карточки зависит от текста, а не от места в файле: порядок вопросов можно менять.
const hash = s => createHash('sha1').update(String(s)).digest('hex').slice(0, 8)

export const interview = x => list(x, 'questions').filter(i => i?.q && i.a).map(i => ({ id: String(i.id ?? hash(i.q)), q: i.q, a: i.a, topic: i.topic ?? '', level: i.level ?? '', lesson: i.lesson ?? '' }))

export const glossary = x => list(x, 'terms').filter(i => i?.term && i.def)
  .map(i => ({ term: i.term, full: i.full ?? '', ru: i.ru ?? '', def: i.def, lesson: i.lesson ?? '', forms: i.forms ?? [] })).sort((a, b) => a.term.localeCompare(b.term, 'ru'))

export const KINDS = { doc: 'Документация', standard: 'Стандарты', book: 'Книги', course: 'Курсы', video: 'Видео', tool: 'Инструменты', community: 'Сообщества' }
const LANGS = { en: 'английский', ru: 'русский', uk: 'украинский' }

// Группы по виду источника; отмеченные start стоят в «С чего начать» и второй раз не повторяются.
export const sources = x => {
  const items = list(x, 'sources').filter(i => i?.url && i.title).map(i => ({
    title: i.title, url: i.url, note: i.why ?? '', modules: i.modules ?? [], paid: i.free === false, start: i.start, kind: i.kind,
    meta: [i.author, i.start && KINDS[i.kind], i.level, LANGS[i.lang] ?? i.lang].filter(Boolean).join(' · '),
  }))
  const known = i => i.kind in KINDS ? i.kind : ''
  return [
    { group: 'С чего начать', items: items.filter(i => i.start).sort((a, b) => a.start - b.start) },
    ...Object.entries({ ...KINDS, '': 'Разное' }).map(([kind, group]) => ({ group, items: items.filter(i => !i.start && known(i) === kind) })),
  ].filter(g => g.items.length)
}
