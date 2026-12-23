// Чтение и разбор контента: общее для build.mjs и check.mjs.
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { Marked } from 'marked'
import hljs from 'highlight.js'
import { renderWiring } from './wiring.mjs'

export const ROOT = new URL('..', import.meta.url).pathname
export const WIDGETS = ['bits', 'ohm', 'divider', 'rc', 'timer', 'pwm', 'uart', 'i2c', 'spi', 'can', 'structpad', 'endian', 'ringbuf', 'debounce', 'sched', 'battery', 'pid', 'filter', 'linkbudget', 'crc', 'pins-nucleo', 'pins-esp32', 'step-stack', 'step-irq', 'step-dma', 'step-switch', 'step-boot', 'step-raii', '3d-imu', '3d-bldc']
const BLOCKS = { analogy: 'Аналогия с бэкендом', warning: 'Осторожно', note: 'Уточнение', task: 'Практика', answer: 'Показать ответ', more: 'Подробнее', widget: '' }

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
export const text = path => existsSync(ROOT + path) ? readFileSync(ROOT + path, 'utf8') : null

// Недописанный JSON не должен ронять сборку: ошибка уходит в список, страница показывает «готовится».
export function json(path, errors) {
  const src = text(path)
  if (src === null) return null
  try { return JSON.parse(src) } catch (e) { errors.push(`${path}: не разбирается как JSON — ${e.message}`); return null }
}

export function skillNames() {
  return Object.fromEntries([...(text('research/analyze.py') ?? '').matchAll(/^ {8}"(\w+)": \("([^"]+)"/gm)].map(m => [m[1], m[2]]))
}

export function frontmatter(src) {
  const m = src.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (!m) return { meta: null, body: src }
  const meta = {}
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^(\w+):\s*(.*)$/)
    if (!kv) continue
    const v = kv[2].trim()
    meta[kv[1]] = /^\[.*\]$/.test(v) ? v.slice(1, -1).split(',').map(unquote).filter(Boolean) : unquote(v)
  }
  return { meta, body: src.slice(m[0].length) }
}
const unquote = s => s.trim().replace(/^(["'])(.*)\1$/, '$2')

// `x |= m` в ячейке таблицы: без экранирования Markdown разрежет ячейку по черте.
const pipes = line => line.replace(/`[^`]*`/g, c => c.replace(/(?<!\\)\|/g, '\\|'))

// Режет текст на обычный Markdown, SVG и блоки `:::`; внутри блоков кода ничего не трогает.
export function split(src, errors = []) {
  const parts = []
  let md = [], block = null, svg = null, fence = null
  const flush = () => { if (md.length) parts.push({ type: 'md', text: md.join('\n') }); md = [] }
  for (const [i, line] of src.split(/\r?\n/).entries()) {
    const f = line.match(/^\s*(`{3,}|~{3,})(.*)$/)
    if (f && !svg) {
      if (!fence) fence = f[1]
      else if (f[1][0] === fence[0] && f[1].length >= fence.length && !f[2].trim()) fence = null
    }
    const colon = !fence && !f && !svg && line.match(/^:::\s*(\w*)\s*(.*)$/)
    if (colon && colon[1]) {
      if (block) errors.push(`строка ${i + 1}: блок :::${colon[1]} внутри незакрытого :::${block.name}`)
      if (!(colon[1] in BLOCKS)) errors.push(`строка ${i + 1}: неизвестный блок :::${colon[1]}`)
      if (block) parts.push({ ...block, text: block.lines.join('\n') })
      flush()
      block = { type: 'block', name: colon[1], arg: colon[2].trim(), lines: [] }
    } else if (colon) {
      if (block) parts.push({ ...block, text: block.lines.join('\n') })
      else errors.push(`строка ${i + 1}: лишний закрывающий :::`)
      block = null
    } else if (block) block.lines.push(line)
    else if (!fence && !f && (svg || /^\s*<svg[\s>]/.test(line))) {
      if (!svg) { flush(); svg = [] }
      if (line.trim()) svg.push(line)
      else errors.push(`строка ${i + 1}: пустая строка внутри SVG`)
      if (line.includes('</svg>')) { parts.push({ type: 'svg', text: svg.join('\n') }); svg = null }
    } else md.push(!fence && /^\s*\|/.test(line) ? pipes(line) : line)
  }
  if (fence) errors.push('не закрыт блок кода ```')
  if (block) { errors.push(`не закрыт блок :::${block.name}`); parts.push({ ...block, text: block.lines.join('\n') }) }
  if (svg) { errors.push('не закрыт <svg>'); parts.push({ type: 'svg', text: svg.join('\n') }) }
  flush()
  return parts
}

export function parseQuiz(src, errors = []) {
  let quiz
  try { quiz = JSON.parse(src) } catch (e) { errors.push(`quiz не разбирается: ${e.message}`); return [] }
  if (!Array.isArray(quiz)) { errors.push('quiz: нужен массив вопросов'); return [] }
  return quiz.filter((q, i) => {
    const ok = q && typeof q.q === 'string' && Array.isArray(q.options) && q.options.length > 1 && q.why &&
      Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length
    if (!ok) errors.push(`quiz, вопрос ${i + 1}: нужны q, options (от двух), why и answer в диапазоне options`)
    return ok
  })
}

// Строки из JSON (тесты, вопросы, термины): HTML экранируем, чтобы `<stdint.h>` не пропал.
const safe = new Marked({ gfm: true, renderer: { html: t => esc(t.raw ?? t.text), code: t => codeBlock(t.text, t.lang) } })
export const inline = s => safe.parseInline(String(s ?? ''))
export const rich = s => safe.parse(String(s ?? ''))

