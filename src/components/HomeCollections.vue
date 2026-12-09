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

const matchedCollections = ref(enabledCollections.value)

const fzf = computed(() => new AsyncFzf(enabledCollections.value, {
  casing: 'case-insensitive',
  fuzzy: 'v1',
  selector: v => `${v.name} ${v.id} ${v.category ?? ''} ${v.author?.name ?? ''}`,
}))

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

const sections = computed<HomeSection[]>(() => {
  if (search.value.trim()) {
    return matchedCollections.value.length > 0
      ? [
          { name: 'Result', type: 'result', collections: matchedCollections.value },
        ]
      : []
  }
  return [
    { name: 'Favorites', type: 'favorite', collections: favoritedList.value },
    { name: 'Recent', type: 'recent', collections: recentList.value },
    ...categories.map(category => ({
      name: category,
      type: 'normal' as const,
      collections: enabledCollections.value.filter(collection => collection.category === category),
    })),
  ]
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
