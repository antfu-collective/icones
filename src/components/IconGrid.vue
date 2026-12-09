<script setup lang="ts">
// The icons of the icon set's page, for the `icons` outlet of `collectionView`
import type { SketchIndex } from '../sketch-match'
import { IconSetKey } from '../hooks'
import { matchById } from '../sketch-match'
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
const relatedIcons = ref<string[]>([])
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

// The sentinel can stay near after a load, when the icons are small.
// The observer does not fire again in that case, so measure after the render.
watch([
  nearEnd,
  max,
  () => icons.value.length,
], async () => {
  if (!nearEnd.value)
    return
  await nextTick()
  if (icons.value.length > max.value && isSentinelNear())
    loadMore()
})
</script>

<template>
  <Icons
    :key="namespace"
    :icons="icons.slice(0, max)"
    :selected="bags"
    :current="current"
    :related="relatedIcons"
    :style="{ fontSize: `${iconSize}px` }"
    :display="listType"
    :search="search"
    :namespace="namespace"
    :toggle="activeMode === 'select'"
    :wrap-spacer="sketchWrap"
    @select="select"
    @hover="onHover"
  />
  <div ref="sentinel" />
</template>
