// Импорт вопросов ПДД (категория A,B) из репозитория etspring/pdd_russia в public/.
// Использование: node scripts/import-questions.mjs /путь/к/pdd_russia
// Без аргумента скрипт сам клонирует репозиторий во временную папку.
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

let repo = process.argv[2]
if (!repo) {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'pdd_russia-'))
  execSync(`git clone --depth 1 https://github.com/etspring/pdd_russia.git "${repo}"`, { stdio: 'inherit' })
}

const ticketsDir = path.join(repo, 'questions/A_B/tickets')
const outDir = path.resolve('public')
const imgOut = path.join(outDir, 'q-images')
fs.rmSync(imgOut, { recursive: true, force: true })
fs.mkdirSync(imgOut, { recursive: true })
fs.mkdirSync(path.join(outDir, 'data'), { recursive: true })

const questions = []
for (let t = 1; t <= 40; t++) {
  const raw = JSON.parse(fs.readFileSync(path.join(ticketsDir, `Билет ${t}.json`), 'utf8'))
  raw.forEach((q, i) => {
    let image = null
    if (q.image && !q.image.includes('no_image')) {
      const name = path.basename(q.image)
      fs.copyFileSync(path.join(repo, q.image), path.join(imgOut, name))
      image = `q-images/${name}`
    }
    questions.push({
      // В исходных данных id (md5) у нескольких вопросов совпадает, поэтому ключ — билет + номер.
      id: `${t}-${i + 1}`,
      ticket: t,
      number: i + 1,
      image,
      question: q.question.trim(),
      answers: q.answers.map((a) => a.answer_text.trim()),
      correct: q.answers.findIndex((a) => a.is_correct),
      tip: (q.answer_tip || '').trim(),
      topics: q.topic,
    })
  })
}

const bad = questions.filter((q) => q.correct < 0)
if (bad.length) throw new Error(`Нет правильного ответа: ${bad.map((q) => q.id).join(', ')}`)

fs.writeFileSync(path.join(outDir, 'data/questions.json'), JSON.stringify(questions))
console.log(`Готово: ${questions.length} вопросов, ${fs.readdirSync(imgOut).length} картинок`)
