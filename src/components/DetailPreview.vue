<script setup lang="ts">
// The large preview of the icon dialog, for the `preview` outlet of `detailView`
defineProps<{ icon: string }>()
</script>

<template>
  <Icon :key="icon" outer-class="icon-preview" :icon="icon" />
</template>

<style>
/* Scale wide icons (like logos) down so the preview fits its container */
.icon-preview {
  font-size: min(4.5rem, calc((100vw - 3rem) / var(--icon-ratio, 1)));
}

@media (min-width: 768px) {
  .icon-preview {
    font-size: min(6rem, calc(36vw / var(--icon-ratio, 1)));
  }
}

@supports (font-size: 1cqi) {
  @container detail-panel (min-width: 1px) {
    .icon-preview {
      font-size: min(clamp(4rem, 14cqi, 6rem), calc((100cqi - 3rem) / var(--icon-ratio, 1)));
    }
  }
}
</style>
