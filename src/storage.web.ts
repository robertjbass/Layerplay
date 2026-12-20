import type { Storage } from './sessions'

let database: Promise<IDBDatabase> | undefined
function connect() {
  if (!database)
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('layerplay-sessions', 1)
      open.onupgradeneeded = () => open.result.createObjectStore('files')
      open.onerror = () => reject(open.error)
      open.onsuccess = () => resolve(open.result)
    }).catch((error) => {
      database = undefined
      throw error
    })
  return database
}
async function transaction<T>(mode: IDBTransactionMode, run: (files: IDBObjectStore) => IDBRequest<T>) {
  const db = await connect()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction('files', mode)
    const request = run(tx.objectStore('files'))
    tx.oncomplete = () => resolve(request.result)
    tx.onabort = () => reject(tx.error)
  })
}
export const storage: Storage = {
  async keys() {
    return (await transaction('readonly', (s) => s.getAllKeys())).map(String)
  },
  async get(key) {
    return transaction('readonly', (s) => s.get(key))
  },
  async put(key, value) {
    await transaction('readwrite', (s) => s.put(value, key))
  },
  async remove(key) {
    await transaction('readwrite', (s) => s.delete(key))
  },
}
