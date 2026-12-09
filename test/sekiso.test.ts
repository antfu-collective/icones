import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bag } from '../src/sekiso/behavior/bag'
import { collection, DRAWER_WIDTH } from '../src/sekiso/behavior/collection'
import { detail } from '../src/sekiso/behavior/detail'
import { drawer, drawerHref } from '../src/sekiso/behavior/drawer'
import { home, searchAllHref } from '../src/sekiso/behavior/home'
import { settings } from '../src/sekiso/behavior/settings'

describe('home behavior (headless)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('sends the search once the typing stops', () => {
    const setSearch = vi.fn()
    const instance = home({ id: 'home', setSearch })
    instance.api.type('ho')
    instance.api.type('home')
    expect(instance.get().draft).toBe('home')
    expect(setSearch).not.toHaveBeenCalled()
    vi.advanceTimersByTime(250)
    expect(setSearch).toHaveBeenCalledTimes(1)
    expect(setSearch).toHaveBeenCalledWith('home')
  })

  it('searches all icons for what is typed, and clears it', () => {
    const navigate = vi.fn()
    const setSearch = vi.fn()
    const instance = home({ id: 'home', navigate, setSearch })
    instance.api.type('arrow up')
    instance.api.searchAll()
    expect(navigate).toHaveBeenCalledWith('/collection/all?s=arrow%20up')
    expect(setSearch).toHaveBeenCalledWith('')
    expect(instance.get().draft).toBe('')
  })

  it('encodes the search in the link', () => {
    expect(searchAllHref('home !outline')).toBe('/collection/all?s=home%20!outline')
  })
})

describe('collection behavior (headless)', () => {
  it('routes a menu choice to a way to show, a mode, or a task', () => {
    const setList = vi.fn()
    const setMode = vi.fn()
    const run = vi.fn()
    const instance = collection({
      id: 'collection',
      setList,
      setMode,
      run,
    })
    instance.api.choose('list')
    instance.api.choose('copy')
    instance.api.choose('download_svgs')
    instance.api.choose('cache')
    expect(setList).toHaveBeenCalledWith('list')
    expect(setMode).toHaveBeenCalledWith('copy')
    expect(run.mock.calls).toEqual([
      ['svgs'],
      ['cache'],
    ])
  })

  it('turns a category off when it is picked again', () => {
    const setCategory = vi.fn()
    collection({ id: 'a', category: 'Arrows', setCategory }).api.toggleCategory('Arrows')
    collection({ id: 'b', category: 'Arrows', setCategory }).api.toggleCategory('Media')
    expect(setCategory.mock.calls).toEqual([
      [''],
      ['Media'],
    ])
  })

  it('toggles draw-to-search mode through its port', () => {
    const toggleDraw = vi.fn()
    collection({ id: 'draw', drawOpen: false, toggleDraw }).api.toggleDraw()
    expect(toggleDraw).toHaveBeenCalledTimes(1)
  })

  it('shows the GitHub link only on the home page', () => {
    const onHome = collection({ id: 'home', isHome: true })
    expect(collection.slots.github.present?.(onHome.get(), onHome.part('github', { label: 'GitHub' }))).toBe(true)

    const onCollection = collection({ id: 'col', isHome: false })
    expect(collection.slots.github.present?.(onCollection.get(), onCollection.part('github', { label: 'GitHub' }))).toBe(false)
  })
})

describe('drawer behavior (headless)', () => {
  it('preserves search and closed draw mode in collection links', () => {
    expect(drawerHref('lucide', '', true)).toBe('/collection/lucide')
    expect(drawerHref('lucide', 'arrow', true)).toBe('/collection/lucide?s=arrow')
    expect(drawerHref('lucide', '', false)).toBe('/collection/lucide?draw=0')
    expect(drawerHref('lucide', 'arrow', false)).toBe('/collection/lucide?s=arrow&draw=0')
  })

  it('hides the back button on the home page', () => {
    const onHome = drawer({ id: 'drawer-home', isHome: true })
    expect(drawer.slots.back.present?.(onHome.get(), onHome.part('back', { label: 'Back' }))).toBe(false)

    const onCollection = drawer({ id: 'drawer-collection', isHome: false })
    expect(drawer.slots.back.present?.(onCollection.get(), onCollection.part('back', { label: 'Back' }))).toBe(true)
  })
})

