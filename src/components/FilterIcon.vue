<script setup lang="ts">
// A small preview icon inside a category or variant filter pill, for the `filter-icon` outlet of `collectionView`
defineProps<{ icon: string }>()
</script>

<template>
  <Icon :key="icon" :icon="icon" outer-class="filter-pill-icon" aria-hidden="true" />
</template>

<style>
/* Scale wide icons (like logos or flags) down so they stay compact inside pills */
.filter-pill-icon {
  font-size: min(1em, 1.5em / var(--icon-ratio, 1));
  flex: none;
}
</style>
