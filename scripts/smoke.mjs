// npm run smoke [папка для скриншотов] — все страницы dist/index.html по file:// в двух темах и на двух ширинах.
// Нужен playwright-core и системный Chrome: PLAYWRIGHT=/путь/к/node_modules/playwright-core npm run smoke
import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { ROOT } from './content.mjs'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? `${homedir()}/Projects/audi-a4-engine-bay/node_modules/playwright-core`)
const shots = process.argv[2]
if (shots) mkdirSync(shots, { recursive: true })

const browser = await chromium.launch({ channel: 'chrome' })
const problems = []
let visited = 0
await Promise.all(['light', 'dark'].flatMap(theme => [1440, 390].map(async width => {
  const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme: theme })
  let at = ''
  page.on('console', m => ['error', 'warning'].includes(m.type()) && problems.push(`${theme} ${width} ${at}: ${m.text()}`))
  page.on('pageerror', e => problems.push(`${theme} ${width} ${at}: ${e.message}`))
  await page.goto(`file://${ROOT}dist/index.html`)
  const routes = await page.evaluate(() => {
    const d = JSON.parse(document.getElementById('data').textContent)
    return ['', 'plan', 'course', 'projects', 'market', 'skills', 'sandbox', 'interview', 'interview/cards', 'glossary', 'sources', 'nope', ...Object.keys(d.lessons).map(x => 'l/' + x), ...d.projects.map(p => 'p/' + p.id)]
  })
  await page.evaluate(() => { location.hash = '#/sandbox' })
  await page.waitForTimeout(50)
  routes.push(...await page.$$eval('main h2 a', a => a.map(x => x.hash.slice(2))))
  for (at of routes) {
    await page.evaluate(r => { location.hash = '#/' + r }, at)
    await page.waitForTimeout(30)
    visited++
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    if (over > 0) problems.push(`${theme} ${width} ${at}: страница шире экрана на ${over} px`)
    if (shots) await page.screenshot({ path: `${shots}/${theme}-${width}-${at.replace(/\W/g, '_') || 'home'}.png`, fullPage: true })
  }
  await page.close()
})))

// Прогресс: тест, отметка и заметка переживают перезагрузку; поиск понимает другие окончания слов.
const page = await browser.newPage()
await page.goto(`file://${ROOT}dist/index.html#/`)
const id = await page.evaluate(() => Object.values(JSON.parse(document.getElementById('data').textContent).lessons).find(l => l.quiz.length)?.id)
if (id) {
  await page.evaluate(x => { location.hash = '#/l/' + x }, id)
  await page.waitForSelector('fieldset')
  for (const q of await page.$$('fieldset')) await (await q.$('.opt')).click()
  await page.fill('#note', 'проверка')
  await page.click('#done')
  await page.reload()
  const s = await page.evaluate(() => JSON.parse(localStorage.getItem('embedded-academy')))
  if (!s?.done[id] || s.notes[id] !== 'проверка' || !s.quiz[id]) problems.push('прогресс не пережил перезагрузку')
  await page.keyboard.press('/')
  await page.fill('#q', 'прерываний')
  if (!await page.locator('#found a').count()) problems.push('поиск ничего не нашёл по слову «прерываний»')
}
await browser.close()
console.log(problems.length ? problems.join('\n') : 'Ошибок нет.')
console.log(`Открыто страниц: ${visited}`)
process.exitCode = problems.length ? 1 : 0
