import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildIndexFromIcons } from '../src/sketch-match'

class MemoryStorage {
  private store: Map<string, string>

  constructor(initial: Record<string, string> = {}) {
    this.store = new Map(Object.entries(initial))
  }

  get length() {
    return this.store.size
  }

  clear() {
    this.store.clear()
  }

  getItem(key: string) {
    return this.store.get(key) ?? null
  }

  key(index: number) {
    return Array.from(this.store.keys())[index] ?? null
  }

  removeItem(key: string) {
    this.store.delete(key)
  }

  setItem(key: string, value: string) {
    this.store.set(key, String(value))
  }
}

function stubBrowser(initialStorage: Record<string, string> = {}) {
  const localStorage = new MemoryStorage(initialStorage)
  vi.stubGlobal('Storage', MemoryStorage)
  vi.stubGlobal('localStorage', localStorage)
  vi.stubGlobal('location', {
    protocol: 'https:',
    origin: 'https://icones.js.org',
    href: 'https://icones.js.org/',
  })
  vi.stubGlobal('window', {
    localStorage,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    matchMedia: vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  })
  vi.stubGlobal('document', {
    documentElement: {
      classList: {
        toggle: vi.fn(),
      },
      setAttribute: vi.fn(),
    },
  })
  return localStorage
}

