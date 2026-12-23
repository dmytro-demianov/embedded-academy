// npm run build — собирает dist/index.html одним файлом; с --serve ещё и раздаёт его на 127.0.0.1:4170.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { createServer } from 'node:http'
import * as esbuild from 'esbuild'
import { ROOT, text, json, frontmatter, render, rich, inline, curriculum, projectIds, skillNames } from './content.mjs'
import { interview, glossary, sources } from './lists.mjs'

const errors = []
const page = path => {
  const src = text(path)
  if (!src?.trim()) return null
  const { meta, body } = frontmatter(src)
  const r = render(body)
  errors.push(...r.errors.map(e => `${path}: ${e}`))
  return { ...meta, html: r.html, toc: r.toc, quiz: r.quiz, steps: r.steps }
}

const modules = curriculum()
const lessons = {}
for (const m of modules) for (const l of m.lessons) {
  const p = page(`content/${m.id}/${l.id}.md`)
  if (p) lessons[l.id] = { ...p, id: l.id, title: p.title ?? l.title, module: m.id, minutes: Number(p.minutes) || 0, skills: [p.skills ?? []].flat(), lab: existsSync(`${ROOT}labs/${l.id}/Makefile`) }
}
const market = json('research/market.json', errors)
const data = {
  modules, lessons, market,
  skills: skillNames(),
  projects: projectIds().map(id => ({ title: id, ...page(`content/projects/${id}.md`), id })).filter(p => p.html),
  plan: page('content/plan.md'),
  interview: interview(json('content/interview.json', errors)).map(x => ({ ...x, q: inline(x.q), a: rich(x.a) })),
  glossary: glossary(json('content/glossary.json', errors)).map(x => ({ ...x, def: inline(x.def) })),
  sources: sources(json('content/sources.json', errors)).map(g => ({ ...g, items: g.items.map(x => ({ ...x, note: inline(x.note) })) })),
}

const WIDGET_FILES = ['widgets', 'widgets-pins', 'widgets-steps', 'widgets-3d'].filter(f => existsSync(`${ROOT}src/${f}.js`))
const hasWidgets = WIDGET_FILES.length > 0
const js = (await esbuild.build({
  stdin: { contents: `${WIDGET_FILES.map((f, i) => `import { widgets as w${i} } from './src/${f}.js'`).join('\n')}\nconst widgets = { ${WIDGET_FILES.map((_, i) => `...w${i}`).join(', ')} }\nimport { start } from './src/app.js'\nstart(widgets)`, resolveDir: ROOT },
  bundle: true, minify: true, write: false, format: 'iife', target: 'es2022', charset: 'utf8',
})).outputFiles[0].text
const css = (await esbuild.transform(text('src/style.css') + WIDGET_FILES.map(f => text(`src/${f}.css`) ?? '').join('\n'), { loader: 'css', minify: true, charset: 'utf8' })).code

const parts = {
  css,
  js: js.replace(/<\/script/gi, '<\\/script'),
  data: JSON.stringify(data).replace(/</g, '\\u003c'),
}
const out = text('src/index.html').replace(/<!--(css|data|js)-->/g, (_, k) => parts[k])
mkdirSync(ROOT + 'dist', { recursive: true })
writeFileSync(ROOT + 'dist/index.html', out)

const all = modules.flatMap(m => m.lessons).length
console.log(`dist/index.html — ${(out.length / 1048576).toFixed(1)} МБ: уроков ${Object.keys(lessons).length} из ${all}, проектов ${data.projects.length}, вопросов ${data.interview.length}, терминов ${data.glossary.length}, вакансий ${market?.vacancies?.length ?? 'нет данных'}${hasWidgets ? '' : ', интерактивов пока нет'}`)
if (errors.length) console.log(`Замечаний: ${errors.length}, подробнее — npm run check`)

if (process.argv.includes('--serve')) {
  const PORT = 4170
  createServer((req, res) => {
    const ok = ['/', '/index.html'].includes(new URL(req.url, 'http://x').pathname)
    res.writeHead(ok ? 200 : 404, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(ok ? out : 'Нет такой страницы')
  }).on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Порт ${PORT} занят — платформа уже запущена?` : e.message); process.exit(1) })
    .listen(PORT, '127.0.0.1', () => console.log(`http://127.0.0.1:${PORT} — остановить: Ctrl+C`))
}
