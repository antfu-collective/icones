import { describe, expect, it } from 'vitest'
import { APP_TITLE, formatPageTitle, resolveCollectionTitle } from '../src/utils/title'

describe('page title helpers', () => {
  it('returns the app name when no section or collection is provided', () => {
    expect(formatPageTitle({})).toBe(APP_TITLE)
    expect(formatPageTitle({
      categories: ['Arrows'],
      variants: ['Outline'],
    })).toBe(APP_TITLE)
  })

  it('formats collection, category, and variant combinations', () => {
    expect(formatPageTitle({ collection: 'Carbon' })).toBe('Carbon - Icônes')
    expect(formatPageTitle({
      collection: 'Material Design Icons',
      categories: ['Account / User'],
    })).toBe('Material Design Icons · Account / User - Icônes')
    expect(formatPageTitle({
      collection: 'Material Design Icons',
      variants: ['Outline'],
    })).toBe('Material Design Icons · Outline - Icônes')
    expect(formatPageTitle({
      collection: 'Material Design Icons',
      categories: ['Navigation'],
      variants: ['Outline'],
    })).toBe('Material Design Icons · Navigation · Outline - Icônes')
    expect(formatPageTitle({
      collection: 'All',
      categories: ['Arrows', 'Media'],
      variants: ['Line', 'Filled'],
    })).toBe('All · Arrows, Media · Line, Filled - Icônes')
  })

  it('formats top-level sections', () => {
    expect(formatPageTitle({ section: 'Settings' })).toBe('Settings - Icônes')
    expect(formatPageTitle({ section: 'Shared bag' })).toBe('Shared bag - Icônes')
  })

  it('resolves collection titles from loaded meta, special ids, or lookup fallback', () => {
    const lookup = (id: string) => id === 'carbon'
      ? { name: 'Carbon' }
      : undefined

    expect(resolveCollectionTitle('', null, lookup)).toBe('')
    expect(resolveCollectionTitle('carbon', { id: 'carbon', name: 'Carbon Loaded' }, lookup)).toBe('Carbon Loaded')
    expect(resolveCollectionTitle('carbon', { id: 'mdi', name: 'Material Design Icons' }, lookup)).toBe('Carbon')
    expect(resolveCollectionTitle('all', null, lookup)).toBe('All')
    expect(resolveCollectionTitle('favorited', null, lookup)).toBe('Favorited')
    expect(resolveCollectionTitle('recent', null, lookup)).toBe('Recent')
    expect(resolveCollectionTitle('custom-set', null, lookup)).toBe('custom-set')
  })
})