describe('deprecated icon sets', () => {
  beforeEach(() => {
    vi.resetModules()
    stubBrowser()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('hides deprecated sets by default even with legacy localStorage excluded categories', async () => {
    stubBrowser({
      'icones-excluded-categories': JSON.stringify(['Archive / Unmaintained']),
    })

    const storage = await import('../src/store/localstorage')
    const data = await import('../src/data')

    const deprecated = data.collections.filter(c => c.hidden)
    expect(deprecated.length).toBeGreaterThan(0)

    expect(storage.showDeprecated.value).toBe(false)
    expect(storage.isExcludedCategory(storage.DEPRECATED_CATEGORY)).toBe(true)
    for (const c of deprecated) {
      expect(storage.isDeprecatedCollection(c)).toBe(true)
      expect(storage.isExcludedCollection(c)).toBe(true)
    }
    expect(data.enabledCollections.value.some(c => c.hidden)).toBe(false)

    // Toggling the deprecated category in settings enables them, and toggling again hides them
    storage.toggleExcludedCategory(storage.DEPRECATED_CATEGORY)
    expect(storage.showDeprecated.value).toBe(true)
    expect(storage.isExcludedCategory(storage.DEPRECATED_CATEGORY)).toBe(false)
    expect(data.enabledCollections.value.some(c => c.hidden)).toBe(true)

    storage.toggleExcludedCategory(storage.DEPRECATED_CATEGORY)
    expect(storage.showDeprecated.value).toBe(false)
    expect(data.enabledCollections.value.some(c => c.hidden)).toBe(false)
  })

  it('excludes deprecated sets from collection search by default', async () => {
    const storage = await import('../src/store/localstorage')
    const data = await import('../src/data')

    expect(data.collections.some(c => c.id === 'feather' && c.hidden)).toBe(true)

    data.categorySearch.value = 'feather'
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(data.filteredCollections.value.some(c => c.hidden)).toBe(false)
    expect(data.filteredCollections.value.some(c => c.id === 'feather')).toBe(false)

    // Once deprecated sets are explicitly enabled, collection search finds them
    storage.toggleExcludedCategory(storage.DEPRECATED_CATEGORY)
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(data.filteredCollections.value.some(c => c.id === 'feather')).toBe(true)

    // Hiding them again removes them from active search results
    storage.toggleExcludedCategory(storage.DEPRECATED_CATEGORY)
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(data.filteredCollections.value.some(c => c.id === 'feather')).toBe(false)
  })

  it('excludes deprecated sets from all-icons search and updates reactively', async () => {
    const mockFullMeta = [
      {
        id: 'lucide',
        name: 'Lucide',
        category: 'UI 24px',
        icons: ['home', 'search'],
      },
      {
        id: 'feather',
        name: 'Feather Icons',
        category: 'Deprecated / Unavailable',
        hidden: true,
        icons: ['home', 'award'],
      },
    ]
    vi.stubGlobal('fetch', vi.fn(async () => ({
      json: async () => mockFullMeta,
    })))

    const storage = await import('../src/store/localstorage')
    const collectionStore = await import('../src/store/collection')

    await collectionStore.setCurrentCollection('all')
    const current = collectionStore.useCurrentCollection()

    expect(current.value?.icons).toEqual(['lucide:home', 'lucide:search'])
    expect(current.value?.icons.some(id => id.startsWith('feather:'))).toBe(false)

    storage.toggleExcludedCategory(storage.DEPRECATED_CATEGORY)
    await nextTick()
    expect(current.value?.icons).toContain('feather:home')

    storage.toggleExcludedCategory(storage.DEPRECATED_CATEGORY)
    await nextTick()
    expect(current.value?.icons.some(id => id.startsWith('feather:'))).toBe(false)
  })

  it('excludes deprecated sets in WebMCP listCollections and searchIcons by default', async () => {
    const mockFullMeta = [
      {
        id: 'lucide',
        name: 'Lucide',
        category: 'UI 24px',
        icons: ['home', 'feather'],
      },
      {
        id: 'feather',
        name: 'Feather Icons',
        category: 'Deprecated / Unavailable',
        hidden: true,
        icons: ['home', 'award'],
      },
    ]
    vi.stubGlobal('fetch', vi.fn(async () => ({
      json: async () => mockFullMeta,
    })))

    const { listCollections, searchIcons } = await import('../src/utils/agent-tools')

    const listed = listCollections({ query: 'feather' })
    expect(listed.collections.some(c => c.id === 'feather')).toBe(false)
    expect(listed.categories).not.toContain('Deprecated / Unavailable')

    const listedWithDeprecated = listCollections({ query: 'feather', includeDeprecated: true })
    expect(listedWithDeprecated.collections.some(c => c.id === 'feather')).toBe(true)
    expect(listedWithDeprecated.categories).toContain('Deprecated / Unavailable')

    const searched = await searchIcons({ query: 'home' })
    expect(searched.icons).toContain('lucide:home')
    expect(searched.icons).not.toContain('feather:home')

    const searchedWithDeprecated = await searchIcons({ query: 'home', includeDeprecated: true })
    expect(searchedWithDeprecated.icons).toContain('feather:home')
  })

  it('excludes deprecated and archived sets from sketch search lists and filtered indexes', async () => {
    const data = await import('../src/data')
    const storage = await import('../src/store/localstorage')
    const { filterSketchIndexByCollections, POPULAR_SKETCH_COLLECTIONS } = await import('../src/utils/sketch-search')
    const byId = new Map(data.collections.map(c => [c.id, c]))
    for (const id of POPULAR_SKETCH_COLLECTIONS) {
      const info = byId.get(id)
      expect(info, `unknown sketch collection ${id}`).toBeDefined()
      expect(info?.hidden, `deprecated sketch collection ${id}`).not.toBe(true)
      expect(storage.isExcludedCollection(info!), `excluded sketch collection ${id}`).toBe(false)
    }

    const index = buildIndexFromIcons([
      {
        id: 'lucide:plus',
        body: '<path fill="none" stroke="currentColor" stroke-width="2" d="M12 5v14M5 12h14"/>',
        width: 24,
        height: 24,
      },
      {
        id: 'feather:plus',
        body: '<path fill="none" stroke="currentColor" stroke-width="2" d="M12 5v14M5 12h14"/>',
        width: 24,
        height: 24,
      },
    ], { algorithm: 'hybrid' })

    const filtered = filterSketchIndexByCollections(index, new Set(['lucide']))
    expect(filtered.ids).toEqual(['lucide:plus'])
    expect(filtered.vectors.length).toBe(index.dims)
    expect(filtered.norms?.length).toBe(1)
  })
})
