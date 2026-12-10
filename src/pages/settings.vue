<script setup lang="ts">
import type { SketchAlgorithm } from 'sketch-svg-match'
import type { SettingsCategory, SettingsTheme } from '../sekiso/behavior/settings'
import { View } from '@sekiso/vue'
import { categories, collections, isInstalled } from '../data'
import { themeOrder, themes } from '../sekiso/app'
import { settingsView } from '../sekiso/views/settings'
import {
  isExcludedByLicense,
  isExcludedCategory,
  isExcludedCollection,
  isFavoritedCollection,
  savedLicenseIds,
  sketchAlgorithm,
  themeName,
  toggleExcludedCategory,
  toggleExcludedCollection,
  toggleFavoriteCollection,
  useCollectionIcons,
} from '../store'
import { getCollectionLicenseId } from '../utils/collection-license'

const SKETCH_ALGORITHMS: readonly SketchAlgorithm[] = [
  'hybrid',
  'hog',
  'distance-grid',
  'dhash',
]

/** A few colors of each theme, to preview it by */
const themeChoices: SettingsTheme[] = themeOrder.map(name => ({
  name,
  swatches: ['surface', 'fg', 'accent', 'star'].map(token => themes[name]!.tokens[token]!),
}))

const licenses = Array.from(new Set(collections.map(c => getCollectionLicenseId(c.license)))).sort()

const settingsCategories = computed<SettingsCategory[]>(() => categories.map(category => ({
  name: category,
  hidden: Boolean(isExcludedCategory(category)),
  collections: collections
    .filter(collection => collection.category === category && !isExcludedByLicense(collection))
    .map(collection => ({
      id: collection.id,
      name: collection.name,
      favorite: isFavoritedCollection(collection.id),
      excluded: isExcludedCollection(collection),
      cached: isInstalled(collection.id),
    })),
})).filter(category => category.collections.length > 0))

function toggleLicense(id: string) {
  const selected = new Set(savedLicenseIds.value ?? licenses)
  if (!selected.delete(id))
    selected.add(id)
  savedLicenseIds.value = licenses.every(license => selected.has(license))
    ? null
    : [...selected].sort()
}

const options = computed(() => ({
  theme: themeName.value,
  themes: themeChoices,
  collectionIcons: useCollectionIcons.value,
  licenses,
  selectedLicenses: savedLicenseIds.value ?? licenses,
  categories: settingsCategories.value,
  sketchAlgorithm: sketchAlgorithm.value,
  sketchAlgorithms: SKETCH_ALGORITHMS,
  setTheme: (name: string) => themeName.value = name,
  setSketchAlgorithm: (algo: string) => sketchAlgorithm.value = algo as SketchAlgorithm,
  toggleCollectionIcons: () => useCollectionIcons.value = !useCollectionIcons.value,
  toggleLicense,
  selectAllLicenses: () => savedLicenseIds.value = null,
  clearLicenses: () => savedLicenseIds.value = [],
  toggleCategory: toggleExcludedCategory,
  toggleFavorite: toggleFavoriteCollection,
  toggleCollection: toggleExcludedCollection,
}))
</script>

<template>
  <WithNavbar>
    <View :of="settingsView" :options="options" />
  </WithNavbar>
</template>
