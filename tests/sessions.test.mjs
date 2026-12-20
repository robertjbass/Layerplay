import test from 'node:test'
import assert from 'node:assert/strict'
import { trimLoop, empty, mix } from '../src/audio.ts'
import { SessionStore, newProject } from '../src/sessions.ts'

function mock() {
  const data = new Map()
  let writes = 0
  const storage = {
    keys: async () => [...data.keys()],
    get: async (key) => structuredClone(data.get(key)),
    put: async (key, value) => {
      if (key.endsWith('.pcm')) writes++
      data.set(key, structuredClone(value))
    },
    remove: async (key) => {
      data.delete(key)
    },
  }
  return { data, storage, writes: () => writes, store: new SessionStore(storage) }
}
function state() {
  const raw = Float32Array.from({ length: 48000 }, (_, i) => 0.54 * Math.cos(i * 0.2))
  return {
    tracks: [
      { take: { raw, clean: raw.map((x) => x / 4) }, gain: 0.8, muted: false },
      { take: { raw: raw.slice() }, gain: 1.5, muted: true },
      empty(),
    ],
    bpm: 103,
    bars: 4,
    mode: 'Visual',
    sound: 'A',
    guideVolume: 2.25,
    passMode: 'New track',
    freeform: false,
    immediate: true,
    freeCount: false,
    presetCount: true,
    reduce: true,
    selected: 2,
  }
}
test('Reload restores every source, optional cleaned version, trim, mute, volume and settings without rewriting PCM', async () => {
  const { store, storage, writes } = mock()
  const original = state(),
    project = newProject()
  const first = await store.save(project, original)
  const edited = { ...original, tracks: trimLoop(original.tracks, { from: 7500, to: 40000 }) }
  edited.tracks[0].gain = 1.25
  const second = await store.save(project, edited, first)
  assert.equal(writes(), 3)
  const reopened = new SessionStore(storage)
  const { items } = await reopened.list()
  assert.deepEqual(items, [JSON.parse(JSON.stringify(second))])
  const restored = await reopened.load(items[0])
  assert.deepEqual(mix(restored.tracks, true), mix(edited.tracks, true))
  assert.deepEqual(restored, edited)
  assert.deepEqual(
    trimLoop(restored.tracks, { from: 0, to: 48000 })[0].take.raw,
    original.tracks[0].take.raw,
  )
})
test('Failed audio and metadata writes retain the previous completed session', async () => {
  for (const ext of ['.pcm', '.json']) {
    const { store, storage, data } = mock()
    const project = newProject(),
      first = await store.save(project, state())
    const put = storage.put
    storage.put = async (k, v) => {
      if (k.endsWith(ext)) throw new Error('disk full')
      await put(k, v)
    }
    await assert.rejects(store.save(project, state(), first), /disk full/)
    const items = (await store.list()).items
    assert.equal(items.length, 1)
    assert.equal(items[0].file, first.file)
    assert.equal(data.size, 4)
    assert.deepEqual(mix((await store.load(first)).tracks, true), mix(state().tracks, true))
  }
})
test('Independent duplicate, rename, delete and recovery with unreadable files', async () => {
  const { store, data } = mock()
  const first = await store.save(newProject(), state())
  const named = await store.rename(first, '  Guitar  ')
  const copy = await store.duplicate(named)
  assert.equal(copy.name, 'Guitar copy')
  assert.notEqual(copy.tracks[0].raw, named.tracks[0].raw)
  await store.delete(copy)
  data.set('broken-123.json', '{')
  data.set('other-123.json', JSON.stringify({ ...named, id: 'other', file: 'other-123.json', version: 2 }))
  const { items, unreadable } = await store.list()
  assert.equal(unreadable, 2)
  assert.equal(items.length, 1)
  assert.equal(items[0].name, 'Guitar')
  await store.load(items[0])
  data.delete(named.tracks[0].raw)
  await assert.rejects(store.load(named), /incomplete/)
})

test('reopening smooth overlap retains the tail, original samples and exact mix', async () => {
  const { store, storage } = mock()
  const initial = state()
  const project = newProject()
  const region = { from: 2000, to: 43000, overlap: 5000 }
  const edited = { ...initial, tracks: trimLoop(initial.tracks, region) }
  const manifest = await store.save(project, edited)
  const restored = await new SessionStore(storage).load(manifest)
  assert.deepEqual(mix(restored.tracks, false), mix(edited.tracks, false))
  assert.equal(restored.tracks[0].take.overlap, 5000)
  assert.deepEqual(restored.tracks[0].take.source.raw, initial.tracks[0].take.raw)
})
