import type { IconifyJSON } from 'iconify-icon'
import { notNullish } from '@antfu/utils'
import { AsyncFzf } from 'fzf'
import { addCollection } from 'iconify-icon'
import { isLocalMode, staticPath } from '../env'
import { loadCollection, saveCollection } from '../store/indexedDB'
import {
  favoritedCollectionIds,
  isExcludedCollection,
  recentCollectionIds,
} from '../store/localstorage'
import { inProgress, progressMessage } from '../store/progress'
import { flushLoadedSubscribers, setPrepackedResolver } from '../utils/icon-render'
import infoJSON from './collections-info.json'
import { getVariantCategories } from './variant-category'

export const specialTabs = ['all', 'favorited', 'recent']

export type PresentType = 'favorite' | 'recent' | 'normal'

export interface CollectionInfo {
  id: string
  name: string
  author?: { name: string, url: string }
  license?: { title: string, url: string }
  url?: string
  samples?: string[]
  sampleIcons?: string[]
  category?: string
  tags?: string[]
  palette?: boolean | string
  total?: number
  prepacked?: IconifyJSON
  /**
   * The icon set was deprecated and is no longer available
   */
  hidden?: boolean
}

export interface CollectionMeta extends CollectionInfo {
  icons: string[]
  categories?: Record<string, string[]>
  variants?: Record<string, string[]>
}

const loadedMeta = shallowRef<CollectionMeta[]>([])
const loadedMetaMap = new Map<string, CollectionMeta>()
const installed = shallowRef<string[]>([])
const installedSet = new Set<string>()

export const collections = infoJSON.map(c => markRaw(Object.freeze(c as any as CollectionInfo)))
const prepackedMap = new Map<string, IconifyJSON>()
for (const collection of collections) {
  if (collection.prepacked)
    prepackedMap.set(collection.id, collection.prepacked)
}

/**
 * Lazily installs the prepacked preview icons of a single collection on first demand.
 */
export function ensurePrepacked(prefix: string) {
  const prepacked = prepackedMap.get(prefix)
  if (!prepacked)
    return
  prepackedMap.delete(prefix)
  addCollection(prepacked as any)
}

setPrepackedResolver(ensurePrepacked)
export const enabledCollections = computed(() => collections.filter(c => !isExcludedCollection(c)))

export const categories = Array.from(new Set(collections.map(i => i.category).filter(notNullish)))

export const categorySearch = ref('')

const fzf = computed(() => markRaw(new AsyncFzf(enabledCollections.value, {
  casing: 'case-insensitive',
  fuzzy: 'v1',
  selector: v => `${v.name} ${v.id} ${v.category ?? ''} ${v.author?.name ?? ''}`,
})))

export const filteredCollections = shallowRef<CollectionInfo[]>(enabledCollections.value)

let searchId = 0
watch([categorySearch, enabledCollections], ([q]) => {
  const id = ++searchId
  const query = q.trim()
  if (!query) {
    filteredCollections.value = enabledCollections.value
  }
  else {
    fzf.value.find(query).then((result) => {
      if (id === searchId)
        filteredCollections.value = result.map(i => i.item)
    }).catch(() => {
      // The search is canceled
    })
  }
})

function indexMap(ids: string[]) {
  return new Map(ids.map((id, index) => [id, index]))
}

const favoritedIndex = computed(() => indexMap(favoritedCollectionIds.value))
const recentIndex = computed(() => indexMap(recentCollectionIds.value))

export const sortedCollectionsInfo = computed(() => {
  const index = favoritedIndex.value
  // Copy before sorting, to keep `filteredCollections` in the fzf order
  return [...filteredCollections.value]
    .sort((a, b) => (index.get(b.id) ?? -1) - (index.get(a.id) ?? -1))
})

export const favoritedCollections = computed(() => {
  const index = favoritedIndex.value
  return filteredCollections.value.filter(i => index.has(i.id))
    .sort((a, b) => index.get(b.id)! - index.get(a.id)!)
})

export const recentCollections = computed(() => {
  const index = recentIndex.value
  return filteredCollections.value.filter(i => index.has(i.id))
    .sort((a, b) => index.get(b.id)! - index.get(a.id)!)
})

export function isInstalled(id: string) {
  // Touch reactive ref so computeds re-run when a collection gets installed
  void installed.value
  return installedSet.has(id)
}
export function isMetaLoaded(id: string) {
  void loadedMeta.value
  return loadedMetaMap.has(id)
}

function markInstalled(id: string) {
  if (!installedSet.has(id)) {
    installedSet.add(id)
    installed.value = [...installed.value, id]
  }
}

// install any remaining preview icons (used only when eager preload is requested)
export function preInstall() {
  for (const [id, prepacked] of prepackedMap) {
    addCollection(prepacked as any)
    prepackedMap.delete(id)
  }
}

export async function tryInstallFromLocal(id: string) {
  if (specialTabs.includes(id))
    return false

  if (isLocalMode)
    return true

  if (installedSet.has(id))
    return true

  const result = await loadCollection(id)
  if (!result || !result.data)
    return false

  const data = result.data
  addCollection(data)
  markInstalled(id)
  flushLoadedSubscribers()

  return true
}

// load full iconset
export async function downloadAndInstall(id: string) {
  if (specialTabs.includes(id))
    return false

  if (installedSet.has(id))
    return true

  const data = Object.freeze(await fetch(`${staticPath}/collections/${id}.json`).then(r => r.json()))

  addCollection(data)
  markInstalled(id)
  flushLoadedSubscribers()

  if (!isLocalMode)
    saveCollection(id, data) // async

  return true
}

export async function cacheCollection(id: string) {
  progressMessage.value = 'Downloading...'
  inProgress.value = true
  await nextTick()
  await downloadAndInstall(id)
  inProgress.value = false
}

export async function getCollectionMeta(id: string): Promise<CollectionMeta | null> {
  let meta: CollectionMeta | undefined | null = loadedMetaMap.get(id)
  if (meta)
    return meta

  meta = await fetch(`${staticPath}/collections/${id}-meta.json`).then(r => r.json())

  if (!meta)
    return null

  meta.variants ||= getVariantCategories(meta)

  meta = markRaw(Object.freeze(meta))

  loadedMetaMap.set(id, meta)
  loadedMeta.value = [...loadedMeta.value, meta]

  return meta
}

/**
 * Names of the categories that contain an icon, for example `['Home Automation', 'Places']` for `mdi:home`.
 */
export async function getIconCategories(icon: string): Promise<string[]> {
  const [prefix, name] = icon.split(':')
  const meta = await getCollectionMeta(prefix).catch(() => null)
  return Object.entries(meta?.categories || {})
    .filter(([, icons]) => icons.includes(name))
    .map(([category]) => category)
}

export async function getFullMeta() {
  if (loadedMeta.value.length === collections.length)
    return loadedMeta.value

  const full: CollectionMeta[] = await fetch(`${staticPath}/collections-meta.json`).then(r => r.json())
  for (const meta of full) {
    const frozen = markRaw(Object.freeze(meta))
    loadedMetaMap.set(frozen.id, frozen)
  }
  loadedMeta.value = markRaw(Object.freeze(full)) as CollectionMeta[]

  return loadedMeta.value
}
