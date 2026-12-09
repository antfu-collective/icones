import type { IconifyJSONLike, IconSvgInput, SketchAlgorithm, SketchIndex, SketchMatch } from '../sketch-match'
import type { SketchWorkerRequest, SketchWorkerResponse } from './sketch-worker'
import { addCollection } from 'iconify-icon'
import { collections } from '../data'
import { staticPath } from '../env'
import { buildIndexFromIconifyJSON, deserializeIndex, matchIcon, mergeIndexes, serializeIndex } from '../sketch-match'
import { loadCollection, loadSketchIndex, saveSketchIndex } from '../store/indexedDB'
import { favoritedCollectionIds, isExcludedCollection } from '../store/localstorage'
import SketchWorker from './sketch-worker?worker'

const CACHE_VERSION = 'v1'

/**
 * Curated popular icon sets indexed progressively for `/collection/all`,
 * ordered smallest-and-most-popular first so matches appear within ~300 ms.
 */
export const POPULAR_SKETCH_COLLECTIONS = [
  'radix-icons',
  'octicon',
  'heroicons',
  'lucide',
  'fa6-regular',
  'uil',
  'bx',
  'ion',
  'fa6-solid',
  'carbon',
  'mingcute',
  'bi',
  'ri',
  'tabler',
  'mdi',
  'ph',
  'solar',
  'ic',
  'material-symbols',
] as const

export interface SketchLoadProgress {
  doneSets: number
  totalSets: number
  iconCount: number
  source: 'prebuilt' | 'progressive' | 'collection'
}

const memoryCache = new Map<string, SketchIndex>()
const jsonCache = new Map<string, IconifyJSONLike>()
const inFlight = new Map<string, Promise<SketchIndex>>()
let prebuiltChecked = false
let prebuiltIndex: SketchIndex | null = null

let workerInstance: Worker | null = null
let nextRequestId = 1
const pendingWorkerRequests = new Map<number, {
  resolve: (buffer: ArrayBuffer) => void
  reject: (err: Error) => void
}>()

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined')
    return null
  if (!workerInstance) {
    try {
      workerInstance = new SketchWorker({ name: 'IconesSketchWorker' })
      workerInstance.addEventListener('message', (event: MessageEvent<SketchWorkerResponse>) => {
        const { requestId, buffer, error } = event.data
        const pending = pendingWorkerRequests.get(requestId)
        if (!pending)
          return
        pendingWorkerRequests.delete(requestId)
        if (error || !buffer)
          pending.reject(new Error(error || 'Empty worker response'))
        else
          pending.resolve(buffer)
      })
      workerInstance.addEventListener('error', (err) => {
        for (const pending of pendingWorkerRequests.values())
          pending.reject(new Error(err.message || 'Sketch worker crashed'))
        pendingWorkerRequests.clear()
        workerInstance = null
      })
    }
    catch {
      return null
    }
  }
  return workerInstance
}

async function buildInWorker(
  iconifyJson: IconifyJSONLike,
  algorithm: SketchAlgorithm,
  includePrefix: boolean,
): Promise<ArrayBuffer> {
  const worker = getWorker()
  if (!worker) {
    const index = buildIndexFromIconifyJSON(iconifyJson, { algorithm, includePrefix })
    return serializeIndex(index)
  }

  const requestId = nextRequestId++
  return await new Promise<ArrayBuffer>((resolve, reject) => {
    pendingWorkerRequests.set(requestId, { resolve, reject })
    const message: SketchWorkerRequest = {
      requestId,
      iconifyJson,
      algorithm,
      includePrefix,
    }
    worker.postMessage(message)
  })
}

async function fetchCollectionIconifyJSON(id: string): Promise<IconifyJSONLike> {
  const mem = jsonCache.get(id)
  if (mem)
    return mem

  const cached = await loadCollection(id).catch(() => null)
  if (cached?.data?.icons) {
    addCollection(cached.data)
    const data = cached.data as IconifyJSONLike
    jsonCache.set(id, data)
    return data
  }

  const res = await fetch(`${staticPath}/collections/${id}.json`)
  if (!res.ok)
    throw new Error(`Failed to fetch collection ${id}: ${res.status}`)
  const data = await res.json() as IconifyJSONLike
  addCollection(data as any)
  jsonCache.set(id, data)
  return data
}

