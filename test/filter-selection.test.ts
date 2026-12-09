import { describe, expect, it } from 'vitest'
import { toggleFilterSelection } from '../src/sekiso/behavior/collection'
import { arrayUnion, filterCollectionIcons } from '../src/utils/filters'
import { cleanupQuery, parseQueryList, serializeQueryList } from '../src/utils/query'

describe('query list helpers', () => {
  it('parses single, comma-separated, and array query values', () => {
    expect(parseQueryList(undefined)).toEqual([])
    expect(parseQueryList('')).toEqual([])
    expect(parseQueryList('Arrows')).toEqual(['Arrows'])
    expect(parseQueryList('Arrows,Media')).toEqual(['Arrows', 'Media'])
    expect(parseQueryList(' Arrows , Media , Arrows , ')).toEqual(['Arrows', 'Media'])
    expect(parseQueryList([
      'Arrows',
      'Media,Shapes',
      null,
      'Media',
    ])).toEqual(['Arrows', 'Media', 'Shapes'])
  })

  it('serializes unique non-empty values with commas', () => {
    expect(serializeQueryList([])).toBe('')
    expect(serializeQueryList(['Arrows'])).toBe('Arrows')
    expect(serializeQueryList(['Arrows', 'Media', 'Arrows', ''])).toBe('Arrows,Media')
  })

  it('removes empty string and empty array params in cleanupQuery', () => {
    expect(cleanupQuery({
      s: 'home',
      category: '',
      variant: [],
      draw: '0',
    })).toEqual({
      s: 'home',
      draw: '0',
    })
  })
})

describe('toggleFilterSelection', () => {
  it('replaces or clears selection on normal click', () => {
    expect(toggleFilterSelection([], 'Arrows', false)).toEqual(['Arrows'])
    expect(toggleFilterSelection(['Arrows'], 'Arrows', false)).toEqual([])
    expect(toggleFilterSelection(['Arrows'], 'Media', false)).toEqual(['Media'])
    expect(toggleFilterSelection(['Arrows', 'Media'], 'Arrows', false)).toEqual(['Arrows'])
  })

  it('adds or removes items on shift-click', () => {
    expect(toggleFilterSelection([], 'Arrows', true)).toEqual(['Arrows'])
    expect(toggleFilterSelection(['Arrows'], 'Media', true)).toEqual(['Arrows', 'Media'])
    expect(toggleFilterSelection(['Arrows', 'Media'], 'Arrows', true)).toEqual(['Media'])
    expect(toggleFilterSelection(['Arrows'], 'Arrows', true)).toEqual([])
  })
})

describe('filterCollectionIcons', () => {
  const collection = {
    icons: [
      'arrow-left',
      'arrow-left-outline',
      'play',
      'play-outline',
      'play-duotone',
      'star',
      'star-outline',
    ],
    categories: {
      Arrows: ['arrow-left', 'arrow-left-outline'],
      Media: [
        'play',
        'play-outline',
        'play-duotone',
        'star',
      ],
      Shapes: ['star', 'star-outline'],
    },
    variants: {
      Regular: ['arrow-left', 'play', 'star'],
      Outline: ['arrow-left-outline', 'play-outline', 'star-outline'],
      Duotone: ['play-duotone'],
    },
  }

  it('returns all icons when no filters are active', () => {
    expect(filterCollectionIcons(collection, [], [])).toEqual(collection.icons)
  })

  it('unions and deduplicates icons across multiple categories', () => {
    expect(filterCollectionIcons(collection, ['Arrows', 'Media'], [])).toEqual([
      'arrow-left',
      'arrow-left-outline',
      'play',
      'play-outline',
      'play-duotone',
      'star',
    ])
    expect(filterCollectionIcons(collection, ['Media', 'Shapes'], [])).toEqual([
      'play',
      'play-outline',
      'play-duotone',
      'star',
      'star-outline',
    ])
  })

  it('unions icons across multiple variants', () => {
    expect(filterCollectionIcons(collection, [], ['Outline', 'Duotone'])).toEqual([
      'arrow-left-outline',
      'play-outline',
      'star-outline',
      'play-duotone',
    ])
  })

  it('intersects category union with variant union', () => {
    expect(filterCollectionIcons(collection, ['Arrows', 'Media'], ['Outline', 'Duotone'])).toEqual([
      'arrow-left-outline',
      'play-outline',
      'play-duotone',
    ])
  })

  it('handles arrayUnion edge cases', () => {
    expect(arrayUnion([])).toEqual([])
    expect(arrayUnion([
      ['a', 'b'],
    ])).toEqual(['a', 'b'])
    expect(arrayUnion([
      ['a', 'b'],
      ['b', 'c'],
    ])).toEqual(['a', 'b', 'c'])
  })
})
