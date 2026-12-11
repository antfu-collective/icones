import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveTheme, themeOrder, themes } from '../src/sekiso/app'
import { bag } from '../src/sekiso/behavior/bag'
import { collection, DRAWER_WIDTH } from '../src/sekiso/behavior/collection'
import { detail, isDetailPlaceholder } from '../src/sekiso/behavior/detail'
import { bindDialog } from '../src/sekiso/behavior/dialog'
import { drawer, drawerHref } from '../src/sekiso/behavior/drawer'
import { help, progress } from '../src/sekiso/behavior/help'
import { home, searchAllHref } from '../src/sekiso/behavior/home'
import { navbar } from '../src/sekiso/behavior/navbar'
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
    instance.api.choose('graph')
    instance.api.choose('copy')
    instance.api.choose('download_svgs')
    instance.api.choose('cache')
    expect(setList.mock.calls).toEqual([
      ['list'],
      ['graph'],
    ])
    expect(setMode).toHaveBeenCalledWith('copy')
    expect(run.mock.calls).toEqual([
      ['svgs'],
      ['cache'],
    ])
  })

  it('turns a category off when it is picked again', () => {
    const setCategories = vi.fn()
    collection({
      id: 'a',
      categories: ['Arrows'],
      setCategories,
    }).api.toggleCategory('Arrows')
    collection({
      id: 'b',
      categories: ['Arrows'],
      setCategories,
    }).api.toggleCategory('Media')
    collection({
      id: 'c',
      categories: ['Arrows', 'Media'],
      setCategories,
    }).api.toggleCategory('Arrows')
    expect(setCategories.mock.calls).toEqual([
      [[]],
      [
        ['Media'],
      ],
      [
        ['Arrows'],
      ],
    ])
  })

  it('adds and removes multiple categories and variants when shift-clicked', () => {
    const setCategories = vi.fn()
    const setVariants = vi.fn()

    const c1 = collection({
      id: 'c1',
      categories: ['Arrows'],
      setCategories,
    })
    const catPart = c1.part('category', { value: 'Media' })
    const catPress = collection.slots.category.press
    expect(typeof catPress).toBe('function')
    if (typeof catPress === 'function') {
      catPress({
        api: c1.api,
        key: 'Media',
        props: catPart.props,
        store: catPart.store,
      } as any, { shiftKey: true } as MouseEvent)
    }

    const c2 = collection({
      id: 'c2',
      categories: ['Arrows', 'Media'],
      setCategories,
    })
    expect(collection.slots.category.attrs?.(c2.get(), c2.part('category', { value: 'Arrows' }))).toEqual({ 'aria-pressed': 'true' })
    expect(collection.slots.category.attrs?.(c2.get(), c2.part('category', { value: 'Media' }))).toEqual({ 'aria-pressed': 'true' })
    expect(collection.slots.category.attrs?.(c2.get(), c2.part('category', { value: 'Shapes' }))).toEqual({ 'aria-pressed': 'false' })
    c2.api.toggleCategory('Arrows', true)

    const v1 = collection({
      id: 'v1',
      variants: ['Outline'],
      setVariants,
    })
    const varPart = v1.part('variant', { value: 'Solid' })
    const varPress = collection.slots.variant.press
    expect(typeof varPress).toBe('function')
    if (typeof varPress === 'function') {
      varPress({
        api: v1.api,
        key: 'Solid',
        props: varPart.props,
        store: varPart.store,
      } as any, { shiftKey: true } as MouseEvent)
    }

    const v2 = collection({
      id: 'v2',
      variants: ['Outline', 'Solid'],
      setVariants,
    })
    expect(collection.slots.variant.attrs?.(v2.get(), v2.part('variant', { value: 'Outline' }))).toEqual({ 'aria-pressed': 'true' })
    expect(collection.slots.variant.attrs?.(v2.get(), v2.part('variant', { value: 'Solid' }))).toEqual({ 'aria-pressed': 'true' })
    v2.api.toggleVariant('Solid', true)

    expect(setCategories.mock.calls).toEqual([
      [
        ['Arrows', 'Media'],
      ],
      [
        ['Media'],
      ],
    ])
    expect(setVariants.mock.calls).toEqual([
      [
        ['Outline', 'Solid'],
      ],
      [
        ['Outline'],
      ],
    ])
  })

  it('toggles draw-to-search mode through its port', () => {
    const toggleDraw = vi.fn()
    collection({ id: 'draw', drawOpen: false, toggleDraw }).api.toggleDraw()
    expect(toggleDraw).toHaveBeenCalledTimes(1)
  })

  it('toggles fisheye graph view and hides pagination buttons in graph mode', () => {
    const toggleGraph = vi.fn()
    const inGrid = collection({
      id: 'col-grid',
      showIcons: true,
      total: 500,
      shown: 200,
      list: 'grid',
      toggleGraph,
    })
    expect(collection.slots['graph-toggle'].present?.(inGrid.get(), inGrid.part('graph-toggle', { label: 'Fisheye graph' }))).toBe(true)
    expect(collection.slots['graph-toggle'].attrs?.(inGrid.get(), inGrid.part('graph-toggle', { label: 'Fisheye graph' }))).toMatchObject({
      'aria-pressed': 'false',
    })
    expect(collection.slots['load-more'].present?.(inGrid.get(), inGrid.part('load-more'))).toBe(true)

    inGrid.api.toggleGraph()
    expect(toggleGraph).toHaveBeenCalledTimes(1)

    const inGraph = collection({
      id: 'col-graph',
      showIcons: true,
      total: 500,
      shown: 200,
      list: 'graph',
    })
    expect(collection.slots['graph-toggle'].attrs?.(inGraph.get(), inGraph.part('graph-toggle', { label: 'Fisheye graph' }))).toMatchObject({
      'aria-pressed': 'true',
    })
    expect(collection.slots['load-more'].present?.(inGraph.get(), inGraph.part('load-more'))).toBe(false)
    expect(collection.slots['load-all'].present?.(inGraph.get(), inGraph.part('load-all'))).toBe(false)

    const setList = vi.fn()
    const disabled = collection({
      id: 'col-flags',
      showIcons: true,
      total: 200,
      shown: 200,
      graphEnabled: false,
      setList,
    })
    expect(collection.slots['graph-toggle'].present?.(disabled.get(), disabled.part('graph-toggle', { label: 'Fisheye graph' }))).toBe(false)
    expect(collection.slots['menu-option'].present?.(disabled.get(), disabled.part('menu-option', { value: 'graph' }))).toBe(false)
    disabled.api.choose('graph')
    expect(setList).not.toHaveBeenCalled()
  })

  it('shows the GitHub link only on the home page', () => {
    const onHome = collection({ id: 'home', isHome: true })
    expect(collection.slots.github.present?.(onHome.get(), onHome.part('github', { label: 'GitHub' }))).toBe(true)

    const onCollection = collection({ id: 'col', isHome: false })
    expect(collection.slots.github.present?.(onCollection.get(), onCollection.part('github', { label: 'GitHub' }))).toBe(false)
  })

  it('only shows icon size and view menu when icons are rendered', () => {
    const noIcons = collection({
      id: 'home-no-icons',
      isHome: true,
      showIcons: false,
      total: 0,
    })
    expect(collection.slots['size-toggle'].present?.(noIcons.get(), noIcons.part('size-toggle', { label: 'Icon size' }))).toBe(false)
    expect(collection.slots.menu.present?.(noIcons.get(), noIcons.part('menu', { label: 'Menu' }))).toBe(false)

    const loadingIcons = collection({
      id: 'home-loading-icons',
      isHome: true,
      showIcons: true,
      iconsLoading: true,
      total: 10,
    })
    expect(collection.slots['size-toggle'].present?.(loadingIcons.get(), loadingIcons.part('size-toggle', { label: 'Icon size' }))).toBe(false)
    expect(collection.slots.menu.present?.(loadingIcons.get(), loadingIcons.part('menu', { label: 'Menu' }))).toBe(false)

    const emptyResult = collection({
      id: 'col-empty',
      isHome: false,
      showIcons: true,
      iconsLoading: false,
      total: 0,
    })
    expect(collection.slots['size-toggle'].present?.(emptyResult.get(), emptyResult.part('size-toggle', { label: 'Icon size' }))).toBe(false)
    expect(collection.slots.menu.present?.(emptyResult.get(), emptyResult.part('menu', { label: 'Menu' }))).toBe(false)

    const withIcons = collection({
      id: 'home-with-icons',
      isHome: true,
      showIcons: true,
      iconsLoading: false,
      total: 42,
    })
    expect(collection.slots['size-toggle'].present?.(withIcons.get(), withIcons.part('size-toggle', { label: 'Icon size' }))).toBe(true)
    expect(collection.slots.menu.present?.(withIcons.get(), withIcons.part('menu', { label: 'Menu' }))).toBe(true)
  })

  it('exposes website, repo, and npm as external links when present', () => {
    const withAll = collection({
      id: 'col-links',
      collection: {
        id: 'lsicon',
        name: 'Lsicon',
        special: false,
        url: 'https://www.lsicon.com/',
        github: 'https://github.com/wisdesignsystem/lsicon',
        npm: 'https://npmx.dev/package/@iconify-json/lsicon',
        author: 'Wis Design',
        license: { title: 'MIT', url: 'https://github.com/wisdesignsystem/lsicon/blob/main/LICENSE' },
        categories: [],
        variants: [],
      },
    })
    expect(collection.slots.website.present?.(withAll.get(), withAll.part('website'))).toBe(true)
    expect(collection.slots.website.attrs?.(withAll.get(), withAll.part('website'))).toMatchObject({
      href: 'https://www.lsicon.com/',
      target: '_blank',
    })
    expect(collection.slots.repo.present?.(withAll.get(), withAll.part('repo'))).toBe(true)
    expect(collection.slots.repo.attrs?.(withAll.get(), withAll.part('repo'))).toMatchObject({
      href: 'https://github.com/wisdesignsystem/lsicon',
      target: '_blank',
    })
    expect(collection.slots.npm.present?.(withAll.get(), withAll.part('npm'))).toBe(true)
    expect(collection.slots.npm.attrs?.(withAll.get(), withAll.part('npm'))).toMatchObject({
      href: 'https://npmx.dev/package/@iconify-json/lsicon',
      target: '_blank',
    })

    const withoutRepoOrWebsite = collection({
      id: 'col-minimal',
      collection: {
        id: 'marketeq',
        name: 'Marketeq',
        special: false,
        npm: 'https://npmx.dev/package/@iconify-json/marketeq',
        categories: [],
        variants: [],
      },
    })
    expect(collection.slots.website.present?.(withoutRepoOrWebsite.get(), withoutRepoOrWebsite.part('website'))).toBe(false)
    expect(collection.slots.repo.present?.(withoutRepoOrWebsite.get(), withoutRepoOrWebsite.part('repo'))).toBe(false)
    expect(collection.slots.npm.present?.(withoutRepoOrWebsite.get(), withoutRepoOrWebsite.part('npm'))).toBe(true)
  })
})