const NAMES = { c: 'C', cpp: 'C++', bash: 'Терминал', sh: 'Терминал', cmake: 'CMake', dts: 'Devicetree', python: 'Python', makefile: 'Makefile', json: 'JSON', ini: 'INI', yaml: 'YAML' }
function codeBlock(code, lang) {
  lang = (lang || 'text').split(/\s/)[0]
  const body = hljs.getLanguage(lang) ? hljs.highlight(code, { language: lang, ignoreIllegals: true }).value : esc(code)
  return `<div class="code"><div class="code-bar"><span>${esc(NAMES[lang] ?? '')}</span><button type="button" class="copy">Копировать</button></div><pre tabindex="0"><code>${body}</code></pre></div>`
}

// [[слово :: пояснение]] — подсказка у слова, не уводящая со страницы.
const hint = {
  name: 'hint', level: 'inline',
  start: s => s.indexOf('[['),
  tokenizer(src) {
    const m = src.match(/^\[\[([^\]\n]+?) :: ([^\n]+?)\]\]/)
    if (m) return { type: 'hint', raw: m[0], text: m[1], note: m[2] }
  },
  renderer: t => `<span class="term" data-note="${esc(inline(t.note))}">${inline(t.text)}</span>`,
}
// Якорь — из слов заголовка: ссылка на раздел переживает перестановку разделов.
export const slug = s => s.replace(/<[^>]+>|&\w+;/g, ' ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')

// Markdown страницы → { html, toc, quiz, errors, links, widgets, steps }
export function render(src) {
  const out = { toc: [], quiz: [], errors: [], links: [], widgets: [], tags: [], steps: 0 }
  const marked = new Marked({
    gfm: true,
    extensions: [hint],
    renderer: {
      heading(t) {
        if (t.depth === 1 && !out.toc.length) return '' // название страницы уже стоит в шапке
        const label = this.parser.parseInline(t.tokens)
        if (t.depth > 3) return `<h${t.depth}>${label}</h${t.depth}>`
        const base = slug(label) || 'razdel', n = out.toc.filter(x => x.id === base || x.id.startsWith(base + '--')).length
        const id = n ? `${base}--${n + 1}` : base
        out.toc.push({ id, depth: t.depth, text: label.replace(/<[^>]+>/g, '') })
        return `<h${Math.max(2, t.depth)} id="${id}" tabindex="-1">${label}</h${Math.max(2, t.depth)}>`
      },
      code(t) {
        if ((t.lang || '').trim() === 'wiring') return renderWiring(t.text, out.errors)
        if ((t.lang || '').trim() !== 'quiz') return codeBlock(t.text, t.lang)
        const from = out.quiz.length
        out.quiz.push(...parseQuiz(t.text, out.errors).map(q => ({ q: inline(q.q), options: q.options.map(inline), answer: q.answer, why: inline(q.why) })))
        return `<div class="quiz" data-from="${from}" data-to="${out.quiz.length}"></div>`
      },
      link(t) {
        out.links.push(decodeURI(t.href))
        const ext = /^https?:/.test(t.href) ? ' target="_blank" rel="noopener"' : ''
        return `<a href="${esc(t.href)}"${ext}>${this.parser.parseInline(t.tokens)}</a>`
      },
      table(t) {
        const row = (cells, tag) => `<tr>${cells.map(c => `<${tag}${c.align ? ` style="text-align:${c.align}"` : ''}>${this.parser.parseInline(c.tokens)}</${tag}>`).join('')}</tr>`
        return `<div class="scroll" tabindex="0"><table><thead>${row(t.header, 'th')}</thead><tbody>${t.rows.map(r => row(r, 'td')).join('')}</tbody></table></div>`
      },
      checkbox: () => `<input type="checkbox" class="step" data-step="${out.steps++}" aria-label="Шаг ${out.steps} сделан">`,
      html(t) { out.tags.push(...[...(t.raw ?? t.text).matchAll(/<([a-zA-Z][\w.-]*)/g)].map(m => m[1].toLowerCase())); return t.raw ?? t.text },
    },
  })
  const one = p => {
    if (p.type === 'md') return marked.parse(p.text)
    if (p.type === 'svg') {
      const w = p.text.match(/viewBox="[\d.\s-]*?([\d.]+)\s+[\d.]+"/)?.[1] ?? 640
      return `<div class="fig" style="--w:${w}px">${p.text}</div>`
    }
    const inner = () => split(p.text, out.errors).map(one).join('')
    if (p.name === 'widget') {
      const id = p.arg.split(/\s/)[0]
      out.widgets.push(id)
      return `<div class="widget-slot" data-widget="${esc(id)}"></div>`
    }
    if (p.name === 'answer' || p.name === 'more') return `<details class="${p.name}"><summary>${inline(p.arg || BLOCKS[p.name])}</summary><div>${inner()}</div></details>`
    const title = p.name === 'task' && p.arg ? `Практика: ${p.arg}` : p.arg || BLOCKS[p.name] || p.name
    return `<section class="note ${esc(p.name)}"><p class="note-title">${inline(title)}</p>${inner()}</section>`
  }
  out.html = split(src, out.errors).map(one).join('\n')
  return out
}

export function curriculum() {
  return JSON.parse(text('curriculum.json')).modules.map(m => ({ ...m, lessons: m.lessons.map(([id, title]) => ({ id, title, module: m.id })) }))
}

export const projectIds = () => existsSync(ROOT + 'content/projects')
  ? readdirSync(ROOT + 'content/projects').filter(f => f.endsWith('.md')).map(f => f.slice(0, -3)).sort() : []
