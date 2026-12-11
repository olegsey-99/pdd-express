import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { db, exportData, getLastBatch, importData, loadProgress, loadQuestions, resetAll, type Question, type Session } from './lib/db'
import { applyAnswer, countByLevel, LEVELS, MAX_LEVEL, nextReadyIn, selectBatch, type Level, type Progress } from './lib/express'
import './App.css'

type Screen = 'home' | 'quiz' | 'summary'

function formatWait(ms: number): string {
  const min = Math.ceil(ms / 60000)
  if (min < 60) return `${min} мин`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h} ч ${m} мин` : `${h} ч`
}

export default function App() {
  const [questions, setQuestions] = useState<Question[] | null>(null)
  const [progress, setProgress] = useState<Map<string, Progress>>(new Map())
  const [session, setSession] = useState<Session | null>(null)
  const [screen, setScreen] = useState<Screen>('home')
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    Promise.all([loadQuestions(), loadProgress(), db.session.get('current')])
      .then(([q, p, s]) => {
        setQuestions(q)
        setProgress(p)
        if (s) setSession(s)
      })
      .catch((e) => setError(String(e)))
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [])

  const byId = useMemo(() => new Map((questions ?? []).map((q) => [q.id, q])), [questions])
  const ids = useMemo(() => (questions ?? []).map((q) => q.id), [questions])

  const startBatch = useCallback(
    async (allowResting = false) => {
      const batch = selectBatch(ids, progress, Date.now(), { lastBatch: await getLastBatch(), allowResting })
      if (!batch.length) return
      const s: Session = { key: 'current', ids: batch, index: 0, chosen: {} }
      await db.session.put(s)
      setSession(s)
      setScreen('quiz')
    },
    [ids, progress],
  )

  const answer = useCallback(
    async (choice: number) => {
      if (!session) return
      const id = session.ids[session.index]
      if (id in session.chosen) return
      const q = byId.get(id)!
      const next = applyAnswer(progress.get(id), id, choice === q.correct, Date.now())
      const s = { ...session, chosen: { ...session.chosen, [id]: choice } }
      await db.transaction('rw', db.progress, db.session, async () => {
        await db.progress.put(next)
        await db.session.put(s)
      })
      setProgress((m) => new Map(m).set(id, next))
      setSession(s)
    },
    [session, byId, progress],
  )

  const goNext = useCallback(async () => {
    if (!session) return
    if (session.index + 1 < session.ids.length) {
      const s = { ...session, index: session.index + 1 }
      await db.session.put(s)
      setSession(s)
    } else {
      await db.transaction('rw', db.session, db.meta, async () => {
        await db.session.delete('current')
        await db.meta.put({ key: 'lastBatch', value: session.ids })
      })
      setScreen('summary')
    }
  }, [session])

  if (error) return <div className="page"><p className="error">{error}</p></div>
  if (!questions) return <div className="page"><p className="muted">Загрузка вопросов…</p></div>

  if (screen === 'quiz' && session) {
    return <Quiz key={session.ids[session.index]} session={session} byId={byId} progress={progress} onAnswer={answer} onNext={goNext} onExit={() => setScreen('home')} />
  }

  const counts = countByLevel(ids, progress)
  const wait = nextReadyIn(ids, progress, now)
  const done = counts[MAX_LEVEL] === ids.length

  if (screen === 'summary' && session) {
    const right = session.ids.filter((id) => session.chosen[id] === byId.get(id)!.correct).length
    return (
      <div className="page">
        <h1>Серия завершена</h1>
        <p className="big">{right} из {session.ids.length} верно</p>
        <Stats counts={counts} total={ids.length} />
        <div className="actions">
          {wait === 0 && !done && <button className="primary" onClick={() => startBatch()}>Продолжить</button>}
          <button onClick={() => { setSession(null); setScreen('home') }}>На главную</button>
        </div>
      </div>
    )
  }

  return (
    <div className="page">
      <h1>Экспресс-подготовка</h1>
      <p className="muted">ПДД, категории A и B · {ids.length} вопросов</p>
      <Stats counts={counts} total={ids.length} />
      <div className="actions">
        {session ? (
          <button className="primary" onClick={() => setScreen('quiz')}>
            Продолжить серию ({Object.keys(session.chosen).length}/{session.ids.length})
          </button>
        ) : done ? (
          <p className="big">Все вопросы на «знаю отлично» 🎉</p>
        ) : wait === 0 ? (
          <button className="primary" onClick={() => startBatch()}>Начать серию</button>
        ) : (
          <>
            <p>Все оставшиеся вопросы недавно были. Следующий появится через {formatWait(wait ?? 0)}.</p>
            <button onClick={() => startBatch(true)}>Повторить досрочно</button>
          </>
        )}
      </div>
      <DataTools onChanged={async () => { setProgress(await loadProgress()); setSession(null) }} />
    </div>
  )
}

function Stats({ counts, total }: { counts: number[]; total: number }) {
  return (
    <div className="stats">
      <div className="bar">
        {counts.map((c, i) => <span key={i} className={`lvl${i}`} style={{ flexGrow: c }} />)}
      </div>
      <div className="tiles">
        {counts.map((c, i) => (
          <div key={i} className={`tile lvl${i}`}>
            <b>{c}</b>
            <span>{LEVELS[i]}</span>
          </div>
        ))}
      </div>
      <p className="muted">Выучено {Math.round((counts[MAX_LEVEL] / total) * 100)}%</p>
    </div>
  )
}

function Quiz(props: {
  session: Session
  byId: Map<string, Question>
  progress: Map<string, Progress>
  onAnswer: (i: number) => void
  onNext: () => void
  onExit: () => void
}) {
  const { session, byId, progress, onAnswer, onNext, onExit } = props
  const id = session.ids[session.index]
  const q = byId.get(id)!
  const chosen = session.chosen[id]
  const answered = chosen !== undefined
  // Уровень до ответа запоминаем при первом показе вопроса.
  const levelBefore = useRef<Level>(progress.get(id)?.level ?? 0)
  const levelAfter = progress.get(id)?.level ?? 0
  // Защита от мисклика: первое нажатие выбирает вариант, повторное — подтверждает.
  const [selected, setSelected] = useState<number | null>(null)
  const pick = useCallback(
    (i: number) => {
      if (answered) return
      if (selected === i) onAnswer(i)
      else setSelected(i)
    },
    [answered, selected, onAnswer],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const n = Number(e.key)
      if (!answered && n >= 1 && n <= q.answers.length) pick(n - 1)
      else if (!answered && selected !== null && e.key === 'Enter') { e.preventDefault(); onAnswer(selected) }
      else if (answered && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onNext() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [answered, selected, q, pick, onAnswer, onNext])

  return (
    <div className="page quiz">
      <header>
        <button className="link" onClick={onExit}>← Выйти</button>
        <span>{session.index + 1} / {session.ids.length}</span>
      </header>
      <div className="progressline"><span style={{ width: `${((session.index + (answered ? 1 : 0)) / session.ids.length) * 100}%` }} /></div>
      <p className="muted small">
        Билет {q.ticket}, вопрос {q.number} · <span className={`badge lvl${levelBefore.current}`}>{LEVELS[levelBefore.current]}</span>
      </p>
      {q.image && <img src={`${import.meta.env.BASE_URL}${q.image}`} alt="" />}
      <h2>{q.question}</h2>
      <ol className="answers">
        {q.answers.map((a, i) => {
          const cls = !answered ? (i === selected ? 'selected' : '') : i === q.correct ? 'right' : i === chosen ? 'wrong' : 'dim'
          return (
            <li key={i}>
              <button className={cls} disabled={answered} onClick={() => pick(i)}>
                <span className="num">{i + 1}</span>
                <span className="text">{a}</span>
                {!answered && i === selected && <span className="confirm">Нажмите ещё раз</span>}
              </button>
            </li>
          )
        })}
      </ol>
      {answered && (
        <div className={`feedback ${chosen === q.correct ? 'ok' : 'bad'}`}>
          <p className="verdict">
            {chosen === q.correct ? 'Верно' : 'Неверно'} · {LEVELS[levelBefore.current]} → {LEVELS[levelAfter]}
          </p>
          {q.tip && <p className="tip">{q.tip}</p>}
          <button className="primary" onClick={onNext}>
            {session.index + 1 < session.ids.length ? 'Дальше' : 'Завершить серию'}
          </button>
        </div>
      )}
    </div>
  )
}

function DataTools({ onChanged }: { onChanged: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const download = async () => {
    const blob = new Blob([await exportData()], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `pdd-progress-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const upload = async (f: File) => {
    try {
      const n = await importData(await f.text())
      alert(`Прогресс загружен: ${n} вопросов`)
      onChanged()
    } catch (e) {
      alert(String(e))
    }
  }
  const reset = async () => {
    if (!confirm('Сбросить весь прогресс? Это нельзя отменить.')) return
    await resetAll()
    onChanged()
  }
  return (
    <footer className="tools">
      <button className="link" onClick={download}>Сохранить прогресс в файл</button>
      <button className="link" onClick={() => fileRef.current?.click()}>Загрузить из файла</button>
      <button className="link danger" onClick={reset}>Сбросить</button>
      <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
    </footer>
  )
}