describe('drawer behavior (headless)', () => {
  it('preserves search, closed draw mode, and encoded drawings in collection links', () => {
    expect(drawerHref('lucide', '', true)).toBe('/collection/lucide')
    expect(drawerHref('lucide', 'arrow', true)).toBe('/collection/lucide?s=arrow')
    expect(drawerHref('favorited', 'home', true)).toBe('/collection/favorited?s=home')
    expect(drawerHref('lucide', '', false)).toBe('/collection/lucide?draw=0')
    expect(drawerHref('lucide', 'arrow', false)).toBe('/collection/lucide?s=arrow&draw=0')
    expect(drawerHref('lucide', '', 'v1.cMgS')).toBe('/collection/lucide?draw=v1.cMgS')
    expect(drawerHref('lucide', 'arrow', 'v1.cMgS')).toBe('/collection/lucide?s=arrow&draw=v1.cMgS')
    expect(drawerHref('lucide', 'arrow', true, 'graph')).toBe('/collection/lucide?s=arrow&view=graph')
    expect(drawerHref('lucide', '', true, 'graph')).toBe('/collection/lucide?view=graph')
    expect(drawerHref('all', '', true, 'graph')).toBe('/collection/all')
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

  describe('snippet hover delay', () => {
    const events = detail.slots.snippet.on
    const button = {
      isConnected: true,
      getBoundingClientRect: () => ({ left: 20, top: 80, width: 40 }),
      matches: vi.fn(() => false),
    }
    const hover = { currentTarget: button, pointerType: 'mouse' } as unknown as PointerEvent

    beforeEach(() => {
      vi.useFakeTimers()
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    it('waits for a full hover on each button and skips buttons passed along the way', () => {
      const instance = detail({ id: 'detail', open: true, icon: 'mdi:home' })
      const svg = instance.part('snippet', { value: 'svg' })
      const vue = instance.part('snippet', { value: 'vue' })

      events?.pointerenter?.(hover, svg)
      vi.advanceTimersByTime(150)
      events?.pointerleave?.(hover, svg)
      vi.advanceTimersByTime(300)
      expect(instance.get().previewing).toBe('')

      events?.pointerenter?.(hover, svg)
      vi.advanceTimersByTime(150)
      events?.pointerleave?.(hover, svg)
      events?.pointerenter?.(hover, vue)
      vi.advanceTimersByTime(299)
      expect(instance.get().previewing).toBe('')
      vi.advanceTimersByTime(1)
      expect(instance.get()).toMatchObject({ previewing: 'vue', previewX: 40, previewY: 80 })
    })

    it('shows immediately on keyboard focus and ignores touch hover', () => {
      const instance = detail({ id: 'detail', open: true, icon: 'mdi:home' })
      const svg = instance.part('snippet', { value: 'svg' })

      events?.pointerenter?.({ ...hover, pointerType: 'touch' }, svg)
      vi.advanceTimersByTime(300)
      expect(instance.get().previewing).toBe('')

      events?.pointerenter?.(hover, svg)
      events?.focus?.(hover, svg)
      expect(instance.get().previewing).toBe('')

      button.matches.mockReturnValueOnce(true)
      events?.focus?.(hover, svg)
      expect(instance.get().previewing).toBe('svg')
    })

    it.each([
      [
        'switching tabs',
        (instance: ReturnType<typeof detail>) => instance.api.setTab('download'),
      ],
      [
        'closing the panel',
        (instance: ReturnType<typeof detail>) => instance.api.close(),
      ],
      [
        'changing icons',
        (instance: ReturnType<typeof detail>) => instance.setOptions({ id: 'detail', open: true, icon: 'mdi:car' }),
      ],
      [
        'unmounting',
        (instance: ReturnType<typeof detail>) => instance.destroy(),
      ],
    ] as const)('cancels pending previews when %s', (_label, dismiss) => {
      const instance = detail({ id: 'detail', open: true, icon: 'mdi:home' })
      const svg = instance.part('snippet', { value: 'svg' })

      events?.pointerenter?.(hover, svg)
      dismiss(instance)
      vi.advanceTimersByTime(300)
      expect(instance.get().previewing).toBe('')
    })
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

  it('toggles between modal and dock mode and sets direction via layout menu', () => {
    const setMode = vi.fn()
    const setDirection = vi.fn()
    const instance = detail({
      id: 'detail-dock',
      open: true,
      icon: 'lucide:home',
      mode: 'modal',
      direction: 'bottom',
      setMode,
      setDirection,
    })

    expect(detail.slots['layout-toggle'].attrs?.(instance.get(), instance.part('layout-toggle', { label: 'Panel layout' }))).toMatchObject({
      'aria-haspopup': 'true',
      'aria-expanded': 'false',
    })
    expect(detail.slots['layout-mode'].attrs?.(instance.get(), instance.part('layout-mode', { value: 'modal' }))).toEqual({
      'aria-pressed': 'true',
    })
    expect(detail.slots['layout-mode'].attrs?.(instance.get(), instance.part('layout-mode', { value: 'dock' }))).toEqual({
      'aria-pressed': 'false',
    })
    expect(detail.slots.panel.attrs?.(instance.get(), instance.part('panel'))).toMatchObject({
      closedby: 'any',
    })

    instance.api.toggleLayoutMenu()
    expect(instance.get().layoutOpen).toBe(true)
    instance.api.setMode('dock')
    expect(instance.get().layoutOpen).toBe(false)
    expect(setMode).toHaveBeenCalledWith('dock')

    instance.api.toggleLayoutMenu()
    expect(instance.get().layoutOpen).toBe(true)
    instance.api.setDirection('left')
    expect(instance.get().layoutOpen).toBe(false)
    expect(setDirection).toHaveBeenCalledWith('left')

    const docked = detail({
      id: 'detail-docked',
      open: true,
      icon: 'lucide:home',
      mode: 'dock',
      direction: 'left',
      setMode,
      setDirection,
    })
    expect(detail.slots['layout-mode'].attrs?.(docked.get(), docked.part('layout-mode', { value: 'dock' }))).toEqual({
      'aria-pressed': 'true',
    })
    expect(detail.slots.panel.attrs?.(docked.get(), docked.part('panel'))?.closedby).toBeUndefined()
    expect(detail.slots['layout-direction'].attrs?.(docked.get(), docked.part('layout-direction', { value: 'left' }))).toEqual({
      'aria-pressed': 'true',
    })
    expect(detail.slots['layout-direction'].attrs?.(docked.get(), docked.part('layout-direction', { value: 'right' }))).toEqual({
      'aria-pressed': 'false',
    })

    docked.api.toggleMode()
    expect(setMode).toHaveBeenLastCalledWith('modal')
  })

  it('shows a placeholder only when side-docked with no selected icon', () => {
    expect(isDetailPlaceholder({
      open: false,
      placeholder: true,
      mode: 'dock',
      direction: 'right',
    })).toBe(true)
    expect(isDetailPlaceholder({
      open: false,
      placeholder: true,
      mode: 'dock',
      direction: 'left',
    })).toBe(true)
    expect(isDetailPlaceholder({
      open: false,
      placeholder: true,
      mode: 'dock',
      direction: 'bottom',
    })).toBe(false)
    expect(isDetailPlaceholder({
      open: false,
      placeholder: true,
      mode: 'modal',
      direction: 'right',
    })).toBe(false)
    expect(isDetailPlaceholder({
      open: false,
      placeholder: false,
      mode: 'dock',
      direction: 'right',
    })).toBe(false)
    expect(isDetailPlaceholder({
      open: true,
      placeholder: true,
      mode: 'dock',
      direction: 'right',
    })).toBe(false)

    const emptyDocked = detail({
      id: 'detail-placeholder',
      open: false,
      placeholder: true,
      icon: '',
      mode: 'dock',
      direction: 'right',
    })
    expect(detail.slots.close.present?.(emptyDocked.get(), emptyDocked.part('close', { label: 'Close' }))).toBe(false)
    expect(detail.slots.panel.attrs?.(emptyDocked.get(), emptyDocked.part('panel'))?.closedby).toBeUndefined()

    const openDocked = detail({
      id: 'detail-selected',
      open: true,
      placeholder: true,
      icon: 'lucide:home',
      mode: 'dock',
      direction: 'right',
    })
    expect(detail.slots.close.present?.(openDocked.get(), openDocked.part('close', { label: 'Close' }))).toBe(true)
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
  it('resumes an unsaved name format draft after editing another row', () => {
    const instance = settings({
      id: 'template-drafts',
      nameFormats: [
        {
          id: 'bare',
          template: '{name}',
          visible: true,
          edited: false,
          custom: false,
        },
        {
          id: 'iconify',
          template: '{collection}:{name}',
          visible: true,
          edited: false,
          custom: false,
        },
      ],
    })
    instance.api.editNameFormat('bare', 'Icon name only')
    instance.api.typeNameFormat('template', 'app-{name}')
    instance.api.editNameFormat('iconify', 'Iconify ID')
    instance.api.typeNameFormat('name', 'Updated ID')
    instance.api.editNameFormat('bare', 'Icon name only')
    expect(instance.get().nameFormatDraft?.template).toBe('app-{name}')
    instance.api.editNameFormat('iconify', 'Iconify ID')
    expect(instance.get().nameFormatDraft?.name).toBe('Updated ID')
  })

  it('retains the editor after a save conflict and saves a copy on request', async () => {
    const saveNameFormat = vi.fn()
      .mockResolvedValueOnce('conflict')
      .mockResolvedValueOnce('saved')
    const instance = settings({
      id: 'template-conflict',
      nameFormats: [
        {
          id: 'bare',
          template: '{name}',
          visible: true,
          edited: false,
          custom: false,
        },
      ],
      saveNameFormat,
    })
    instance.api.editNameFormat('bare', 'Icon name only')
    instance.api.typeNameFormat('template', 'app-{name}')
    await instance.api.submitNameFormat()
    expect(instance.get().nameFormatDraft).toMatchObject({ template: 'app-{name}', error: 'conflict' })
    expect(saveNameFormat).toHaveBeenNthCalledWith(1, { id: 'bare', name: undefined, template: '{name}' }, { name: undefined, template: 'app-{name}' })
    await instance.api.submitNameFormat(true)
    expect(saveNameFormat).toHaveBeenNthCalledWith(2, null, { name: 'Icon name only', template: 'app-{name}' })
    expect(instance.get().nameFormatDraft).toBeNull()
  })

  it.each([
    {
      selectedLicenses: ['MIT', 'ISC'],
      checked: 'true',
      clears: true,
    },
    {
      selectedLicenses: ['MIT'],
      checked: 'mixed',
      clears: false,
    },
    { selectedLicenses: [], checked: 'false', clears: false },
  ])('reflects the $checked state and toggles the full license selection', ({ selectedLicenses, checked, clears }) => {
    const selectAllLicenses = vi.fn()
    const clearLicenses = vi.fn()
    const instance = settings({
      id: 'licenses',
      licenses: ['MIT', 'ISC'],
      selectedLicenses,
      selectAllLicenses,
      clearLicenses,
    })
    const slot = settings.slots['all-licenses']
    const part = instance.part('all-licenses')
    expect(slot.attrs?.(instance.get(), part)).toMatchObject({ 'role': 'checkbox', 'aria-checked': checked })
    if (typeof slot.press !== 'function')
      throw new TypeError('Expected the license checkbox to handle presses')
    slot.press(part)
    expect(selectAllLicenses).toHaveBeenCalledTimes(clears ? 0 : 1)
    expect(clearLicenses).toHaveBeenCalledTimes(clears ? 1 : 0)
  })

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

  it('toggles offline caching switches and exposes switch semantics', () => {
    const toggleAutoCacheFavorites = vi.fn()
    const togglePreferFullCache = vi.fn()
    const instance = settings({
      id: 'settings-cache',
      autoCacheFavorites: true,
      preferFullCache: false,
      toggleAutoCacheFavorites,
      togglePreferFullCache,
    })

    const autoPart = instance.part('auto-cache-favorites')
    expect(settings.slots['auto-cache-favorites'].attrs?.(instance.get(), autoPart)).toMatchObject({
      'role': 'switch',
      'aria-checked': 'true',
      'aria-pressed': 'true',
    })
    const preferPart = instance.part('prefer-full-cache')
    expect(settings.slots['prefer-full-cache'].attrs?.(instance.get(), preferPart)).toMatchObject({
      'role': 'switch',
      'aria-checked': 'false',
      'aria-pressed': 'false',
    })

    instance.api.toggleAutoCacheFavorites()
    instance.api.togglePreferFullCache()
    expect(toggleAutoCacheFavorites).toHaveBeenCalledTimes(1)
    expect(togglePreferFullCache).toHaveBeenCalledTimes(1)
  })

  it('routes collection download, removal, tab switching, and cache clear actions', () => {
    const setTab = vi.fn()
    const setCollectionFilter = vi.fn()
    const downloadCollection = vi.fn()
    const removeCachedCollection = vi.fn()
    const clearCache = vi.fn()

    const instance = settings({
      id: 'settings-actions',
      tab: 'collections',
      collectionFilter: 'all',
      cachedCount: 2,
      canManageCache: true,
      setTab,
      setCollectionFilter,
      downloadCollection,
      removeCachedCollection,
      clearCache,
    })

    instance.api.setTab('licenses')
    expect(setTab).toHaveBeenCalledWith('licenses')

    instance.api.setCollectionFilter('cached')
    expect(setCollectionFilter).toHaveBeenCalledWith('cached')

    const downloadSlot = settings.slots.download
    if (typeof downloadSlot.press !== 'function')
      throw new TypeError('Expected download slot to handle presses')

    const uncachedPart = instance.part('download', {
      value: 'lucide',
      label: 'Download Lucide',
      cached: false,
      downloading: false,
    })
    downloadSlot.press(uncachedPart)
    expect(downloadCollection).toHaveBeenCalledWith('lucide')

    const cachedPart = instance.part('download', {
      value: 'carbon',
      label: 'Remove Carbon',
      cached: true,
      downloading: false,
    })
    downloadSlot.press(cachedPart)
    expect(removeCachedCollection).toHaveBeenCalledWith('carbon')

    const busyPart = instance.part('download', {
      value: 'mdi',
      label: 'Downloading MDI',
      cached: false,
      downloading: true,
    })
    expect(downloadSlot.attrs?.(instance.get(), busyPart)).toMatchObject({
      'aria-busy': 'true',
      'disabled': '',
    })
    downloadSlot.press(busyPart)
    expect(downloadCollection).toHaveBeenCalledTimes(1)

    expect(settings.slots['clear-cache'].present?.(instance.get(), instance.part('clear-cache'))).toBe(true)
    instance.api.clearCache()
    expect(clearCache).toHaveBeenCalledTimes(1)
  })

  it('updates appearance controls, license groups, and two-step settings reset', () => {
    const setIconSize = vi.fn()
    const setListType = vi.fn()
    const setDetailMode = vi.fn()
    const setDetailDirection = vi.fn()
    const toggleLicenseGroup = vi.fn()
    const resetAllSettings = vi.fn()

    const instance = settings({
      id: 'settings-appearance',
      iconSize: 32,
      listType: 'list',
      detailMode: 'dock',
      detailDirection: 'right',
      licenseGroups: [
        {
          id: 'permissive',
          licenses: ['MIT', 'ISC'],
        },
        {
          id: 'copyleft',
          licenses: ['GPL-3.0', 'MPL-2.0'],
        },
      ],
      selectedLicenses: ['MIT'],
      setIconSize,
      setListType,
      setDetailMode,
      setDetailDirection,
      toggleLicenseGroup,
      resetAllSettings,
    })

    expect(settings.slots['list-type'].attrs?.(instance.get(), instance.part('list-type', { value: 'list' }))).toEqual({ 'aria-pressed': 'true' })
    expect(settings.slots['detail-mode'].attrs?.(instance.get(), instance.part('detail-mode', { value: 'dock' }))).toEqual({ 'aria-pressed': 'true' })
    expect(settings.slots['detail-direction'].attrs?.(instance.get(), instance.part('detail-direction', { value: 'right' }))).toEqual({ 'aria-pressed': 'true' })
    expect(settings.slots['license-group'].attrs?.(instance.get(), instance.part('license-group', { value: 'permissive' }))).toEqual({
      'role': 'checkbox',
      'aria-checked': 'mixed',
    })
    expect(settings.slots['license-group'].attrs?.(instance.get(), instance.part('license-group', { value: 'copyleft' }))).toEqual({
      'role': 'checkbox',
      'aria-checked': 'false',
    })

    instance.api.setIconSize(48)
    instance.api.setListType('grid')
    instance.api.setDetailMode('modal')
    instance.api.setDetailDirection('left')
    instance.api.toggleLicenseGroup('permissive')

    expect(setIconSize).toHaveBeenCalledWith(48)
    expect(setListType).toHaveBeenCalledWith('grid')
    expect(setDetailMode).toHaveBeenCalledWith('modal')
    expect(setDetailDirection).toHaveBeenCalledWith('left')
    expect(toggleLicenseGroup).toHaveBeenCalledWith('permissive')

    // Two-step reset confirmation
    expect(settings.slots.reset.present?.(instance.get(), instance.part('reset'))).toBe(true)
    expect(settings.slots['reset-confirm'].present?.(instance.get(), instance.part('reset-confirm'))).toBe(false)

    instance.api.requestReset()
    expect(instance.get().confirmReset).toBe(true)
    expect(settings.slots['reset-confirm'].present?.(instance.get(), instance.part('reset-confirm'))).toBe(true)
    expect(resetAllSettings).not.toHaveBeenCalled()

    instance.api.cancelReset()
    expect(instance.get().confirmReset).toBe(false)
    expect(resetAllSettings).not.toHaveBeenCalled()

    instance.api.requestReset()
    instance.api.confirmResetSettings()
    expect(instance.get().confirmReset).toBe(false)
    expect(resetAllSettings).toHaveBeenCalledTimes(1)
  })
})

describe('theme registry', () => {
  it('ships only the default original theme and falls back for removed themes', () => {
    expect(Object.keys(themes)).toEqual(['original'])
    expect(themeOrder).toEqual(['original'])
    expect(resolveTheme('original')).toBe(themes.original)
    expect(resolveTheme('washi')).toBe(themes.original)
    expect(resolveTheme('geist')).toBe(themes.original)
    expect(resolveTheme(undefined)).toBe(themes.original)
  })
})

describe('native dialog and tooltip bindings (headless)', () => {
  it('uses data-tooltip instead of native title on icon buttons', () => {
    const col = collection({ id: 'col-tip', isHome: true })
    expect(collection.slots['drawer-toggle'].attrs?.(col.get(), col.part('drawer-toggle', { label: 'Toggle sidebar' }))).toMatchObject({
      'data-tooltip': 'Toggle sidebar',
    })
    expect(collection.slots.menu.attrs?.(col.get(), col.part('menu', { label: 'Menu' }))).toMatchObject({
      'data-tooltip': 'Menu',
    })

    const nav = navbar({ id: 'nav-tip', home: false, collection: false })
    expect(navbar.slots.back.attrs?.(nav.get(), nav.part('back', { label: 'Back' }))).toEqual({
      'href': '/',
      'data-tooltip': 'Back',
    })
  })

  it('uses native dialog attributes and manual popovers for top-layer toasts', () => {
    const d = detail({ id: 'detail-dialog', open: true, icon: 'mdi:home' })
    expect(detail.slots.panel.attrs?.(d.get(), d.part('panel'))).toMatchObject({
      'aria-label': 'mdi:home',
      'closedby': 'any',
    })
    expect(detail.slots.toast.attrs?.(d.get(), d.part('toast'))).toMatchObject({
      popover: 'manual',
    })

    const h = help({ id: 'help-dialog', open: true })
    expect(help.slots.panel.attrs?.(h.get(), h.part('panel'))).toMatchObject({
      closedby: 'any',
    })

    const p = progress({ id: 'progress-pop', active: true, message: 'Packing...' })
    expect(progress.slots.root.attrs?.(p.get(), p.part('root'))).toMatchObject({
      popover: 'manual',
    })
  })

  it('syncs native dialog showModal/close with store open state', () => {
    const close = vi.fn()
    const instance = help({ id: 'help-bind', open: false, close })
    const listeners = new Map<string, Set<(event: any) => void>>()
    const fakeDialog = {
      open: false,
      isConnected: true,
      showModal: vi.fn(function (this: { open: boolean }) {
        this.open = true
      }),
      close: vi.fn(function (this: { open: boolean }) {
        this.open = false
        listeners.get('close')?.forEach(fn => fn({}))
      }),
      addEventListener(type: string, fn: (event: any) => void) {
        if (!listeners.has(type))
          listeners.set(type, new Set())
        listeners.get(type)!.add(fn)
      },
      removeEventListener(type: string, fn: (event: any) => void) {
        listeners.get(type)?.delete(fn)
      },
    }

    const cleanup = bindDialog(fakeDialog as unknown as HTMLElement, instance.part('panel').store, () => instance.api.close())
    expect(fakeDialog.showModal).not.toHaveBeenCalled()

    instance.setOptions({ id: 'help-bind', open: true, close })
    expect(fakeDialog.showModal).toHaveBeenCalledTimes(1)
    expect(fakeDialog.open).toBe(true)

    // Native Escape / dismissal fires close while state.open is still true -> notifies api.close()
    fakeDialog.open = false
    listeners.get('close')?.forEach(fn => fn({}))
    expect(close).toHaveBeenCalledTimes(1)

    cleanup()
  })

  it('switches between showModal and non-modal show without triggering close', () => {
    const close = vi.fn()
    const instance = detail({
      id: 'detail-bind',
      open: true,
      icon: 'mdi:home',
      mode: 'modal',
      close,
    })
    const listeners = new Map<string, Set<(event: any) => void>>()
    const fakeDialog = {
      open: false,
      isConnected: true,
      showModal: vi.fn(function (this: { open: boolean }) {
        this.open = true
      }),
      show: vi.fn(function (this: { open: boolean }) {
        this.open = true
      }),
      close: vi.fn(function (this: { open: boolean }) {
        this.open = false
        listeners.get('close')?.forEach(fn => fn({}))
      }),
      addEventListener(type: string, fn: (event: any) => void) {
        if (!listeners.has(type))
          listeners.set(type, new Set())
        listeners.get(type)!.add(fn)
      },
      removeEventListener(type: string, fn: (event: any) => void) {
        listeners.get(type)?.delete(fn)
      },
    }

    const cleanup = bindDialog(
      fakeDialog as unknown as HTMLElement,
      instance.part('panel').store,
      () => instance.api.close(),
      state => state.mode === 'modal',
    )
    expect(fakeDialog.showModal).toHaveBeenCalledTimes(1)
    expect(fakeDialog.show).not.toHaveBeenCalled()

    // Switch to dock mode -> closes modal silently and reopens non-modally via show()
    instance.setOptions({
      id: 'detail-bind',
      open: true,
      icon: 'mdi:home',
      mode: 'dock',
      close,
    })
    expect(fakeDialog.close).toHaveBeenCalledTimes(1)
    expect(fakeDialog.show).toHaveBeenCalledTimes(1)
    expect(fakeDialog.open).toBe(true)
    expect(close).not.toHaveBeenCalled()

    // Switch back to modal mode -> closes non-modal silently and reopens via showModal()
    instance.setOptions({
      id: 'detail-bind',
      open: true,
      icon: 'mdi:home',
      mode: 'modal',
      close,
    })
    expect(fakeDialog.close).toHaveBeenCalledTimes(2)
    expect(fakeDialog.showModal).toHaveBeenCalledTimes(2)
    expect(fakeDialog.open).toBe(true)
    expect(close).not.toHaveBeenCalled()

    cleanup()
  })

  it('keeps the non-modal dialog open across icon select/unselect when side-docked placeholder is active', () => {
    const close = vi.fn()
    const instance = detail({
      id: 'detail-placeholder-bind',
      open: false,
      placeholder: true,
      icon: '',
      mode: 'dock',
      direction: 'right',
      close,
    })
    const listeners = new Map<string, Set<(event: any) => void>>()
    const fakeDialog = {
      open: false,
      isConnected: true,
      showModal: vi.fn(function (this: { open: boolean }) {
        this.open = true
      }),
      show: vi.fn(function (this: { open: boolean }) {
        this.open = true
      }),
      close: vi.fn(function (this: { open: boolean }) {
        this.open = false
        listeners.get('close')?.forEach(fn => fn({}))
      }),
      addEventListener(type: string, fn: (event: any) => void) {
        if (!listeners.has(type))
          listeners.set(type, new Set())
        listeners.get(type)!.add(fn)
      },
      removeEventListener(type: string, fn: (event: any) => void) {
        listeners.get(type)?.delete(fn)
      },
    }

    const cleanup = bindDialog(
      fakeDialog as unknown as HTMLElement,
      instance.part('panel').store,
      () => instance.api.close(),
      state => state.open && state.mode === 'modal',
      state => state.open || isDetailPlaceholder(state),
    )

    // Opens non-modally for the docked side placeholder
    expect(fakeDialog.show).toHaveBeenCalledTimes(1)
    expect(fakeDialog.showModal).not.toHaveBeenCalled()
    expect(fakeDialog.open).toBe(true)

    // Selecting and unselecting an icon keeps the same non-modal dialog open without closing/reopening
    instance.setOptions({
      id: 'detail-placeholder-bind',
      open: true,
      placeholder: true,
      icon: 'mdi:home',
      mode: 'dock',
      direction: 'right',
      close,
    })
    instance.setOptions({
      id: 'detail-placeholder-bind',
      open: false,
      placeholder: true,
      icon: '',
      mode: 'dock',
      direction: 'right',
      close,
    })
    expect(fakeDialog.show).toHaveBeenCalledTimes(1)
    expect(fakeDialog.close).not.toHaveBeenCalled()
    expect(fakeDialog.open).toBe(true)

    // Switching to bottom dock with no icon closes the dialog (no bottom placeholder)
    instance.setOptions({
      id: 'detail-placeholder-bind',
      open: false,
      placeholder: true,
      icon: '',
      mode: 'dock',
      direction: 'bottom',
      close,
    })
    expect(fakeDialog.close).toHaveBeenCalledTimes(1)
    expect(fakeDialog.open).toBe(false)
    expect(close).not.toHaveBeenCalled()

    // Switching back to left dock reopens the placeholder non-modally
    instance.setOptions({
      id: 'detail-placeholder-bind',
      open: false,
      placeholder: true,
      icon: '',
      mode: 'dock',
      direction: 'left',
      close,
    })
    expect(fakeDialog.show).toHaveBeenCalledTimes(2)
    expect(fakeDialog.open).toBe(true)

    // Switching to modal with no icon closes the placeholder and does not open an empty modal
    instance.setOptions({
      id: 'detail-placeholder-bind',
      open: false,
      placeholder: true,
      icon: '',
      mode: 'modal',
      direction: 'left',
      close,
    })
    expect(fakeDialog.close).toHaveBeenCalledTimes(2)
    expect(fakeDialog.showModal).not.toHaveBeenCalled()
    expect(fakeDialog.open).toBe(false)
    expect(close).not.toHaveBeenCalled()

    cleanup()
  })

  it('preserves existing page focus when opening a non-modal docked dialog', () => {
    const body = { isConnected: true }
    const searchInput = {
      isConnected: true,
      focus: vi.fn(),
    }
    const layoutButton = {
      isConnected: true,
      blur: vi.fn(),
    }
    const fakeDocument = {
      body,
      activeElement: searchInput as unknown as Element | null,
    }
    vi.stubGlobal('document', fakeDocument)

    try {
      const instance = detail({
        id: 'detail-focus-preserve',
        open: false,
        placeholder: true,
        icon: '',
        mode: 'dock',
        direction: 'right',
      })
      const fakeDialog = {
        open: false,
        isConnected: true,
        contains: (el: unknown) => el === layoutButton,
        showModal: vi.fn(),
        show: vi.fn(function (this: { open: boolean }) {
          this.open = true
          fakeDocument.activeElement = layoutButton as unknown as Element
        }),
        close: vi.fn(function (this: { open: boolean }) {
          this.open = false
        }),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }

      const cleanup = bindDialog(
        fakeDialog as unknown as HTMLElement,
        instance.part('panel').store,
        () => instance.api.close(),
        state => state.open && state.mode === 'modal',
        state => state.open || isDetailPlaceholder(state),
      )

      expect(fakeDialog.show).toHaveBeenCalledTimes(1)
      expect(searchInput.focus).toHaveBeenCalledWith({ preventScroll: true })
      expect(layoutButton.blur).not.toHaveBeenCalled()

      // When body was focused before reopening, blur the auto-focused dialog control instead
      instance.setOptions({
        id: 'detail-focus-preserve',
        open: false,
        placeholder: true,
        icon: '',
        mode: 'dock',
        direction: 'bottom',
      })
      fakeDocument.activeElement = body as unknown as Element
      instance.setOptions({
        id: 'detail-focus-preserve',
        open: false,
        placeholder: true,
        icon: '',
        mode: 'dock',
        direction: 'left',
      })

      expect(fakeDialog.show).toHaveBeenCalledTimes(2)
      expect(layoutButton.blur).toHaveBeenCalledTimes(1)

      cleanup()
    }
    finally {
      vi.unstubAllGlobals()
    }
  })
})
