<script setup lang='ts'>
import type { ActiveMode, CollectionListType, CollectionTask, CollectionView, FilterOption } from '../sekiso/behavior/collection'
import type { DrawerItem } from '../sekiso/behavior/drawer'
import { Scope, View } from '@sekiso/vue'
import { cacheCollection, categorySearch, downloadAndInstall, enabledCollections, filteredCollections, isInstalled, sortedCollectionsInfo, specialTabs } from '../data'
import {
  pickAllCategoryPreviewIcon,
  pickAllVariantPreviewIcon,
  pickCategoryPreviewIcon,
  pickVariantPreviewIcons,
} from '../data/all-filters'
import { isLocalMode } from '../env'
import { IconSetKey } from '../hooks'
import { collection as collectionPrimitive } from '../sekiso/behavior/collection'
import { drawer } from '../sekiso/behavior/drawer'
import { collectionView } from '../sekiso/views/collection'
import {
  activeMode,
  bags,
  canToggleDark,
  clampIconSize,
  detailDirection,
  detailMode,
  drawerCollapsed,
  drawerWidth,
  experimentalGraphMode,
  favoritedCollectionIds,
  getSearchResults,
  ICON_SIZE_MAX,
  ICON_SIZE_MIN,
  ICON_SIZE_STEP,
  iconSize,
  inProgress,
  isCurrentCollectionLoading,
  isDark,
  isFavoritedCollection,
  listType,
  preferGraphView,
  progressMessage,
  recentIconCount,
  setCurrentCollection,
  showHelp,
  toggleBag,
  toggleFavoriteCollection,
} from '../store'
import { resolveLicenseUrl } from '../utils/collection-license'
import { resolveCollectionLinks } from '../utils/collection-links'
import { toggleDark } from '../utils/dark'
import { isGraphViewSupported } from '../utils/icon-graph'
import { getIconSnippet } from '../utils/icons'
import { PackIconFont, PackJsonZip, PackSvgZip } from '../utils/pack'
import { cleanupQuery } from '../utils/query'
import { isEncodedSketchQuery } from '../utils/sketch-query'
import { runGraphViewTransition } from '../utils/view-transition'

const props = defineProps<{
  home?: boolean
}>()

const route = useRoute()
const router = useRouter()

const isHome = computed(() => Boolean(props.home))
const homeDrawerCollapsed = ref(true)
const isDrawerCollapsed = computed({
  get: () => isHome.value ? homeDrawerCollapsed.value : drawerCollapsed.value,
  set: (value: boolean) => {
    if (isHome.value)
      homeDrawerCollapsed.value = value
    else
      drawerCollapsed.value = value
  },
})

const showBag = ref(false)
const copied = ref(false)
const current = computed({
  get() {
    return (route.query.icon as string) || ''
  },
  set(value) {
    router.replace({
      query: cleanupQuery({
        ...route.query,
        icon: value,
        similar: value
          ? (route.query.similar as string || '')
          : '',
      }),
    })
  },
})

const { search, icons, iconSource, categories, collection, variants, sketchMatches } = getSearchResults()
const loading = isCurrentCollectionLoading()

const rawDrawQuery = computed(() => {
  const raw = Array.isArray(route.query.draw)
    ? route.query.draw[0]
    : route.query.draw
  return typeof raw === 'string'
    ? raw
    : ''
})

const drawOpen = computed({
  get() {
    return rawDrawQuery.value !== '0' && rawDrawQuery.value !== 'false'
  },
  set(value: boolean) {
    router.replace({
      query: cleanupQuery({
        ...route.query,
        draw: value ? '' : '0',
      }),
    })
  },
})

const sketchQuery = computed({
  get() {
    return drawOpen.value && isEncodedSketchQuery(rawDrawQuery.value)
      ? rawDrawQuery.value
      : ''
  },
  set(value: string) {
    if (!drawOpen.value && !value)
      return
    const nextDraw = value || (drawOpen.value ? '' : '0')
    if (rawDrawQuery.value === nextDraw)
      return
    router.replace({
      query: cleanupQuery({
        ...route.query,
        draw: nextDraw,
      }),
    })
  },
})