function cacheKey(id: string, algorithm: SketchAlgorithm, includePrefix: boolean): string {
  return `${CACHE_VERSION}:${id}:${algorithm}:${includePrefix ? 'p' : 'n'}`
}

/**
 * Load or build a SketchIndex for one icon collection, cached in memory and IndexedDB.
 */
export async function getCollectionSketchIndex(
  id: string,
  algorithm: SketchAlgorithm = 'hybrid',
  includePrefix = false,
): Promise<SketchIndex> {
  const key = cacheKey(id, algorithm, includePrefix)
  const mem = memoryCache.get(key)
  if (mem)
    return mem

  const existing = inFlight.get(key)
  if (existing)
    return existing

  const task = (async () => {
    const stored = await loadSketchIndex(key)
    if (stored) {
      try {
        const index = deserializeIndex(stored)
        memoryCache.set(key, index)
        return index
      }
      catch {
        // Corrupt or outdated cache entry; rebuild below
      }
    }

    const json = await fetchCollectionIconifyJSON(id)
    const buffer = await buildInWorker(json, algorithm, includePrefix)
    const index = deserializeIndex(buffer)
    memoryCache.set(key, index)
    void saveSketchIndex(key, buffer)
    return index
  })()

  inFlight.set(key, task)
  try {
    return await task
  }
  finally {
    inFlight.delete(key)
  }
}

/**
 * Try loading an optional prebuilt global sketch index (`/sketch-index.bin`)
 * generated by `scripts/build-sketch-index.ts`.
 */
async function tryLoadPrebuiltAllIndex(algorithm: SketchAlgorithm): Promise<SketchIndex | null> {
  if (algorithm !== 'hybrid')
    return null
  if (prebuiltChecked)
    return prebuiltIndex
  prebuiltChecked = true
  try {
    const res = await fetch(`${staticPath}/sketch-index.bin`)
    if (!res.ok)
      return null
    const buffer = await res.arrayBuffer()
    if (buffer.byteLength < 16)
      return null
    // Verify 'SKM1' magic so SPA HTML fallback responses are cleanly ignored
    const magic = new DataView(buffer).getUint32(0, true)
    if (magic !== 0x314D4B53)
      return null
    prebuiltIndex = deserializeIndex(buffer)
    return prebuiltIndex
  }
  catch {
    return null
  }
}

/**
 * Filter a prefixed SketchIndex so only icons from allowed collections remain.
 */
export function filterSketchIndexByCollections(
  index: SketchIndex,
  allowedCollections: ReadonlySet<string>,
): SketchIndex {
  const keptIndices: number[] = []
  for (let i = 0; i < index.ids.length; i++) {
    const id = index.ids[i]
    const colon = id.indexOf(':')
    const prefix = colon === -1
      ? id
      : id.slice(0, colon)
    if (allowedCollections.has(prefix))
      keptIndices.push(i)
  }

  if (keptIndices.length === index.ids.length)
    return index

  const { dims, algorithm } = index
  const ids = keptIndices.map(i => index.ids[i])

  if (index.vectors instanceof Uint8Array) {
    const vectors = new Uint8Array(keptIndices.length * dims)
    for (let k = 0; k < keptIndices.length; k++) {
      const src = keptIndices[k] * dims
      vectors.set(index.vectors.subarray(src, src + dims), k * dims)
    }
    return { algorithm, dims, ids, vectors }
  }

  const vectors = new Int8Array(keptIndices.length * dims)
  const norms = index.norms
    ? new Float32Array(keptIndices.length)
    : undefined
  for (let k = 0; k < keptIndices.length; k++) {
    const srcIdx = keptIndices[k]
    const src = srcIdx * dims
    vectors.set(index.vectors.subarray(src, src + dims), k * dims)
    if (norms && index.norms)
      norms[k] = index.norms[srcIdx]
  }
  return { algorithm, dims, ids, vectors, norms }
}

