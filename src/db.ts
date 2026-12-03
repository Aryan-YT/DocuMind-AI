import type { DocRecord } from './types'
const DB_NAME = 'documind-local'; const STORE = 'documents'; const VERSION = 1
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION)
    req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains(STORE)) { const s = db.createObjectStore(STORE, { keyPath: 'id' }); s.createIndex('addedAt', 'addedAt') } }
    req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error)
  })
}
export async function getAllDocs(): Promise<DocRecord[]> { const db = await openDb(); return new Promise((res, rej) => { const r = db.transaction(STORE).objectStore(STORE).getAll(); r.onsuccess = () => res(r.result as DocRecord[]); r.onerror = () => rej(r.error) }) }
export async function putDoc(doc: DocRecord): Promise<void> { const db = await openDb(); return new Promise((res, rej) => { const r = db.transaction(STORE, 'readwrite').objectStore(STORE).put(doc); r.onsuccess = () => res(); r.onerror = () => rej(r.error) }) }
export async function deleteDoc(id: string): Promise<void> { const db = await openDb(); return new Promise((res, rej) => { const r = db.transaction(STORE, 'readwrite').objectStore(STORE).delete(id); r.onsuccess = () => res(); r.onerror = () => rej(r.error) }) }
export async function clearDocs(): Promise<void> { const db = await openDb(); return new Promise((res, rej) => { const r = db.transaction(STORE, 'readwrite').objectStore(STORE).clear(); r.onsuccess = () => res(); r.onerror = () => rej(r.error) }) }
