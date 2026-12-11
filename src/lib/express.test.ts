import { describe, expect, it } from 'vitest'
import { applyAnswer, countByLevel, COOLDOWN_MS, nextReadyIn, selectBatch, type Progress } from './express'

const ids = Array.from({ length: 800 }, (_, i) => `q${i}`)
const T0 = 1_000_000_000_000

function answerAll(progress: Map<string, Progress>, batch: string[], now: number, correct = true) {
  for (const id of batch) progress.set(id, applyAnswer(progress.get(id), id, correct, now))
}

describe('applyAnswer', () => {
  it('поднимает уровень на верном ответе до «знаю отлично» и не выше', () => {
    let p = applyAnswer(undefined, 'a', true, T0)
    expect(p.level).toBe(1)
    p = applyAnswer(p, 'a', true, T0)
    p = applyAnswer(p, 'a', true, T0)
    p = applyAnswer(p, 'a', true, T0)
    expect(p.level).toBe(3)
    expect(p.correctCount).toBe(4)
  })

  it('ошибка сбрасывает уровень до «Без ответа» и ставит паузу', () => {
    let p = applyAnswer(undefined, 'a', true, T0)
    p = applyAnswer(p, 'a', true, T0)
    p = applyAnswer(p, 'a', false, T0)
    expect(p.level).toBe(0)
    expect(p.wrongCount).toBe(1)
    expect(p.availableAt).toBe(T0 + COOLDOWN_MS.wrong)
    expect(applyAnswer(undefined, 'b', false, T0).level).toBe(0)
  })
})

describe('selectBatch', () => {
  it('выбирает 20 разных вопросов', () => {
    const batch = selectBatch(ids, new Map(), T0)
    expect(batch).toHaveLength(20)
    expect(new Set(batch).size).toBe(20)
  })

  it('следующая серия сразу после ответа не повторяет вопросы — ни при верных, ни при ошибках', () => {
    const progress = new Map<string, Progress>()
    const seen = new Set<string>()
    let now = T0
    for (let s = 0; s < 30; s++) {
      const batch = selectBatch(ids, progress, now)
      for (const id of batch) {
        expect(seen.has(id)).toBe(false)
        seen.add(id)
      }
      answerAll(progress, batch, now, s % 2 === 0)
      now += 5 * 60 * 1000 // 5 минут между сериями
    }
  })

  it('«знаю отлично» больше не выпадает', () => {
    const progress = new Map<string, Progress>()
    for (const id of ids.slice(0, 790)) {
      progress.set(id, { id, level: 3, lastAnsweredAt: T0, availableAt: 0, correctCount: 3, wrongCount: 0 })
    }
    const batch = selectBatch(ids, progress, T0 + 1e10, { allowResting: true })
    expect(batch.sort()).toEqual(ids.slice(790).sort())
  })

  it('когда все отдыхают, без разрешения ничего не даёт, а досрочно — сначала не из прошлой серии', () => {
    const small = ['a', 'b', 'c', 'd']
    const progress = new Map<string, Progress>()
    answerAll(progress, small, T0)
    expect(selectBatch(small, progress, T0 + 1000)).toEqual([])
    expect(nextReadyIn(small, progress, T0 + 1000)).toBe(COOLDOWN_MS[1] - 1000)
    const early = selectBatch(small, progress, T0 + 1000, { size: 2, lastBatch: ['a', 'b'], allowResting: true })
    expect(early.sort()).toEqual(['c', 'd'])
  })

  it('вопрос возвращается после паузы', () => {
    const progress = new Map<string, Progress>()
    answerAll(progress, ['a'], T0)
    expect(selectBatch(['a'], progress, T0 + COOLDOWN_MS[1])).toEqual(['a'])
  })

  it('полный цикл: в итоге все 800 вопросов становятся «знаю отлично»', () => {
    const progress = new Map<string, Progress>()
    let now = T0
    let guard = 0
    while (countByLevel(ids, progress)[3] < ids.length && guard++ < 10_000) {
      const batch = selectBatch(ids, progress, now)
      answerAll(progress, batch, now, Math.random() > 0.2)
      now += 30 * 60 * 1000
    }
    expect(countByLevel(ids, progress)).toEqual([0, 0, 0, 800])
  })
})