const max = ref(isLocalMode ? 500 : 200)
const maxMap = new Map<string, number>()
const id = computed(() => isHome.value ? 'all' : collection.value?.id)
const routeCollectionId = computed(() => {
  if (isHome.value)
    return 'all'
  const param = Array.isArray(route.params.id)
    ? route.params.id[0]
    : route.params.id
  return typeof param === 'string' && param
    ? param
    : collection.value?.id
})
const routeCollectionCategory = computed(() => {
  if (collection.value?.id === routeCollectionId.value)
    return collection.value?.category
  return sortedCollectionsInfo.value.find(c => c.id === routeCollectionId.value)?.category
})
const isSpecial = computed(() => isHome.value || (id.value != null && specialTabs.includes(id.value)))
const namespace = computed(() => (id.value != null && !isSpecial.value)
  ? `${id.value}:`
  : '')

const hasEncodedSketch = computed(() => sketchQuery.value !== '')
const hasSketch = computed(() => sketchMatches.value !== null || hasEncodedSketch.value)
const hasSearchQuery = computed(() => search.value.trim() !== '')
const hasActiveQuery = computed(() => hasSearchQuery.value || hasSketch.value)
const graphSupported = computed(() => isGraphViewSupported({
  isHome: isHome.value,
  collectionId: routeCollectionId.value,
  collectionCategory: routeCollectionCategory.value,
}))
const rawViewQuery = computed(() => {
  const raw = Array.isArray(route.query.view)
    ? route.query.view[0]
    : route.query.view
  return typeof raw === 'string'
    ? raw
    : ''
})

const rawLegacyFocusQuery = computed(() => {
  const raw = Array.isArray(route.query.focus)
    ? route.query.focus[0]
    : route.query.focus
  return typeof raw === 'string'
    ? raw
    : ''
})

async function replaceQuery(patch: Record<string, string>): Promise<void> {
  await router.replace({
    query: cleanupQuery({
      ...route.query,
      ...patch,
    }),
  })
}

const graphEnabled = computed(() => graphSupported.value
  && (experimentalGraphMode.value || rawViewQuery.value === 'graph' || Boolean(rawLegacyFocusQuery.value)))

// Migrate legacy `?focus=` links to unified `?icon=` selection
watch([rawLegacyFocusQuery, current], ([legacyFocus, cur]) => {
  if (!legacyFocus)
    return
  preferGraphView.value = true
  void replaceQuery({
    icon: cur || legacyFocus,
    focus: '',
    view: 'graph',
  })
}, { immediate: true })

// Sync explicit `?view=` URL param into session graph mode preference
watch(rawViewQuery, (raw) => {
  if (raw === 'graph')
    preferGraphView.value = true
  else if (raw === 'grid' || raw === 'list')
    preferGraphView.value = false
}, { immediate: true })

watch(experimentalGraphMode, (enabled) => {
  if (!enabled)
    preferGraphView.value = false
})

const hasSelectedInCollection = computed(() => Boolean(
  current.value && (!namespace.value || current.value.startsWith(namespace.value)),
))

const graphArmed = computed(() => graphEnabled.value && preferGraphView.value)

const viewMode = computed<CollectionListType>(() => {
  if (graphArmed.value && (hasSelectedInCollection.value || hasActiveQuery.value))
    return 'graph'
  return listType.value === 'list'
    ? 'list'
    : 'grid'
})

const effectiveDetailMode = computed(() => viewMode.value === 'graph'
  ? 'dock'
  : detailMode.value)

const graphSearchOnly = computed({
  get() {
    const raw = Array.isArray(route.query.searchOnly)
      ? route.query.searchOnly[0]
      : route.query.searchOnly
    return raw === '1' || raw === 'true'
  },
  set(value: boolean) {
    if (graphSearchOnly.value === value)
      return
    void replaceQuery({
      searchOnly: value ? '1' : '',
    })
  },
})

function bareIconName(fullId: string): string {
  const ns = namespace.value
  if (ns && fullId.startsWith(ns))
    return fullId.slice(ns.length)
  return fullId
}

