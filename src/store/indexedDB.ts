import type { Table } from 'dexie'
import Dexie from 'dexie'

const db = new Dexie('icones')

db.version(1).stores({
  collections: 'id, data',
})

db.version(2).stores({
  collections: 'id, data',
  sketchIndexes: 'id',
})

const collections: Table = (db as any).collections
const sketchIndexes: Table = (db as any).sketchIndexes

export async function loadCollection(id: string) {
  try {
    return await collections.get(id)
  }
  catch {
    return undefined
  }
}

export async function saveCollection(id: string, data: any) {
  try {
    return await collections.put({ id, data })
  }
  catch {
    // Ignore storage quota or private-mode IndexedDB errors
  }
}

export async function loadSketchIndex(id: string): Promise<ArrayBuffer | null> {
  try {
    const row = await sketchIndexes.get(id)
    return row?.buffer instanceof ArrayBuffer
      ? row.buffer
      : null
  }
  catch {
    return null
  }
}

export async function saveSketchIndex(id: string, buffer: ArrayBuffer): Promise<void> {
  try {
    await sketchIndexes.put({ id, buffer })
  }
  catch {
    // Ignore storage quota or private-mode IndexedDB errors
  }
}

export default db
