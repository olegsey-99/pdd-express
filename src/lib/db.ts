import Dexie, { type Table } from 'dexie'
import type { Progress } from './express'

export interface Question {
  id: string
  ticket: number
  number: number
  image: string | null
  question: string
  answers: string[]
  correct: number
  tip: string
  topics: string[]
}

/** Текущая серия: переживает перезагрузку страницы. */
export interface Session {
  key: 'current'
  ids: string[]
  index: number
  /** Ответы в этой серии: id → выбранный вариант. */
  chosen: Record<string, number>
}

export interface Meta {
  key: string
  value: unknown
}

class PddDb extends Dexie {
  progress!: Table<Progress, string>
  session!: Table<Session, string>
  meta!: Table<Meta, string>

  constructor() {
    super('pdd-express')
    this.version(1).stores({
      progress: 'id',
      session: 'key',
      meta: 'key',
    })
  }
}

export const db = new PddDb()

let questionsPromise: Promise<Question[]> | null = null
export function loadQuestions(): Promise<Question[]> {
  questionsPromise ??= fetch(`${import.meta.env.BASE_URL}data/questions.json`).then((r) => {
    if (!r.ok) throw new Error(`Не удалось загрузить вопросы: ${r.status}`)
    return r.json()
  })
  return questionsPromise
}

export async function loadProgress(): Promise<Map<string, Progress>> {
  const all = await db.progress.toArray()
  return new Map(all.map((p) => [p.id, p]))
}

export async function getLastBatch(): Promise<string[]> {
  return ((await db.meta.get('lastBatch'))?.value as string[]) ?? []
}

export async function exportData(): Promise<string> {
  return JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), progress: await db.progress.toArray() }, null, 1)
}

export async function importData(json: string): Promise<number> {
  const data = JSON.parse(json)
  if (!Array.isArray(data?.progress)) throw new Error('Файл не похож на экспорт прогресса')
  await db.transaction('rw', db.progress, db.session, async () => {
    await db.progress.clear()
    await db.progress.bulkPut(data.progress)
    await db.session.clear()
  })
  return data.progress.length
}

export async function resetAll(): Promise<void> {
  await db.transaction('rw', db.progress, db.session, db.meta, async () => {
    await db.progress.clear()
    await db.session.clear()
    await db.meta.clear()
  })
}