function belongsToCollection(icon: string): boolean {
  return Boolean(icon && (!namespace.value || icon.startsWith(namespace.value)))
}

function selectIcon(nextIcon: string) {
  const normalized = nextIcon || ''
  const wasInGraph = viewMode.value === 'graph'
  const willBeInGraph = graphArmed.value && (belongsToCollection(normalized) || hasActiveQuery.value)
  const morphIcon = normalized || current.value
  const patch: Record<string, string> = {
    icon: normalized,
    similar: normalized
      ? (route.query.similar as string || '')
      : '',
  }
  if (willBeInGraph)
    patch.view = 'graph'
  else if (route.query.view === 'graph')
    patch.view = ''

  const apply = () => replaceQuery(patch)

  if (wasInGraph !== willBeInGraph) {
    void runGraphViewTransition({
      iconId: morphIcon
        ? bareIconName(morphIcon)
        : undefined,
      direction: willBeInGraph
        ? 'to-graph'
        : 'to-grid',
      update: apply,
    })
  }
  else {
    void apply()
  }
}

function exitGraph(iconId?: string) {
  const wasInGraph = viewMode.value === 'graph'
  const morphId = iconId
    ? bareIconName(iconId)
    : (current.value
        ? bareIconName(current.value)
        : undefined)

  // If a search is active, disable graph mode so "Back to grid" always returns to the grid;
  // otherwise clear selection so we return to the armed grid ready for the next click.
  const disableMode = !wasInGraph || hasActiveQuery.value || !current.value
  const patch: Record<string, string> = {
    view: '',
  }
  if (disableMode) {
    patch.searchOnly = ''
  }
  else {
    patch.icon = ''
    patch.similar = ''
  }

  const apply = async () => {
    if (disableMode)
      preferGraphView.value = false
    if (route.query.view || route.query.searchOnly || (!disableMode && route.query.icon))
      await replaceQuery(patch)
  }

  if (wasInGraph) {
    void runGraphViewTransition({
      iconId: morphId,
      direction: 'to-grid',
      update: apply,
    })
  }
  else {
    void apply()
  }
}

function setList(next: CollectionListType) {
  if (next === 'graph') {
    if (!graphEnabled.value)
      return
    const willEnterGraph = hasSelectedInCollection.value || hasActiveQuery.value
    const apply = async () => {
      preferGraphView.value = true
      if (willEnterGraph)
        await replaceQuery({ view: 'graph' })
    }
    if (willEnterGraph && viewMode.value !== 'graph') {
      void runGraphViewTransition({
        iconId: current.value
          ? bareIconName(current.value)
          : undefined,
        direction: 'to-graph',
        update: apply,
      })
    }
    else {
      void apply()
    }
    return
  }
  listType.value = next
  const wasInGraph = viewMode.value === 'graph'
  const apply = async () => {
    preferGraphView.value = false
    if (route.query.view || route.query.searchOnly) {
      await replaceQuery({
        view: '',
        searchOnly: '',
      })
    }
  }
  if (wasInGraph) {
    void runGraphViewTransition({
      iconId: current.value
        ? bareIconName(current.value)
        : undefined,
      direction: 'to-grid',
      update: apply,
    })
  }
  else {
    void apply()
  }
}

function toggleGraph() {
  if (viewMode.value === 'graph' || graphArmed.value) {
    setList(listType.value === 'list'
      ? 'list'
      : 'grid')
  }
  else {
    setList('graph')
  }
}

const canExploreCurrentInGraph = computed(() => {
  if (!experimentalGraphMode.value || !current.value || viewMode.value === 'graph')
    return false
  if (graphSupported.value && belongsToCollection(current.value))
    return true
  const prefix = current.value.split(':')[0]
  if (!prefix)
    return false
  const info = sortedCollectionsInfo.value.find(c => c.id === prefix)
  return isGraphViewSupported({
    isHome: false,
    collectionId: prefix,
    collectionCategory: info?.category,
  })
})

