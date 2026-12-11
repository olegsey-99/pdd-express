// Логика экспресс-режима. Чистые функции без доступа к базе — их легко тестировать.

export const LEVELS = ['Без ответа', 'Знаю', 'Знаю хорошо', 'Знаю отлично'] as const
export type Level = 0 | 1 | 2 | 3
export const MAX_LEVEL: Level = 3
export const BATCH_SIZE = 20

const HOUR = 60 * 60 * 1000

/**
 * Сколько вопрос «отдыхает» после ответа, прежде чем снова может выпасть.
 * Ключ — уровень после ответа. Ошибка тоже даёт паузу, чтобы вопрос не вернулся
 * через пять минут и не был «выучен» за один вечер.
 */
export const COOLDOWN_MS: Record<'wrong' | 1 | 2, number> = {
  wrong: 20 * HOUR,
  1: 20 * HOUR,
  2: 44 * HOUR,
}

export interface Progress {
  id: string
  level: Level
  lastAnsweredAt: number
  /** Раньше этого момента вопрос не выбирается (если есть из чего выбирать). */
  availableAt: number
  correctCount: number
  wrongCount: number
}

export function applyAnswer(prev: Progress | undefined, id: string, isCorrect: boolean, now: number): Progress {
  const level = (prev?.level ?? 0) as number
  // Ошибка полностью сбрасывает вопрос до «Без ответа».
  const nextLevel = (isCorrect ? Math.min(level + 1, MAX_LEVEL) : 0) as Level
  const cooldown = !isCorrect ? COOLDOWN_MS.wrong : nextLevel === 1 || nextLevel === 2 ? COOLDOWN_MS[nextLevel] : 0
  return {
    id,
    level: nextLevel,
    lastAnsweredAt: now,
    availableAt: now + cooldown,
    correctCount: (prev?.correctCount ?? 0) + (isCorrect ? 1 : 0),
    wrongCount: (prev?.wrongCount ?? 0) + (isCorrect ? 0 : 1),
  }
}

export function countByLevel(ids: string[], progress: Map<string, Progress>): [number, number, number, number] {
  const counts: [number, number, number, number] = [0, 0, 0, 0]
  for (const id of ids) counts[progress.get(id)?.level ?? 0]++
  return counts
}

function shuffle<T>(arr: T[], rng: () => number): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/**
 * Выбирает до `size` вопросов для новой серии:
 * 1) из всех не выученных («знаю отлично» исключаются навсегда);
 * 2) случайно среди тех, у кого закончилась пауза;
 * 3) только если явно разрешено (`allowResting`, кнопка «Повторить досрочно»),
 *    добирает вопросы, у которых пауза закончится раньше всего, —
 *    и в последнюю очередь те, что были в прошлой серии.
 */
export function selectBatch(
  ids: string[],
  progress: Map<string, Progress>,
  now: number,
  opts: { size?: number; lastBatch?: string[]; rng?: () => number; allowResting?: boolean } = {},
): string[] {
  const size = opts.size ?? BATCH_SIZE
  const rng = opts.rng ?? Math.random
  const last = new Set(opts.lastBatch ?? [])

  const open = ids.filter((id) => (progress.get(id)?.level ?? 0) < MAX_LEVEL)
  const ready = open.filter((id) => (progress.get(id)?.availableAt ?? 0) <= now)
  const picked = shuffle(ready, rng).slice(0, size)
  if (picked.length >= size || !opts.allowResting) return picked

  const resting = open
    .filter((id) => (progress.get(id)?.availableAt ?? 0) > now)
    .sort((a, b) => {
      const byLast = Number(last.has(a)) - Number(last.has(b))
      return byLast || progress.get(a)!.availableAt - progress.get(b)!.availableAt
    })
  return [...picked, ...resting.slice(0, size - picked.length)]
}

/** Через сколько миллисекунд появится хоть один «отдохнувший» вопрос (0 — уже есть). */
export function nextReadyIn(ids: string[], progress: Map<string, Progress>, now: number): number | null {
  let min: number | null = null
  for (const id of ids) {
    const p = progress.get(id)
    if (p?.level === MAX_LEVEL) continue
    const wait = Math.max(0, (p?.availableAt ?? 0) - now)
    if (min === null || wait < min) min = wait
  }
  return min
}
