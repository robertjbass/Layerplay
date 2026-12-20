import {
  RATE,
  bassNotes,
  passModes,
  type PassMode,
  type BeatSound,
  loopRegion,
  sourceLength,
  trimLoop,
  validOverlap,
  type Metronome,
  type Track,
  type Region,
} from './audio.ts'

export type Storage = {
  keys(): Promise<string[]>
  get(key: string): Promise<string | ArrayBuffer | undefined>
  put(key: string, data: string | ArrayBuffer): Promise<void>
  remove(key: string): Promise<void>
}
export type Session = {
  bpm: number
  bars: number
  mode: Metronome
  sound?: BeatSound
  guideVolume?: number
  passMode?: PassMode
  freeform: boolean
  immediate: boolean
  freeCount: boolean
  presetCount: boolean
  reduce: boolean
  selected: number
  tracks: Track[]
}
export type Project = { id: string; name: string }
type SavedTrack = { raw?: string; clean?: string; gain: number; muted: boolean }
export type Manifest = Omit<Session, 'tracks'> &
  Project & {
    version: 1
    modified: number
    file: string
    rate: number
    frames: number
    region: Region
    tracks: SavedTrack[]
  }
const token = () => Date.now().toString(36) + Math.random().toString(36).slice(2)
export function newProject(): Project {
  return {
    id: token(),
    name:
      'Loop · ' +
      new Date().toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      }),
  }
}
const validFile = /^[a-z0-9]+-[a-z0-9]+\.json$/
function validate(m: Manifest, file: string) {
  if (
    !m ||
    m.version !== 1 ||
    m.file !== file ||
    !validFile.test(file) ||
    m.id !== file.split('-')[0] ||
    typeof m.name !== 'string' ||
    !m.name.trim() ||
    !Number.isSafeInteger(m.modified) ||
    m.rate !== RATE ||
    !Number.isSafeInteger(m.frames) ||
    m.frames <= 0 ||
    !Number.isInteger(m.region?.from) ||
    !Number.isInteger(m.region.to) ||
    m.region.from < 0 ||
    m.region.to <= m.region.from ||
    m.region.to > m.frames ||
    !validOverlap(m.region, m.frames) ||
    !Number.isInteger(m.bpm) ||
    m.bpm < 60 ||
    m.bpm > 180 ||
    ![1, 2, 4].includes(m.bars) ||
    !['Audio', 'Visual', 'Off'].includes(m.mode) ||
    (m.passMode !== undefined && !passModes.includes(m.passMode)) ||
    (m.guideVolume !== undefined &&
      (!Number.isFinite(m.guideVolume) || m.guideVolume < 0 || m.guideVolume > 3)) ||
    (m.sound !== undefined && m.sound !== 'Click' && !bassNotes.includes(m.sound)) ||
    ![m.freeform, m.immediate, m.freeCount, m.presetCount, m.reduce].every((b) => typeof b === 'boolean') ||
    !Array.isArray(m.tracks) ||
    !m.tracks.some((t) => t.raw) ||
    !Number.isInteger(m.selected) ||
    !m.tracks[m.selected]
  )
    throw new Error('This session is damaged or requires a newer version.')
  for (const t of m.tracks) {
    if (
      typeof t.muted !== 'boolean' ||
      !Number.isFinite(t.gain) ||
      t.gain < 0 ||
      t.gain > 1.5 ||
      (!t.raw && t.clean)
    )
      throw new Error('Invalid track.')
    for (const ref of [t.raw, t.clean])
      if (
        ref !== undefined &&
        (typeof ref !== 'string' || !ref.startsWith(m.id + '-') || !/^[a-z0-9]+-[a-z0-9]+\.pcm$/.test(ref))
      )
        throw new Error('Invalid audio reference.')
  }
}
const refs = (m: Manifest) =>
  new Set(m.tracks.flatMap((t) => [t.raw, t.clean]).filter((s): s is string => !!s))

export class SessionStore {
  private known = new WeakMap<Float32Array, string>()
  private last = 0
  constructor(storage: Storage) {
    this.storage = storage
  }
  private storage: Storage
  async list() {
    const newest = new Map<string, Manifest>()
    let unreadable = 0
    for (const key of await this.storage.keys()) {
      if (!validFile.test(key)) continue
      try {
        const data = await this.storage.get(key)
        if (typeof data !== 'string') throw new Error()
        const m = JSON.parse(data) as Manifest
        validate(m, key)
        this.last = Math.max(this.last, m.modified)
        if ((newest.get(m.id)?.modified ?? -1) < m.modified) newest.set(m.id, m)
      } catch {
        unreadable++
      }
    }
    return { items: Array.from(newest.values()).sort((a, b) => b.modified - a.modified), unreadable }
  }