/**
 * Load or progressively build a merged SketchIndex across favorited and popular collections
 * for `/collection/all`. Calls `onUpdate` as each collection finishes indexing so the user
 * gets live results almost immediately.
 */
export async function loadAllSketchIndex(
  algorithm: SketchAlgorithm,
  options: {
    signal?: AbortSignal
    onUpdate: (index: SketchIndex, progress: SketchLoadProgress) => void
  },
): Promise<SketchIndex | null> {
  const availableIds = new Set(
    collections
      .filter(c => !isExcludedCollection(c))
      .map(c => c.id),
  )

  const prebuilt = await tryLoadPrebuiltAllIndex(algorithm)
  if (options.signal?.aborted)
    return null
  if (prebuilt) {
    const filtered = filterSketchIndexByCollections(prebuilt, availableIds)
    options.onUpdate(filtered, {
      doneSets: 1,
      totalSets: 1,
      iconCount: filtered.ids.length,
      source: 'prebuilt',
    })
    return filtered
  }

  // Prioritize user's favorite collections first, then curated popular sets
  const queue: string[] = []
  const seen = new Set<string>()
  for (const id of [
    ...favoritedCollectionIds.value,
    ...POPULAR_SKETCH_COLLECTIONS,
  ]) {
    if (availableIds.has(id) && !seen.has(id)) {
      seen.add(id)
      queue.push(id)
    }
  }

  if (!queue.length)
    return null

  const loaded: SketchIndex[] = []
  let iconCount = 0

  for (let i = 0; i < queue.length; i++) {
    if (options.signal?.aborted)
      return null
    try {
      const idx = await getCollectionSketchIndex(queue[i], algorithm, true)
      if (options.signal?.aborted)
        return null
      loaded.push(idx)
      iconCount += idx.ids.length
      const merged = loaded.length === 1
        ? loaded[0]
        : mergeIndexes(loaded)
      options.onUpdate(merged, {
        doneSets: i + 1,
        totalSets: queue.length,
        iconCount,
        source: 'progressive',
      })
    }
    catch {
      // Skip any collection that fails to fetch
    }
  }

  if (!loaded.length)
    return null
  return loaded.length === 1
    ? loaded[0]
    : mergeIndexes(loaded)
}

/**
 * Load a merged SketchIndex covering the collections present in `/collection/recent`.
 */
export async function loadRecentSketchIndex(
  recentIconIds: readonly string[],
  algorithm: SketchAlgorithm,
  signal?: AbortSignal,
): Promise<SketchIndex | null> {
  const prefixes = Array.from(new Set(
    recentIconIds
      .map(id => id.split(':')[0])
      .filter(Boolean),
  ))
  if (!prefixes.length)
    return null

  const loaded: SketchIndex[] = []
  for (const prefix of prefixes) {
    if (signal?.aborted)
      return null
    try {
      const idx = await getCollectionSketchIndex(prefix, algorithm, true)
      loaded.push(idx)
    }
    catch {
      // Skip unavailable collections
    }
  }

  if (!loaded.length)
    return null
  return loaded.length === 1
    ? loaded[0]
    : mergeIndexes(loaded)
}

export type SimilarScope = 'collection' | 'favorites' | 'all'

/**
 * Resolve an icon's SVG definition (`body`, dimensions) from its Iconify collection JSON.
 */
export async function getIconSvgInput(iconId: string): Promise<IconSvgInput | null> {
  const sep = iconId.indexOf(':')
  if (sep <= 0)
    return null
  const prefix = iconId.slice(0, sep)
  const name = iconId.slice(sep + 1)
  if (!prefix || !name)
    return null

  const json = await fetchCollectionIconifyJSON(prefix) as IconifyJSONLike & {
    aliases?: Record<string, { parent: string }>
  }

  let resolvedName = name
  const seen = new Set<string>()
  while (!json.icons[resolvedName] && json.aliases?.[resolvedName] && !seen.has(resolvedName)) {
    seen.add(resolvedName)
    resolvedName = json.aliases[resolvedName].parent
  }

  const entry = json.icons[resolvedName]
  if (!entry)
    return null

  return {
    id: iconId,
    body: entry.body,
    width: entry.width ?? json.width ?? 24,
    height: entry.height ?? json.height ?? 24,
    left: entry.left ?? json.left ?? 0,
    top: entry.top ?? json.top ?? 0,
  }
}

