import { Directory, File, Paths } from 'expo-file-system'
import type { Storage } from './sessions'

const root = new Directory(Paths.document, 'layerplay-sessions')
function file(key: string) {
  return new File(root, key)
}

export const storage: Storage = {
  async keys() {
    return root.exists ? root.list().map((f) => f.name) : []
  },
  async get(key) {
    const entry = file(key)
    return key.endsWith('.json') ? entry.text() : entry.arrayBuffer()
  },
  async put(key, value) {
    root.create({ idempotent: true, intermediates: true })
    // All destinations have unique names. An unfinished write is never a
    // readable manifest, and publishing it doesn't overwrite the prior one.
    const staging = file(key + '.part')
    try {
      await staging.write(value)
      await staging.move(file(key))
    } catch (error) {
      const partial = file(key + '.part')
      if (partial.exists) partial.delete()
      throw error
    }
  },
  async remove(key) {
    const entry = file(key)
    if (entry.exists) entry.delete()
  },
}
