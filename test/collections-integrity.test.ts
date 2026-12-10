import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ALL_CATEGORY_PREVIEW_ICONS,
  ALL_VARIANT_PREVIEW_ICONS,
} from '../src/data/all-filters'
import collectionsInfo from '../src/data/collections-info.json'

function stubBrowserGlobals() {
  const storage = new Map<string, string>()
  const localStorage = {
    get length() { return storage.size },
    clear: () => storage.clear(),
    getItem: (key: string) => storage.get(key) ?? null,
    key: (index: number) => Array.from(storage.keys())[index] ?? null,
    removeItem: (key: string) => storage.delete(key),
    setItem: (key: string, value: string) => storage.set(key, String(value)),
  }
  vi.stubGlobal('Storage', class {})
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
    createElement: vi.fn(() => ({})),
    documentElement: {
      classList: {
        toggle: vi.fn(),
      },
      setAttribute: vi.fn(),
    },
  })
}

describe('collections integrity', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('prepacks valid, non-hidden sample icons for every collection', () => {
    for (const info of collectionsInfo as any[]) {
      expect(info.sampleIcons?.length, `${info.id} should have sampleIcons`).toBeGreaterThan(0)
      for (const sample of info.sampleIcons) {
        const prepackedIcon = info.prepacked?.icons?.[sample]
        expect(prepackedIcon, `${info.id}:${sample} missing from prepacked`).toBeDefined()
        expect(prepackedIcon.hidden, `${info.id}:${sample} should not be hidden`).not.toBe(true)
      }
    }
  })

  it('has valid, visible preview icons for every active category and universal variant', async () => {
    const active = (collectionsInfo as any[]).filter(c => !c.hidden)
    const activeCategories = Array.from(new Set(active.map(c => c.category).filter(Boolean)))
    const activeById = new Map(active.map(c => [c.id, c]))

    for (const category of activeCategories) {
      const preview = ALL_CATEGORY_PREVIEW_ICONS[category]
      expect(preview, `missing ALL_CATEGORY_PREVIEW_ICONS entry for "${category}"`).toBeDefined()
      const [prefix, name] = preview.split(':')
      const info = activeById.get(prefix)
      expect(info, `unknown or hidden collection "${prefix}" for "${category}"`).toBeDefined()
      expect(info.category, `mismatched category for "${preview}"`).toBe(category)
      const { default: meta } = await import(`../public/collections/${prefix}-meta.json`)
      expect(meta.icons.includes(name), `preview icon "${preview}" missing or hidden`).toBe(true)
    }

    for (const [variant, preview] of Object.entries(ALL_VARIANT_PREVIEW_ICONS)) {
      const [prefix, name] = preview.split(':')
      expect(activeById.has(prefix), `unknown or hidden collection "${prefix}" for "${variant}"`).toBe(true)
      const { default: meta } = await import(`../public/collections/${prefix}-meta.json`)
      expect(meta.icons.includes(name), `variant preview icon "${preview}" missing or hidden`).toBe(true)
    }
  })

  it('computes collection variants lazily in getCollectionMeta even after getFullMeta', async () => {
    vi.resetModules()
    stubBrowserGlobals()
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => [
        {
          id: 'coolicons',
          name: 'coolicons',
          category: 'UI 24px',
          suffixes: { '': 'Line Regular', 'fill': 'Fill Regular' },
          icons: ['home', 'home-fill'],
        },
      ],
    })))

    const { getFullMeta, getCollectionMeta } = await import('../src/data')
    await getFullMeta()
    const meta = await getCollectionMeta('coolicons')
    expect(meta?.variants).toEqual({
      'Line Regular': ['home'],
      'Fill Regular': ['home-fill'],
    })
  })

  it('keeps collection variants available when getFullMeta runs after getCollectionMeta', async () => {
    vi.resetModules()
    stubBrowserGlobals()

    const cooliconsMeta = {
      id: 'coolicons',
      name: 'coolicons',
      category: 'UI 24px',
      suffixes: { '': 'Line Regular', 'fill': 'Fill Regular' },
      icons: ['home', 'home-fill'],
    }
    const lucideMeta = {
      id: 'lucide',
      name: 'Lucide',
      category: 'UI 24px',
      icons: ['home', 'star'],
    }

    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/collections/coolicons-meta.json')) {
        return {
          ok: true,
          json: async () => ({
            ...cooliconsMeta,
            icons: [...cooliconsMeta.icons],
          }),
        }
      }
      if (url.endsWith('/collections/lucide-meta.json')) {
        return {
          ok: true,
          json: async () => ({
            ...lucideMeta,
            icons: [...lucideMeta.icons],
          }),
        }
      }
      return {
        ok: true,
        json: async () => [
          {
            ...cooliconsMeta,
            icons: [...cooliconsMeta.icons],
          },
          {
            ...lucideMeta,
            icons: [...lucideMeta.icons],
          },
        ],
      }
    }))

    const { getFullMeta, getCollectionMeta } = await import('../src/data')

    const before = await getCollectionMeta('coolicons')
    expect(before?.variants).toEqual({
      'Line Regular': ['home'],
      'Fill Regular': ['home-fill'],
    })
    const lucideBefore = await getCollectionMeta('lucide')
    expect(lucideBefore?.variants).toBeUndefined()

    await getFullMeta()

    const after = await getCollectionMeta('coolicons')
    expect(after?.variants).toEqual({
      'Line Regular': ['home'],
      'Fill Regular': ['home-fill'],
    })
    // Subsequent lookups reuse the cached meta object with variants intact
    expect(await getCollectionMeta('coolicons')).toBe(after)

    const lucideAfter = await getCollectionMeta('lucide')
    expect(lucideAfter?.variants).toBeUndefined()
    expect(await getCollectionMeta('lucide')).toBe(lucideAfter)
  })
})
