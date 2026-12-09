<script setup lang="ts">
import type { HomeSection } from '../sekiso/behavior/home'
import { View } from '@sekiso/vue'
import { AsyncFzf } from 'fzf'
import { categories, enabledCollections } from '../data'
import { IconSetKey } from '../hooks'
import { homeCollectionsView } from '../sekiso/views/home'
import {
  favoritedCollectionIds,
  recentCollectionIds,
  removeRecentCollection,
  toggleFavoriteCollection,
} from '../store'

const { search } = inject(IconSetKey)!

const matchedCollections = shallowRef(enabledCollections.value)

const fzf = computed(() => markRaw(new AsyncFzf(enabledCollections.value, {
  casing: 'case-insensitive',
  fuzzy: 'v1',
  selector: v => `${v.name} ${v.id} ${v.category ?? ''} ${v.author?.name ?? ''}`,
})))

let searchId = 0
watch([search, enabledCollections], ([query]) => {
  const id = ++searchId
  const q = query.trim()
  if (!q) {
    matchedCollections.value = enabledCollections.value
    return
  }
  fzf.value.find(q).then((result) => {
    if (id === searchId)
      matchedCollections.value = result.map(item => item.item)
  }).catch(() => {
    // Search was canceled
  })
}, { immediate: true })

const favoritedList = computed(() => {
  const index = new Map(favoritedCollectionIds.value.map((id, i) => [id, i]))
  return enabledCollections.value
    .filter(c => index.has(c.id))
    .sort((a, b) => index.get(b.id)! - index.get(a.id)!)
})

const recentList = computed(() => {
  const index = new Map(recentCollectionIds.value.map((id, i) => [id, i]))
  return enabledCollections.value
    .filter(c => index.has(c.id))
    .sort((a, b) => index.get(b.id)! - index.get(a.id)!)
})

const collectionsByCategory = computed(() => {
  const map = new Map<string, typeof enabledCollections.value>()
  for (const collection of enabledCollections.value) {
    if (!collection.category)
      continue
    let list = map.get(collection.category)
    if (!list) {
      list = []
      map.set(collection.category, list)
    }
    list.push(collection)
  }
  return map
})

const hydratedAllSections = ref(false)
let hydrateFrame: number | undefined

onMounted(() => {
  hydrateFrame = requestAnimationFrame(() => {
    hydrateFrame = requestAnimationFrame(() => {
      hydrateFrame = undefined
      hydratedAllSections.value = true
    })
  })
})

onBeforeUnmount(() => {
  if (hydrateFrame !== undefined)
    cancelAnimationFrame(hydrateFrame)
})

const sections = computed<HomeSection[]>(() => {
  if (search.value.trim()) {
    return matchedCollections.value.length > 0
      ? [
          { name: 'Result', type: 'result', collections: matchedCollections.value },
        ]
      : []
  }
  const byCategory = collectionsByCategory.value
  const all: HomeSection[] = [
    { name: 'Favorites', type: 'favorite', collections: favoritedList.value },
    { name: 'Recent', type: 'recent', collections: recentList.value },
    ...categories.map(category => ({
      name: category,
      type: 'normal' as const,
      collections: byCategory.get(category) ?? [],
    })),
  ]
  if (hydratedAllSections.value)
    return all
  // On initial mount, render enough non-empty sections to fill the viewport immediately,
  // then hydrate the remaining offscreen sections after first paint.
  const initial: HomeSection[] = []
  let cardCount = 0
  for (const section of all) {
    if (!section.collections.length)
      continue
    initial.push(section)
    cardCount += section.collections.length
    if (cardCount >= 24)
      break
  }
  return initial
})

const options = computed(() => ({
  search: search.value,
  sections: sections.value,
  favorites: favoritedCollectionIds.value,
  mac: false,
  toggleFavorite: toggleFavoriteCollection,
  removeRecent: removeRecentCollection,
}))
</script>

<template>
  <View v-if="sections.length > 0" :of="homeCollectionsView" :options="options" />
</template>
