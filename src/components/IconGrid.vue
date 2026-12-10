<script setup lang="ts">
// The icons of the icon set's page, for the `icons` outlet of `collectionView`
import type { SketchIndex } from 'sketch-svg-match'
import { IconSetKey } from '../hooks'
import { activeMode, bags, iconSize, listType, sketchAlgorithm } from '../store'
import {
  ensureAliasIndex,
  findRelatedIconsInIndex,
  getCachedAliasIndex,
  matchRelatedByName,
} from '../utils/related-icons'
import { getCollectionSketchIndex } from '../utils/sketch-search'

const RELATED_LIMIT = 20
const RELATED_MIN_VISUAL_SCORE = 0.65
const HOVER_LOAD_DELAY = 120
const MULTI_COLLECTION_NAME_POOL_LIMIT = 2000

const {
  icons,
  searchGroups,
  searchScores,
  max,
  namespace,
  search,
  current,
  viewMode,
  sketchWrap,
  select,
  loadMore,
} = inject(IconSetKey)!

const isGraphView = computed(() => viewMode.value === 'graph')
const isGrouped = computed(() => searchGroups.value !== null)

const sentinel = ref<HTMLElement>()
// On mobile the document scrolls, not the icon list (see App.vue)
const isMobile = useMediaQuery('(max-width: 767.9px)')
const scroller = computed(() => sentinel.value?.closest<HTMLElement>('[data-slot="collection-scroller"]') ?? undefined)
const scrollRoot = computed(() => isMobile.value ? undefined : scroller.value)

const singleCollectionId = computed(() => namespace.value.endsWith(':')
  ? namespace.value.slice(0, -1)
  : '')

const selectedIconName = computed(() => {
  const icon = current.value
  if (!icon)
    return null
  if (!singleCollectionId.value)
    return icon
  return icon.startsWith(namespace.value)
    ? icon.slice(namespace.value.length)
    : null
})

const hoveredIcon = ref<string | null>(null)
const focusIcon = computed(() => hoveredIcon.value ?? selectedIconName.value)
const relatedIcons = shallowRef<string[]>([])
const collectionIndex = shallowRef<SketchIndex | null>(null)
const relatedCache = new Map<string, string[]>()
let cachedFilterIconsRef: readonly string[] | null = null
let cachedFilterSet: ReadonlySet<string> | undefined
let hoverTimer: ReturnType<typeof setTimeout> | undefined
let loadSeq = 0

function getVisibleFilterIds(index: SketchIndex): ReadonlySet<string> | undefined {
  const list = icons.value
  if (list.length >= index.ids.length)
    return undefined
  if (cachedFilterIconsRef !== list) {
    cachedFilterIconsRef = list
    cachedFilterSet = new Set(list)
  }
  return cachedFilterSet
}

function computeRelated(iconName: string, index: SketchIndex): string[] {
  const filterIds = getVisibleFilterIds(index)
  const hasAliases = getCachedAliasIndex() !== null
    ? 1
    : 0
  const key = `${singleCollectionId.value}:${sketchAlgorithm.value}:${hasAliases}:${filterIds ? 1 : 0}:${iconName}`
  const cached = relatedCache.get(key)
  if (cached)
    return cached
  const ids = findRelatedIconsInIndex(index, iconName, {
    limit: RELATED_LIMIT,
    minVisualScore: RELATED_MIN_VISUAL_SCORE,
    filterIds,
  }).map(m => m.id)
  relatedCache.set(key, ids)
  return ids
}

function computeNameOnlyRelated(iconName: string): string[] {
  const list = icons.value
  if (!list.length)
    return []
  const pool = singleCollectionId.value
    ? list
    : list.slice(0, Math.min(max.value, MULTI_COLLECTION_NAME_POOL_LIMIT))
  return matchRelatedByName(pool, iconName, {
    limit: RELATED_LIMIT,
  }).map(m => m.id)
}

function refreshWithAliases(iconName: string, colId: string, seq: number) {
  if (getCachedAliasIndex())
    return
  void ensureAliasIndex().then((aliasIdx) => {
    if (!aliasIdx || seq !== loadSeq || singleCollectionId.value !== colId || focusIcon.value !== iconName)
      return
    relatedCache.clear()
    relatedIcons.value = collectionIndex.value && colId
      ? computeRelated(iconName, collectionIndex.value)
      : computeNameOnlyRelated(iconName)
  })
}