function exploreIconInGraph(icon: string) {
  if (!icon)
    return
  if (graphSupported.value && belongsToCollection(icon)) {
    const apply = async () => {
      preferGraphView.value = true
      await replaceQuery({
        view: 'graph',
        icon,
      })
    }
    void runGraphViewTransition({
      iconId: bareIconName(icon),
      direction: 'to-graph',
      update: apply,
    })
    return
  }
  const prefix = icon.split(':')[0]
  if (!prefix)
    return
  preferGraphView.value = true
  void router.push({
    path: `/collection/${prefix}`,
    query: cleanupQuery({
      view: 'graph',
      icon,
    }),
  })
}

const showCollections = computed(() => isHome.value && !hasSketch.value && viewMode.value !== 'graph')
const showIcons = computed(() => !isHome.value || hasSearchQuery.value || hasSketch.value)
const isDesktop = useMediaQuery('(min-width: 768px)')
const canWrapIcons = computed(() => showIcons.value && isDesktop.value && viewMode.value !== 'graph')
const sketchWrap = ref({ width: 0, height: 0 })
const iconsLoading = computed(() => Boolean(
  isHome.value
  && showIcons.value
  && sketchMatches.value === null
  && (hasEncodedSketch.value || collection.value?.id !== 'all' || loading.value),
))

// On `/`, lazy-load the full icon index only when the user searches, draws, or opens an icon
watch(
  [
    isHome,
    hasSearchQuery,
    hasSketch,
    current,
  ],
  ([home, searching, sketching, icon]) => {
    if (home && (searching || sketching || icon) && collection.value?.id !== 'all')
      void setCurrentCollection('all')
  },
  { immediate: true },
)

watch(namespace, () => {
  max.value = maxMap.get(namespace.value) || 200
})

// Reset the selected icon whenever search or sketch updates; when Graph mode is active and a query
// is present, Graph view stays visible showing the search matches.
watch([search, sketchMatches], ([nextSearch, nextSketch], [prevSearch, prevSketch]) => {
  if (nextSearch === prevSearch && nextSketch === prevSketch)
    return
  const nextActive = Boolean(nextSearch.trim() || nextSketch !== null)
  const prevActive = Boolean(prevSearch.trim() || prevSketch !== null)
  if (current.value) {
    selectIcon('')
    return
  }
  if (graphArmed.value && nextActive !== prevActive) {
    void runGraphViewTransition({
      direction: nextActive
        ? 'to-graph'
        : 'to-grid',
      update: () => replaceQuery({
        view: nextActive
          ? 'graph'
          : '',
      }),
    })
  }
})

function onCopy(status: boolean) {
  copied.value = status
  setTimeout(() => {
    copied.value = false
  }, 2000)
}

async function copyText(text?: string) {
  if (text) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    }
    catch {
    }
  }
  return false
}

async function onSelect(icon: string, event?: MouseEvent) {
  if (event?.shiftKey) {
    if (activeMode.value !== 'select')
      activeMode.value = 'select'
    if (current.value)
      current.value = ''
    toggleBag(icon)
    return
  }
  switch (activeMode.value) {
    case 'select':
      toggleBag(icon)
      break
    case 'copy':
      onCopy(await copyText(await getIconSnippet(collection.value
        ? [collection.value]
        : [], icon, 'id', true) || icon))
      break
    default:
      selectIcon(current.value === icon
        ? ''
        : icon)
      break
  }
}

function loadMore(step = 100) {
  max.value += step
  maxMap.set(namespace.value, max.value)
}

async function loadAll() {
  if (!namespace.value)
    return
  await cacheCollection(collection.value!.id)
  max.value = icons.value.length
  maxMap.set(namespace.value, max.value)
}

const isDetailDocked = computed(() => Boolean(current.value) && effectiveDetailMode.value === 'dock')

provide(IconSetKey, {
  icons,
  iconSource,
  max,
  namespace,
  search,
  current,
  collectionId: computed(() => id.value || ''),
  collectionCategories: computed(() => collection.value?.categories),
  viewMode,
  graphArmed,
  graphSearchOnly,
  detailDocked: isDetailDocked,
  sketchMatches,
  sketchQuery,
  sketchWrap,
  canWrapIcons,
  select: onSelect,
  selectIcon,
  exitGraph,
  loadMore,
})

