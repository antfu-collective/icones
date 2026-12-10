<script setup lang="ts">
// The icons of the icon set's page, for the `icons` outlet of `collectionView`
import type { SketchIndex } from 'sketch-svg-match'
import { matchById } from 'sketch-svg-match'
import { IconSetKey } from '../hooks'
import { activeMode, bags, iconSize, listType, sketchAlgorithm } from '../store'
import { getCollectionSketchIndex } from '../utils/sketch-search'

const RELATED_LIMIT = 12
const RELATED_MIN_SCORE = 0.65
const HOVER_LOAD_DELAY = 120

const { icons, max, namespace, search, current, sketchWrap, select, loadMore } = inject(IconSetKey)!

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
  if (!icon || !singleCollectionId.value)
    return null
  return icon.startsWith(namespace.value)
    ? icon.slice(namespace.value.length)
    : null
})

const hoveredIcon = ref<string | null>(null)
const focusIcon = computed(() => hoveredIcon.value ?? selectedIconName.value)
const relatedIcons = shallowRef<string[]>([])
const collectionIndex = shallowRef<SketchIndex | null>(null)
const relatedCache = new Map<string, string[]>()
let hoverTimer: ReturnType<typeof setTimeout> | undefined
let loadSeq = 0

function computeRelated(iconName: string, index: SketchIndex): string[] {
  const key = `${singleCollectionId.value}:${sketchAlgorithm.value}:${iconName}`
  const cached = relatedCache.get(key)
  if (cached)
    return cached
  const ids = matchById(index, iconName, {
    limit: RELATED_LIMIT,
    minScore: RELATED_MIN_SCORE,
  }).map(m => m.id)
  relatedCache.set(key, ids)
  return ids
}

function resolveRelated(iconName: string | null, immediate: boolean) {
  clearTimeout(hoverTimer)

  const colId = singleCollectionId.value
  if (!iconName || !colId) {
    if (relatedIcons.value.length)
      relatedIcons.value = []
    return
  }

  // Fast path: index is already ready in memory -> highlight immediately
  if (collectionIndex.value) {
    relatedIcons.value = computeRelated(iconName, collectionIndex.value)
    return
  }

  const load = async (seq: number) => {
    try {
      const idx = await getCollectionSketchIndex(colId, sketchAlgorithm.value, false)
      if (seq !== loadSeq || singleCollectionId.value !== colId)
        return
      collectionIndex.value = idx
      if (focusIcon.value === iconName)
        relatedIcons.value = computeRelated(iconName, idx)
    }
    catch {
      // Ignore fetch/index failures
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

watch(focusIcon, (iconName) => {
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
  if (selectedIconName.value)
    resolveRelated(selectedIconName.value, true)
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
  if (!sentinel.value || icons.value.length <= max.value)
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
  <Icons
    :key="namespace"
    :icons="icons"
    :limit="max"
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