function resolveRelated(iconName: string | null, immediate: boolean) {
  clearTimeout(hoverTimer)

  if (!iconName) {
    if (relatedIcons.value.length)
      relatedIcons.value = []
    return
  }

  const colId = singleCollectionId.value
  if (!colId) {
    relatedIcons.value = computeNameOnlyRelated(iconName)
    refreshWithAliases(iconName, colId, loadSeq)
    return
  }

  // Fast path: index is already ready in memory -> highlight immediately
  if (collectionIndex.value) {
    relatedIcons.value = computeRelated(iconName, collectionIndex.value)
    refreshWithAliases(iconName, colId, loadSeq)
    return
  }

  const load = async (seq: number) => {
    if (focusIcon.value === iconName && !collectionIndex.value)
      relatedIcons.value = computeNameOnlyRelated(iconName)

    try {
      const [idx] = await Promise.all([
        getCollectionSketchIndex(colId, sketchAlgorithm.value, false),
        ensureAliasIndex(),
      ])
      if (seq !== loadSeq || singleCollectionId.value !== colId)
        return
      collectionIndex.value = idx
      if (focusIcon.value === iconName)
        relatedIcons.value = computeRelated(iconName, idx)
    }
    catch {
      // Ignore fetch/index failures; name-only highlights remain active
    }
  }

  const seq = ++loadSeq
  if (immediate) {
    void load(seq)
    return
  }

  // Defer index loading briefly so sweeping across the grid does not trigger work
  hoverTimer = setTimeout(() => {
    void load(seq)
  }, HOVER_LOAD_DELAY)
}

function onHover(iconName: string | null) {
  hoveredIcon.value = iconName
}

watch([focusIcon, isGraphView], ([iconName, inGraph]) => {
  if (inGraph)
    return
  const immediate = iconName !== null && iconName === selectedIconName.value
  resolveRelated(iconName, immediate)
}, { immediate: true })

watch([singleCollectionId, sketchAlgorithm], () => {
  clearTimeout(hoverTimer)
  loadSeq++
  hoveredIcon.value = null
  relatedIcons.value = []
  collectionIndex.value = null
  relatedCache.clear()
  cachedFilterIconsRef = null
  cachedFilterSet = undefined
  if (selectedIconName.value)
    resolveRelated(selectedIconName.value, true)
})

watch(icons, () => {
  relatedCache.clear()
  cachedFilterIconsRef = null
  cachedFilterSet = undefined
  if (focusIcon.value)
    resolveRelated(focusIcon.value, focusIcon.value === selectedIconName.value)
})

watch(namespace, () => {
  (scrollRoot.value ?? window).scrollTo({ top: 0 })
})

onUnmounted(() => {
  clearTimeout(hoverTimer)
})

// Load more icons when the end of the list comes near
const LOAD_MARGIN = 600
const nearEnd = ref(false)
useIntersectionObserver(sentinel, ([entry]) => {
  nearEnd.value = entry?.isIntersecting ?? false
}, { root: scrollRoot, rootMargin: `0px 0px ${LOAD_MARGIN}px 0px` })

function isSentinelNear() {
  if (!sentinel.value)
    return false
  const bottom = scrollRoot.value?.getBoundingClientRect().bottom ?? window.innerHeight
  return sentinel.value.getBoundingClientRect().top < bottom + LOAD_MARGIN
}

// Expand `max` in one batch to fill the viewport + margin instead of cascading +100 renders
function ensureFilled() {
  if (isGrouped.value || !sentinel.value || icons.value.length <= max.value)
    return
  const rootRect = scrollRoot.value?.getBoundingClientRect()
  const bottom = rootRect?.bottom ?? window.innerHeight
  const gap = bottom + LOAD_MARGIN - sentinel.value.getBoundingClientRect().top
  if (gap <= 0)
    return
  const rowH = Math.max(iconSize.value, 20) + 16
  const width = rootRect?.width ?? window.innerWidth
  const approxCols = listType.value === 'list'
    ? Math.max(1, Math.floor(width / 220))
    : Math.max(1, Math.floor(width / (iconSize.value + 16)))
  const neededRows = Math.ceil(gap / rowH) + 2
  const neededIcons = Math.max(100, neededRows * approxCols)
  loadMore(neededIcons)
}

watch([
  nearEnd,
  max,
  () => icons.value.length,
], async () => {
  if (!nearEnd.value)
    return
  await nextTick()
  if (icons.value.length > max.value && isSentinelNear())
    ensureFilled()
})
</script>

<template>
  <IconFisheyeGraph v-if="isGraphView" />
  <template v-else>
    <Icons
      :key="namespace"
      :icons="icons"
      :groups="searchGroups"
      :scores="searchScores"
      :limit="isGrouped ? undefined : max"
      :selected="bags"
      :current="current"
      :related="relatedIcons"
      :icon-size="iconSize"
      :style="{ fontSize: `${iconSize}px` }"
      :display="listType"
      :search="search"
      :namespace="namespace"
      :toggle="activeMode === 'select'"
      :wrap-spacer="sketchWrap"
      virtual
      @select="select"
      @hover="onHover"
    />
    <div ref="sentinel" />
  </template>
</template>