/**
 * Load or progressively build a merged SketchIndex across the user's favorited collections.
 */
export async function loadFavoriteSketchIndex(
  favoriteIds: readonly string[],
  algorithm: SketchAlgorithm,
  options: {
    signal?: AbortSignal
    onUpdate: (index: SketchIndex, progress: SketchLoadProgress) => void
  },
): Promise<SketchIndex | null> {
  const availableIds = new Set(collections.map(c => c.id))
  const queue = Array.from(new Set(favoriteIds)).filter(id => availableIds.has(id))
  if (!queue.length)
    return null

  const loaded: SketchIndex[] = []
  let iconCount = 0

  for (let i = 0; i < queue.length; i++) {
    if (options.signal?.aborted)
      return null
    try {
      const idx = await getCollectionSketchIndex(queue[i], algorithm, true)
      if (options.signal?.aborted)
        return null
      loaded.push(idx)
      iconCount += idx.ids.length
      const merged = loaded.length === 1
        ? loaded[0]
        : mergeIndexes(loaded)
      options.onUpdate(merged, {
        doneSets: i + 1,
        totalSets: queue.length,
        iconCount,
        source: 'progressive',
      })
    }
    catch {
      // Skip any collection that fails to fetch
    }
  }

  if (!loaded.length)
    return null
  return loaded.length === 1
    ? loaded[0]
    : mergeIndexes(loaded)
}

/**
 * Find visually similar icons for a given `prefix:name` icon within one collection,
 * the user's favorited collections, or all popular collections.
 */
export async function findSimilarIcons(
  iconId: string,
  scope: SimilarScope,
  algorithm: SketchAlgorithm = 'hybrid',
  options: {
    limit?: number
    favoriteIds?: readonly string[]
    signal?: AbortSignal
    onUpdate?: (matches: SketchMatch[], progress: SketchLoadProgress) => void
  } = {},
): Promise<SketchMatch[]> {
  const limit = options.limit ?? 24
  const svgInput = await getIconSvgInput(iconId)
  if (!svgInput || options.signal?.aborted)
    return []

  const sep = iconId.indexOf(':')
  const prefix = iconId.slice(0, sep)
  const bareName = iconId.slice(sep + 1)

  const rank = (index: SketchIndex, prefixed: boolean): SketchMatch[] => {
    const raw = matchIcon(index, svgInput, { limit: limit + 1 })
    const out: SketchMatch[] = []
    for (const m of raw) {
      const isSelf = prefixed
        ? m.id === iconId
        : m.id === bareName
      if (isSelf)
        continue
      out.push({
        id: prefixed
          ? m.id
          : `${prefix}:${m.id}`,
        score: m.score,
      })
      if (out.length >= limit)
        break
    }
    return out
  }

  if (scope === 'collection') {
    const index = await getCollectionSketchIndex(prefix, algorithm, false)
    if (options.signal?.aborted)
      return []
    const matches = rank(index, false)
    options.onUpdate?.(matches, {
      doneSets: 1,
      totalSets: 1,
      iconCount: index.ids.length,
      source: 'collection',
    })
    return matches
  }

  if (scope === 'favorites') {
    const favs = options.favoriteIds ?? favoritedCollectionIds.value
    let latest: SketchMatch[] = []
    const merged = await loadFavoriteSketchIndex(favs, algorithm, {
      signal: options.signal,
      onUpdate: (idx, progress) => {
        if (options.signal?.aborted)
          return
        latest = rank(idx, true)
        options.onUpdate?.(latest, progress)
      },
    })
    if (!merged || options.signal?.aborted)
      return latest
    return rank(merged, true)
  }

  let latest: SketchMatch[] = []
  const merged = await loadAllSketchIndex(algorithm, {
    signal: options.signal,
    onUpdate: (idx, progress) => {
      if (options.signal?.aborted)
        return
      latest = rank(idx, true)
      options.onUpdate?.(latest, progress)
    },
  })
  if (!merged || options.signal?.aborted)
    return latest
  return rank(merged, true)
}
