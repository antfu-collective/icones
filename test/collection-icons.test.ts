import { describe, expect, it } from 'vitest'
import { buildUiIconSvg, resolveCollectionUiIcons } from '../src/utils/collection-icons'

describe('resolveCollectionUiIcons', () => {
  it('returns empty overrides for missing, empty, or special collections', () => {
    expect(resolveCollectionUiIcons(null)).toEqual({})
    expect(resolveCollectionUiIcons(undefined)).toEqual({})
    expect(resolveCollectionUiIcons({
      id: 'all',
      icons: ['search', 'star'],
    })).toEqual({})
    expect(resolveCollectionUiIcons({
      id: 'recent',
      icons: ['search', 'star'],
    })).toEqual({})
    expect(resolveCollectionUiIcons({ id: 'empty', icons: [] })).toEqual({})
  })

  it('matches standard collection icon names and omits missing icons for fallback', () => {
    const resolved = resolveCollectionUiIcons({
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
    })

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
    const mdi = resolveCollectionUiIcons({
      id: 'mdi',
      icons: ['star', 'star-outline'],
    })
    expect(mdi.star).toBe('mdi:star-outline')
    expect(mdi.starred).toBe('mdi:star')

    // Phosphor / Tabler style: bare `star` is outline and `star-fill` / `star-filled` is filled
    const ph = resolveCollectionUiIcons({
      id: 'ph',
      icons: ['star', 'star-fill'],
    })
    expect(ph.star).toBe('ph:star')
    expect(ph.starred).toBe('ph:star-fill')

    // Remix / Mingcute style: `-line` and `-fill`
    const ri = resolveCollectionUiIcons({
      id: 'ri',
      icons: ['star-line', 'star-fill'],
    })
    expect(ri.star).toBe('ri:star-line')
    expect(ri.starred).toBe('ri:star-fill')
  })

  it('matches prefixed and suffixed style conventions (ic, fluent, ant-design)', () => {
    const ic = resolveCollectionUiIcons({
      id: 'ic',
      icons: [
        'baseline-search',
        'outline-settings',
        'baseline-star',
        'outline-star-outline',
      ],
    })
    expect(ic.search).toBe('ic:baseline-search')
    expect(ic.settings).toBe('ic:outline-settings')
    expect(ic.star).toBe('ic:outline-star-outline')
    expect(ic.starred).toBe('ic:baseline-star')

    const fluent = resolveCollectionUiIcons({
      id: 'fluent',
      icons: [
        'search-24-regular',
        'settings-24-regular',
        'star-24-regular',
        'star-24-filled',
      ],
    })
    expect(fluent.search).toBe('fluent:search-24-regular')
    expect(fluent.settings).toBe('fluent:settings-24-regular')
    expect(fluent.star).toBe('fluent:star-24-regular')
    expect(fluent.starred).toBe('fluent:star-24-filled')
  })

  it('restricts logo-only collections to brand UI icons', () => {
    const logos = resolveCollectionUiIcons({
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
    })

    expect(logos).toEqual({
      'github': 'logos:github-icon',
      'npm': 'logos:npm-icon',
      'manager-pnpm': 'logos:pnpm',
      'manager-npm': 'logos:npm-icon',
      'manager-yarn': 'logos:yarn',
      'manager-bun': 'logos:bun',
    })
    expect(logos.clear).toBeUndefined()
    expect(logos.dark).toBeUndefined()
  })
})

describe('buildUiIconSvg', () => {
  it('builds a 1.2em inline svg with viewBox', () => {
    const svg = buildUiIconSvg({
      body: '<path fill="currentColor" d="M0 0h24v24H0z"/>',
      width: 24,
      height: 24,
    })

    expect(svg).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" width="1.2em" height="1.2em" viewBox="0 0 24 24"><path fill="currentColor" d="M0 0h24v24H0z"/></svg>',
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
