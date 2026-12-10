import { describe, expect, it } from 'vitest'
import { COLLECTION_ICON_OVERRIDES } from '../src/utils/collection-icon-overrides'
import {
  buildUiIconSvg,
  MIN_COLLECTION_ICON_COVERAGE,
  OVERRIDABLE_UI_ICON_COUNT,
  resolveCollectionUiIcons,
} from '../src/utils/collection-icons'

const FULL_UI_ICON_SET = [
  'arrow-left',
  'github',
  'settings',
  'sun',
  'moon',
  'search',
  'x',
  'help-circle',
  'corner-down-right',
  'layers',
  'clock',
  'star',
  'star-filled',
  'trash',
  'eye-off',
  'eye',
  'cloud-check',
  'ban',
  'search-x',
  'chevron-left',
  'external-link',
  'package',
  'zoom-in',
  'menu',
  'shopping-bag',
  'check',
  'palette',
  'copy',
  'chevron-up',
  'plus',
  'list-checks',
  'square-check',
  'square',
  'link',
  'download',
  'type',
  'layout-grid',
  'loader',
]

describe('resolveCollectionUiIcons', () => {
  it('returns empty overrides for missing, empty, or special collections', () => {
    expect(resolveCollectionUiIcons(null)).toEqual({})
    expect(resolveCollectionUiIcons(undefined)).toEqual({})
    expect(resolveCollectionUiIcons({ id: 'all', icons: FULL_UI_ICON_SET })).toEqual({})
    expect(resolveCollectionUiIcons({ id: 'favorited', icons: FULL_UI_ICON_SET })).toEqual({})
    expect(resolveCollectionUiIcons({ id: 'recent', icons: FULL_UI_ICON_SET })).toEqual({})
    expect(resolveCollectionUiIcons({ id: 'empty', icons: [] })).toEqual({})
  })

  it('falls back to default icons when matched coverage is below 80%', () => {
    const requiredCount = Math.ceil(OVERRIDABLE_UI_ICON_COUNT * MIN_COLLECTION_ICON_COVERAGE)
    const belowThreshold = FULL_UI_ICON_SET.slice(0, requiredCount - 1)
    expect(resolveCollectionUiIcons({ id: 'partial', icons: belowThreshold })).toEqual({})

    const atThreshold = FULL_UI_ICON_SET.slice(0, requiredCount)
    const resolved = resolveCollectionUiIcons({ id: 'enough', icons: atThreshold })
    expect(Object.keys(resolved).length).toBeGreaterThanOrEqual(requiredCount)
    expect(resolved.search).toBe('enough:search')
  })

  it('matches standard collection icon names and omits missing icons for fallback', () => {
    const resolved = resolveCollectionUiIcons(
      {
        id: 'lucide',
        icons: [
          'arrow-left',
          'search',
          'settings',
          'sun',
          'moon',
          'x',
          'star',
          'trash-2',
          'square-check',
          'square',
        ],
      },
      { minCoverage: 0 },
    )

    expect(resolved).toEqual({
      back: 'lucide:arrow-left',
      drawer: 'lucide:arrow-left',
      search: 'lucide:search',
      settings: 'lucide:settings',
      light: 'lucide:sun',
      dark: 'lucide:moon',
      clear: 'lucide:x',
      star: 'lucide:star',
      remove: 'lucide:trash-2',
      checked: 'lucide:square-check',
      unchecked: 'lucide:square',
    })
    // Icons not present in the collection are omitted so the theme's default icon is used
    expect(resolved.starred).toBeUndefined()
    expect(resolved.github).toBeUndefined()
    expect(resolved.download).toBeUndefined()
  })

  it('resolves outline vs filled star pairs across collection conventions', () => {
    // Material style: bare `star` is filled and `star-outline` is outline
    const mdi = resolveCollectionUiIcons(
      {
        id: 'mdi',
        icons: ['star', 'star-outline'],
      },
      { minCoverage: 0 },
    )
    expect(mdi.star).toBe('mdi:star-outline')
    expect(mdi.starred).toBe('mdi:star')

    // Phosphor / Tabler style: bare `star` is outline and `star-fill` / `star-filled` is filled
    const ph = resolveCollectionUiIcons(
      {
        id: 'ph',
        icons: ['star', 'star-fill'],
      },
      { minCoverage: 0 },
    )
    expect(ph.star).toBe('ph:star')
    expect(ph.starred).toBe('ph:star-fill')

    // Remix / Mingcute style: `-line` and `-fill`
    const ri = resolveCollectionUiIcons(
      {
        id: 'ri',
        icons: ['star-line', 'star-fill'],
      },
      { minCoverage: 0 },
    )
    expect(ri.star).toBe('ri:star-line')
    expect(ri.starred).toBe('ri:star-fill')
  })

  it('matches prefixed and suffixed style conventions (ic, fluent, ant-design)', () => {
    const ic = resolveCollectionUiIcons(
      {
        id: 'ic',
        icons: [
          'baseline-search',
          'outline-settings',
          'baseline-star',
          'outline-star-outline',
        ],
      },
      { minCoverage: 0 },
    )
    expect(ic.search).toBe('ic:baseline-search')
    expect(ic.settings).toBe('ic:outline-settings')
    expect(ic.star).toBe('ic:outline-star-outline')
    expect(ic.starred).toBe('ic:baseline-star')

    const fluent = resolveCollectionUiIcons(
      {
        id: 'fluent',
        icons: [
          'search-24-regular',
          'settings-24-regular',
          'star-24-regular',
          'star-24-filled',
        ],
      },
      { minCoverage: 0 },
    )
    expect(fluent.search).toBe('fluent:search-24-regular')
    expect(fluent.settings).toBe('fluent:settings-24-regular')
    expect(fluent.star).toBe('fluent:star-24-regular')
    expect(fluent.starred).toBe('fluent:star-24-filled')
  })

  it('restricts logo-only collections to brand UI icons and keeps package manager logos consistent', () => {
    const logos = resolveCollectionUiIcons(
      {
        id: 'logos',
        category: 'Logos',
        icons: [
          'close',
          'moon',
          'github-icon',
          'npm-icon',
          'pnpm',
          'yarn',
          'bun',
        ],
      },
      { minCoverage: 0 },
    )

    expect(logos).toEqual({
      github: 'logos:github-icon',
      npm: 'logos:npm-icon',
    })
    expect(logos.clear).toBeUndefined()
    expect(logos.dark).toBeUndefined()
    expect(logos['manager-pnpm']).toBeUndefined()

    // With the default 80% threshold, logo-only collections fall back to default icons
    expect(resolveCollectionUiIcons({
      id: 'logos',
      category: 'Logos',
      icons: FULL_UI_ICON_SET,
    })).toEqual({})
  })

  it('matches compound style/size variants via normalized-stem matching without false positives', () => {
    const resolved = resolveCollectionUiIcons(
      {
        id: 'custom',
        icons: [
          'settings-01-stroke-rounded',
          'search-02-stroke-rounded',
          'account-search-01-stroke-rounded',
          'star-outline-rounded',
          'star-bold-duotone',
        ],
      },
      { minCoverage: 0 },
    )

    expect(resolved.settings).toBe('custom:settings-01-stroke-rounded')
    expect(resolved.search).toBe('custom:search-02-stroke-rounded')
    expect(resolved.star).toBe('custom:star-outline-rounded')
    expect(resolved.starred).toBe('custom:star-bold-duotone')
  })

  it('validates every manual override exists as a visible icon in collection metadata and major sets meet coverage', async () => {
    for (const [collectionId, overrides] of Object.entries(COLLECTION_ICON_OVERRIDES)) {
      const { default: meta } = await import(`../public/collections/${collectionId}-meta.json`)
      const icons: string[] = meta.icons
      const iconSet = new Set(icons)

      for (const [uiIcon, name] of Object.entries(overrides))
        expect(iconSet.has(name!), `missing or hidden override ${collectionId}.${uiIcon} -> ${name}`).toBe(true)

      const resolved = resolveCollectionUiIcons({ id: collectionId, icons })
      expect(Object.keys(resolved).length, `${collectionId} should meet 80% coverage`).toBeGreaterThanOrEqual(
        Math.ceil(OVERRIDABLE_UI_ICON_COUNT * MIN_COLLECTION_ICON_COVERAGE),
      )
      for (const key of Object.keys(resolved)) {
        expect(key.startsWith('manager-')).toBe(false)
        expect(key.startsWith('format-')).toBe(false)
      }
    }
  })
})

describe('buildUiIconSvg', () => {
  it('builds a 1em inline svg with viewBox', () => {
    const svg = buildUiIconSvg({
      body: '<path fill="currentColor" d="M0 0h24v24H0z"/>',
      width: 24,
      height: 24,
    })

    expect(svg).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24"><path fill="currentColor" d="M0 0h24v24H0z"/></svg>',
    )
  })

  it('adds xmlns:xlink when the body uses xlink attributes', () => {
    const svg = buildUiIconSvg({
      body: '<use xlink:href="#a"/>',
      width: 16,
      height: 16,
    })

    expect(svg).toContain('xmlns:xlink="http://www.w3.org/1999/xlink"')
    expect(svg).toContain('viewBox="0 0 16 16"')
  })
})
