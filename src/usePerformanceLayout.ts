import { useEffect, useRef, useState } from 'react'
import { storage } from './storage'

export type Layout = 'Studio' | 'Mixer'
// A device preference outside the project manifest namespace. Absence is
// Studio, so clearing or duplicating a project cannot change the layout.
const key = 'mixer.json'
export function usePerformanceLayout() {
  const [layout, display] = useState<Layout>('Studio')
  const [error, setError] = useState('')
  const changed = useRef(false)
  const queue = useRef(Promise.resolve())
  useEffect(() => {
    let mounted = true
    storage
      .keys()
      .then((keys) => {
        if (mounted && !changed.current && keys.includes(key)) display('Mixer')
      })
      .catch(() => {
        if (mounted) setError('Could not load your layout.')
      })
    return () => {
      mounted = false
    }
  }, [])
  function choose(next: Layout) {
    changed.current = true
    display(next)
    setError('')
    queue.current = queue.current
      .then(async () => {
        const saved = (await storage.keys()).includes(key)
        if (saved && next === 'Studio') await storage.remove(key)
        if (!saved && next === 'Mixer') await storage.put(key, JSON.stringify(next))
        setError('')
      })
      .catch(() => setError('Layout changed for this session only. Tap to retry.'))
  }
  return { layout, choose, error }
}
