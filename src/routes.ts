import type { Device } from './audio'
export type Routing = { input: Device; output: Device }
export type CurrentRoute = Partial<Routing>

export function mismatch(selected: Routing, actual: CurrentRoute) {
  for (const side of ['input', 'output'] as const) {
    const desired = selected[side]
    const current = actual[side]
    if (current && desired.uid && current.uid !== desired.uid)
      return (
        'The active ' +
        side +
        ' is ' +
        current.name +
        ' instead of ' +
        desired.name +
        '. Check audio settings.'
      )
  }
  return ''
}
