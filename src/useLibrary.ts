import { useEffect, useRef, useState } from 'react'
import { newProject, SessionStore, type Manifest, type Project, type Session } from './sessions'
import { storage } from './storage'

const store = new SessionStore(storage)
export type LibraryPanel = 'welcome' | 'library' | null

export function useLibrary(session: Session, restore: (state?: Session) => void) {
  const [project, assign] = useState<Project>(newProject)
  const [panel, setPanel] = useState<LibraryPanel>(null)
  const [items, show] = useState<Manifest[]>([])
  const [pending, setPending] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState('')
  const [error, report] = useState('')
  const [retry, increment] = useState(0)
  const queue = useRef(Promise.resolve())
  const last = useRef<Manifest | undefined>(undefined)
  const active = useRef(false)
  const sequence = useRef(0)
  function upsert(m: Manifest) {
    show((list) => [m, ...list.filter((item) => item.id !== m.id)])
  }
  useEffect(() => {
    let canceled = false
    store
      .list()
      .then(({ items, unreadable }) => {
        if (canceled) return
        show((current) => [...current, ...items.filter((m) => !current.some((item) => item.id === m.id))])
        if (unreadable) report('Some saved sessions could not be read.')
        if (items.length && !active.current) setPanel('welcome')
      })
      .catch(() => {
        if (!canceled) report('Local storage is unavailable. Export your mix before leaving.')
      })
    return () => {
      canceled = true
    }
  }, [])
  useEffect(() => {
    if (!session.tracks.some((t) => t.take)) {
      sequence.current++
      setFailure('')
      setSaving(false)
      return
    }
    active.current = true
    const ticket = ++sequence.current
    setSaving(true)
    queue.current = queue.current.then(async () => {
      try {
        const prior = last.current?.id === project.id ? last.current : undefined
        const saved = await store.save(project, session, prior)
        last.current = saved
        upsert(saved)
        if (ticket === sequence.current) setFailure('')
      } catch {
        if (ticket === sequence.current) setFailure('Not saved. Check free space or export this mix.')
      } finally {
        if (ticket === sequence.current) setSaving(false)
      }
    })
  }, [session, project, retry])

  async function perform(job: () => Promise<void>) {
    if (pending) return
    setPending(true)
    report('')
    try {
      await queue.current
      await job()
    } catch (err) {
      report(err instanceof Error ? err.message : 'Unable to update this loop.')
    } finally {
      setPending(false)
    }
  }
  function detach() {
    last.current = undefined
    assign(newProject())
    setFailure('')
  }
  function startNew() {
    detach()
    restore()
    setPanel(null)
  }
  return {
    items,
    panel,
    pending,
    saving,
    error,
    failure,
    current: session.tracks.some((t) => t.take) ? project.id : undefined,
    retry: () => increment((n) => n + 1),
    dismissWelcome: () => {
      active.current = true
      setPanel(null)
    },
    detach,
    show: () => {
      active.current = true
      setPanel('library')
    },
    close: () => {
      if (!pending) {
        setPanel(null)
        report('')
      }
    },
    startNew,
    open: (m: Manifest) =>
      perform(async () => {
        const loaded = await store.load(m)
        last.current = m
        assign({ id: m.id, name: m.name })
        restore(loaded)
        setPanel(null)
      }),
    rename: (m: Manifest, name: string) =>
      perform(async () => {
        if (!name.trim()) throw new Error('Enter a loop name.')
        const saved = await store.rename(m, name)
        upsert(saved)
        if (m.id === project.id) {
          last.current = saved
          assign({ id: saved.id, name: saved.name })
        }
      }),
    duplicate: (m: Manifest) => perform(async () => upsert(await store.duplicate(m))),
    remove: (m: Manifest) =>
      perform(async () => {
        await store.delete(m)
        show((list) => list.filter((item) => item.id !== m.id))
        if (m.id === project.id) {
          detach()
          restore()
        }
      }),
  }
}
