import { useEffect, useRef, useState } from 'react'
import { storage } from './storage'

export type Layout = 'Studio' | 'Mixer'
export type Appearance = 'Dark' | 'Light'

// Preserve Beta 3's layout key and default colors. Preference files stay
// outside the project manifest namespace so changing loops can't reset them.
const keys = { mixer: 'mixer.json', studioLight: 'studio.light.json', mixerDark: 'mixer.dark.json' }
type Choice = keyof typeof keys
type Settings = Partial<Record<Choice, boolean>>

export function usePerformanceLayout() {
  const [values, display] = useState<Settings>({})
  const [error, setError] = useState('')
  const queue = useRef(Promise.resolve())
  useEffect(() => {
    let mounted = true
    storage
      .keys()
      .then((files) => {
        if (!mounted) return
        // Keep choices made while loading the other preferences.
        display((current) => ({
          mixer: files.includes(keys.mixer),
          studioLight: files.includes(keys.studioLight),
          mixerDark: files.includes(keys.mixerDark),
          ...current,
        }))
      })
      .catch(() => {
        if (mounted) setError('Could not load your display settings.')
      })
    return () => {
      mounted = false
    }
  }, [])
  function save(choice: Choice, value: boolean) {
    display((current) => ({ ...current, [choice]: value }))
    const key = keys[choice]
    queue.current = queue.current
      .then(async () => {
        const saved = (await storage.keys()).includes(key)
        if (saved && !value) await storage.remove(key)
        if (!saved && value) await storage.put(key, JSON.stringify(true))
        setError('')
      })
      .catch(() => setError('Display changed for this session only. Tap to retry.'))
  }
  const layout: Layout = values.mixer ? 'Mixer' : 'Studio'
  const light = values.mixer ? !values.mixerDark : !!values.studioLight
  return {
    layout,
    light,
    error,
    choose: (next: Layout) => save('mixer', next === 'Mixer'),
    appearance: (next: Appearance) =>
      values.mixer ? save('mixerDark', next === 'Dark') : save('studioLight', next === 'Light'),
  }
}