function next(delta = 1) {
  const name = current.value.startsWith(namespace.value)
    ? current.value.slice(namespace.value.length)
    : current.value
  const index = icons.value.indexOf(name)
  if (index === -1)
    return
  const newOne = icons.value[index + delta]
  if (newOne)
    current.value = namespace.value + newOne
}

/** Packs or stores the whole set, with the progress on screen. */
async function run(task: CollectionTask) {
  const set = collection.value
  if (!set)
    return
  if (task === 'cache') {
    await cacheCollection(set.id)
    return
  }
  progressMessage.value = 'Downloading...'
  inProgress.value = true
  await nextTick()
  await downloadAndInstall(set.id)
  progressMessage.value = 'Packing up...'
  await nextTick()
  const ids = set.icons.map(i => `${set.id}:${i}`)
  if (task === 'iconfont')
    await PackIconFont([set], ids, { fontName: set.name, fileName: set.id })
  else if (task === 'svgs')
    await PackSvgZip([set], ids, set.id)
  else
    await PackJsonZip([set], ids, set.id)
  inProgress.value = false
}

function isTyping(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))
}

// `+` and `-` resize the icons, unless the user types in a field
onKeyStroke(['+', '=', '-'], (e) => {
  if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey || (current.value && detailMode.value === 'modal'))
    return
  e.preventDefault()
  iconSize.value = clampIconSize(iconSize.value + (e.key === '-'
    ? -ICON_SIZE_STEP
    : ICON_SIZE_STEP))
})

const drawerSide = computed<'left' | 'right'>(() => (isDetailDocked.value && detailDirection.value === 'left')
  ? 'right'
  : 'left')
const detailLayoutClass = computed(() => {
  if (!isDetailDocked.value || detailDirection.value === 'bottom')
    return 'flex-col'
  return detailDirection.value === 'left'
    ? 'flex-col lg:flex-row-reverse'
    : 'flex-col lg:flex-row'
})

const view = computed((): CollectionView | null => {
  if (isHome.value) {
    return {
      id: 'home',
      name: 'Icônes',
      special: true,
      categories: [],
      variants: [],
    }
  }
  const set = collection.value
  if (!set)
    return null
  const links = isSpecial.value
    ? {}
    : resolveCollectionLinks(set)

  const rawCategories = set.categories ?? {}
  const rawVariants = set.variants ?? {}
  const isAll = set.id === 'all'
  const isFavorited = set.id === 'favorited'

  let categories: FilterOption[]
  let variants: FilterOption[]

  if (isAll) {
    const active = enabledCollections.value
    categories = Object.entries(rawCategories).map(([name, list]) => ({
      name,
      icon: pickAllCategoryPreviewIcon(name, active, list),
    }))
    variants = Object.entries(rawVariants).map(([name, list]) => ({
      name,
      icon: pickAllVariantPreviewIcon(name, active, list),
    }))
  }
  else if (isFavorited) {
    const active = enabledCollections.value
    categories = Object.entries(rawCategories).map(([name, list]) => {
      const matched = active.find(c => c.name === name)
      const sample = matched?.sampleIcons?.[0] || matched?.samples?.[0]
      return {
        name,
        icon: (matched && sample)
          ? `${matched.id}:${sample}`
          : pickCategoryPreviewIcon(name, list, ''),
      }
    })
    variants = Object.entries(rawVariants).map(([name, list]) => ({
      name,
      icon: pickAllVariantPreviewIcon(name, active, list),
    }))
  }
  else {
    const prefix = isSpecial.value
      ? ''
      : `${set.id}:`
    categories = Object.keys(rawCategories)
      .sort()
      .map(name => ({
        name,
        icon: pickCategoryPreviewIcon(name, rawCategories[name] || [], prefix),
      }))
    const variantIcons = pickVariantPreviewIcons(set, rawVariants)
    variants = Object.keys(rawVariants)
      .sort()
      .map(name => ({
        name,
        icon: variantIcons[name],
      }))
  }

  return {
    id: set.id,
    name: set.name,
    special: isSpecial.value,
    hidden: set.hidden,
    url: links.website,
    github: links.github,
    npm: isSpecial.value
      ? undefined
      : `https://npmx.dev/package/@iconify-json/${set.id}`,
    author: set.author?.name,
    license: set.license && {
      title: set.license.title,
      url: resolveLicenseUrl(set.license),
    },
    categories,
    variants,
  }
})