  async load(m: Manifest): Promise<Session> {
    validate(m, m.file)
    const read = async (key: string) => {
      const bytes = await this.storage.get(key)
      if (!(bytes instanceof ArrayBuffer) || bytes.byteLength !== m.frames * 4)
        throw new Error('A recording is incomplete or missing. Other loops are safe.')
      const audio = new Float32Array(bytes)
      this.known.set(audio, key)
      return audio
    }
    const tracks: Track[] = []
    for (const t of m.tracks) {
      const track: Track = { muted: t.muted, gain: t.gain }
      if (t.raw) {
        track.take = { raw: await read(t.raw) }
        if (t.clean) track.take.clean = await read(t.clean)
      }
      tracks.push(track)
    }
    const { bpm, bars, mode, freeform, immediate, freeCount, presetCount, reduce, selected } = m
    return {
      bpm,
      bars,
      mode,
      ...(m.sound && { sound: m.sound }),
      ...(m.guideVolume !== undefined && { guideVolume: m.guideVolume }),
      ...(m.passMode && { passMode: m.passMode }),
      freeform,
      immediate,
      freeCount,
      presetCount,
      reduce,
      selected,
      tracks: trimLoop(tracks, m.region),
    }
  }

  async save(project: Project, state: Session, prior?: Manifest) {
    const { tracks, ...settings } = state
    const frames = sourceLength(tracks, 0)
    const created: string[] = []
    const reusable = prior?.id === project.id ? refs(prior) : undefined
    const audio = async (pcm: Float32Array) => {
      if (pcm.length !== frames) throw new Error('Mismatched audio length.')
      const cached = this.known.get(pcm)
      if (cached && reusable?.has(cached)) return cached
      const key = project.id + '-' + token() + '.pcm'
      const bytes =
        pcm.buffer instanceof ArrayBuffer &&
        pcm.byteOffset === 0 &&
        pcm.byteLength === pcm.buffer.byteLength
          ? pcm.buffer
          : pcm.slice().buffer
      await this.storage.put(key, bytes)
      created.push(key)
      this.known.set(pcm, key)
      return key
    }
    const saved: SavedTrack[] = []
    try {
      for (const t of tracks) {
        const source = t.take?.source ?? t.take
        saved.push({
          gain: t.gain,
          muted: t.muted,
          raw: source ? await audio(source.raw) : undefined,
          clean: source?.clean ? await audio(source.clean) : undefined,
        })
      }
      return await this.publish(
        {
          ...settings,
          ...project,
          rate: RATE,
          version: 1,
          frames,
          region: loopRegion(tracks, frames),
          tracks: saved,
        },
        prior,
      )
    } catch (error) {
      for (const key of created) await this.storage.remove(key).catch(() => {})
      throw error
    }
  }

  async rename(m: Manifest, name: string) {
    return this.publish({ ...m, name: name.trim() }, m)
  }
  async duplicate(m: Manifest) {
    return this.save({ ...newProject(), name: m.name + ' copy' }, await this.load(m))
  }
  private async publish(data: Omit<Manifest, 'modified' | 'file'>, prior?: Manifest) {
    const file = data.id + '-' + token() + '.json'
    const manifest = { ...data, file, modified: Math.max(Date.now(), this.last + 1) }
    validate(manifest, file)
    await this.storage.put(file, JSON.stringify(manifest))
    this.last = manifest.modified
    if (prior && prior.id === manifest.id) {
      const keep = refs(manifest)
      // Only retire the old version after the new one is committed.
      await this.storage.remove(prior.file).catch(() => {})
      for (const key of refs(prior)) if (!keep.has(key)) await this.storage.remove(key).catch(() => {})
    }
    return manifest
  }
  async delete(m: Manifest) {
    validate(m, m.file)
    const keys = (await this.storage.keys()).filter((k) => k.startsWith(m.id + '-'))
    for (const key of keys.filter((k) => k.endsWith('.json') && k !== m.file))
      await this.storage.remove(key)
    await this.storage.remove(m.file)
    for (const key of keys.filter((k) => !k.endsWith('.json')))
      await this.storage.remove(key).catch(() => {})
  }
}