describe('sidebar width (headless)', () => {
  it('keeps the width between its bounds', () => {
    const setDrawerWidth = vi.fn()
    const instance = collection({ id: 'collection', setDrawerWidth })
    instance.api.setDrawerWidth(1000)
    instance.api.setDrawerWidth(10)
    instance.api.setDrawerWidth(321.6)
    expect(setDrawerWidth.mock.calls).toEqual([
      [DRAWER_WIDTH.max],
      [DRAWER_WIDTH.min],
      [322],
    ])
  })
})

describe('detail behavior (headless)', () => {
  it('shows the code of a format, then hides it', () => {
    const instance = detail({ id: 'detail', icon: 'mdi:home' })
    instance.api.preview('svg')
    expect(instance.get().previewing).toBe('svg')
    instance.api.preview('')
    expect(instance.get().previewing).toBe('')
  })

  it('keeps the preview open while the pointer moves onto it', () => {
    vi.useFakeTimers()
    const instance = detail({ id: 'detail', icon: 'mdi:home' })
    instance.api.preview('vue')
    instance.api.releasePreview()
    vi.advanceTimersByTime(299)
    expect(instance.get().previewing).toBe('vue')
    instance.api.holdPreview()
    vi.advanceTimersByTime(1000)
    expect(instance.get().previewing).toBe('vue')
    instance.api.releasePreview()
    vi.advanceTimersByTime(300)
    expect(instance.get().previewing).toBe('')
    vi.useRealTimers()
  })

  it('switches the similar icons scope through its port', () => {
    const setSimilarScope = vi.fn()
    const instance = detail({
      id: 'detail-similar',
      icon: 'lucide:home',
      similarScope: 'collection',
      hasFavorites: true,
      setSimilarScope,
    })
    instance.api.setSimilarScope('favorites')
    instance.api.setSimilarScope('all')
    expect(setSimilarScope.mock.calls).toEqual([
      ['favorites'],
      ['all'],
    ])
  })

  it('switches between copy, download, and install action tabs', () => {
    const instance = detail({ id: 'detail-tabs', icon: 'lucide:home' })
    expect(instance.get().activeTab).toBe('copy')
    instance.api.preview('svg')
    instance.api.setTab('download')
    expect(instance.get().activeTab).toBe('download')
    expect(instance.get().previewing).toBe('')
    instance.api.setTab('install')
    expect(instance.get().activeTab).toBe('install')
  })
})

describe('bag behavior (headless)', () => {
  it('packs a zip in the format picked', () => {
    const pack = vi.fn()
    bag({ id: 'bag', count: 2, pack }).api.pack('zip:vue')
    expect(pack).toHaveBeenCalledWith('zip:vue')
  })
})

describe('settings behavior (headless)', () => {
  it('updates sketch matcher algorithm through its port', () => {
    const setSketchAlgorithm = vi.fn()
    settings({ id: 'settings', sketchAlgorithm: 'hybrid', setSketchAlgorithm }).api.setSketchAlgorithm('hog')
    expect(setSketchAlgorithm).toHaveBeenCalledWith('hog')
  })

  it('toggles collection UI icons and reflects the state', () => {
    const toggleCollectionIcons = vi.fn()
    const instance = settings({
      id: 'settings',
      collectionIcons: true,
      toggleCollectionIcons,
    })
    expect(instance.get().collectionIcons).toBe(true)
    instance.api.toggleCollectionIcons()
    expect(toggleCollectionIcons).toHaveBeenCalledTimes(1)

    const disabled = settings({
      id: 'settings-off',
      collectionIcons: false,
      toggleCollectionIcons,
    })
    expect(disabled.get().collectionIcons).toBe(false)
  })
})