const favoritedEnabledIds = computed(() =>
  enabledCollections.value
    .filter(c => isFavoritedCollection(c.id))
    .map(c => c.id),
)

const isCurrentCached = computed(() => {
  if (isHome.value || !id.value)
    return false
  if (id.value === 'favorited')
    return favoritedEnabledIds.value.length > 0 && favoritedEnabledIds.value.every(cid => isInstalled(cid))
  return isInstalled(id.value)
})

const options = computed(() => ({
  collection: view.value,
  loading: !isHome.value && (!collection.value || loading.value),
  search: search.value,
  categories: categories.value,
  variants: variants.value,
  total: icons.value.length,
  shown: Math.min(max.value, icons.value.length),
  cached: isCurrentCached.value,
  busy: inProgress.value,
  favorite: Boolean(!isHome.value && id.value && isFavoritedCollection(id.value)),
  dark: isDark.value,
  canToggleDark: canToggleDark.value,
  size: iconSize.value,
  sizeMin: ICON_SIZE_MIN,
  sizeMax: ICON_SIZE_MAX,
  sizeStep: ICON_SIZE_STEP,
  list: viewMode.value,
  graphEnabled: graphEnabled.value,
  graphActive: graphArmed.value || viewMode.value === 'graph',
  mode: activeMode.value,
  drawerCollapsed: isDrawerCollapsed.value,
  drawerWidth: drawerWidth.value,
  drawerSide: drawerSide.value,
  detailDocked: isDetailDocked.value,
  bag: bags.value.length,
  copied: copied.value,
  drawOpen: drawOpen.value,
  isHome: isHome.value,
  showCollections: showCollections.value,
  showIcons: showIcons.value,
  iconsLoading: iconsLoading.value,
  setSearch: (value: string) => search.value = value,
  setCategories: (value: string[]) => categories.value = value,
  setVariants: (value: string[]) => variants.value = value,
  setSize: (size: number) => iconSize.value = clampIconSize(size),
  setList,
  setMode: (mode: ActiveMode) => activeMode.value = mode,
  run,
  loadMore,
  loadAll,
  toggleFavorite: () => id.value && toggleFavoriteCollection(id.value),
  toggleDark,
  toggleDrawer: () => isDrawerCollapsed.value = !isDrawerCollapsed.value,
  setDrawerWidth: (width: number) => drawerWidth.value = width,
  openBag: () => showBag.value = true,
  toggleDraw: (open?: boolean) => {
    drawOpen.value = open ?? !drawOpen.value
  },
  toggleGraph,
}))

const favoritedSetCount = computed(() => favoritedEnabledIds.value.length)

const drawerItems = computed((): DrawerItem[] => {
  const sets = categorySearch.value
    ? filteredCollections.value
    : sortedCollectionsInfo.value
  const items = sets.map(set => ({
    id: set.id,
    name: set.name,
    special: false,
    hidden: set.hidden,
    graphDisabled: !isGraphViewSupported({ collectionId: set.id, collectionCategory: set.category }),
    count: set.total ?? 0,
  }))
  if (categorySearch.value)
    return items
  return [
    {
      id: 'all',
      name: 'All',
      special: true,
      graphDisabled: true,
      count: items.length,
    },
    {
      id: 'favorited',
      name: 'Favorited',
      special: true,
      count: favoritedSetCount.value,
    },
    {
      id: 'recent',
      name: 'Recent',
      special: true,
      count: recentIconCount.value,
    },
    ...items,
  ]
})

const drawerHydrated = ref(false)
let drawerHydrateFrame: number | undefined

watch([isDrawerCollapsed, isDesktop], ([collapsed, desktop]) => {
  if (drawerHydrateFrame !== undefined) {
    cancelAnimationFrame(drawerHydrateFrame)
    drawerHydrateFrame = undefined
  }
  if (!collapsed && desktop && !drawerHydrated.value) {
    drawerHydrateFrame = requestAnimationFrame(() => {
      drawerHydrateFrame = requestAnimationFrame(() => {
        drawerHydrateFrame = undefined
        drawerHydrated.value = true
      })
    })
  }
}, { immediate: true })

const layoutRef = ref<HTMLElement>()
let topBarObserver: ResizeObserver | undefined

function syncTopBarHeight() {
  const root = layoutRef.value
  if (!root)
    return
  const main = root.querySelector<HTMLElement>('[data-slot="collection-main"]')
  const topBar = root.querySelector<HTMLElement>('[data-slot="collection-top-bar"]')
  const topMain = root.querySelector<HTMLElement>('[data-slot="collection-top-main"]')
  if (!main || !topMain)
    return
  const target = (topBar && getComputedStyle(topBar).flexDirection === 'column')
    ? topBar
    : topMain
  const height = Math.ceil(target.getBoundingClientRect().height)
  if (height > 0)
    main.style.setProperty('--top-bar-height', `${height}px`)
}

function observeTopBar() {
  topBarObserver?.disconnect()
  if (typeof ResizeObserver === 'undefined')
    return
  const topBar = layoutRef.value?.querySelector<HTMLElement>('[data-slot="collection-top-bar"]')
  const topMain = layoutRef.value?.querySelector<HTMLElement>('[data-slot="collection-top-main"]')
  if (!topMain)
    return
  syncTopBarHeight()
  topBarObserver = new ResizeObserver(syncTopBarHeight)
  topBarObserver.observe(topMain)
  if (topBar)
    topBarObserver.observe(topBar)
}

onMounted(observeTopBar)
watch(
  [
    isHome,
    isDesktop,
    loading,
    view,
    drawOpen,
  ],
  () => {
    nextTick(observeTopBar)
  },
)

onBeforeUnmount(() => {
  if (drawerHydrateFrame !== undefined)
    cancelAnimationFrame(drawerHydrateFrame)
  topBarObserver?.disconnect()
})

const visibleDrawerItems = computed((): DrawerItem[] => {
  if (isDrawerCollapsed.value || !isDesktop.value)
    return []
  const items = drawerItems.value
  if (drawerHydrated.value || categorySearch.value || items.length <= 30)
    return items
  return items.slice(0, 30)
})

const drawerOptions = computed(() => ({
  items: visibleDrawerItems.value,
  current: isHome.value
    ? ''
    : route.path.split('/').slice(-1)[0],
  isHome: isHome.value,
  search: categorySearch.value,
  favorites: favoritedCollectionIds.value,
  query: (route.query.s as string) || '',
  draw: drawOpen.value
    ? (sketchQuery.value || true)
    : false,
  view: (graphEnabled.value && (viewMode.value === 'graph' || preferGraphView.value))
    ? 'graph'
    : '',
  home: () => router.replace('/'),
  setSearch: (value: string) => categorySearch.value = value,
  toggleFavorite: toggleFavoriteCollection,
}))
</script>

<template>
  <!-- One instance of each, for the page, the sidebar and the search in the navigation bar -->
  <Scope :of="collectionPrimitive" :options="options">
    <Scope :of="drawer" :options="drawerOptions">
      <WithNavbar>
        <div
          ref="layoutRef"
          class="flex-auto flex min-h-0 min-w-0 md:of-hidden"
          :class="detailLayoutClass"
        >
          <View :of="collectionView" />
          <IconDetail
            :icon="current"
            :mode="effectiveDetailMode"
            :disable-arrow-nav="viewMode === 'graph'"
            :show-collection="isSpecial || (current !== '' && current.split(':')[0] !== id)"
            :can-explore-graph="canExploreCurrentInGraph"
            @close="selectIcon('')"
            @copy="onCopy"
            @next="next(1)"
            @prev="next(-1)"
            @select="selectIcon"
            @explore-graph="exploreIconInGraph"
          />
        </div>
        <Bag :open="showBag" @close="showBag = false" @select="onSelect" />
        <HelpPage :open="showHelp" @close="showHelp = false" />
      </WithNavbar>
    </Scope>
  </Scope>
</template>
