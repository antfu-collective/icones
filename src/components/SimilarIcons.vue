<script setup lang="ts">
import type { SimilarScope } from '../sekiso/behavior/detail'
import type { SketchLoadProgress } from '../utils/sketch-search'
import { DetailSelectKey } from '../hooks'
import { favoritedCollectionIds, savedLicenseIds, sketchAlgorithm } from '../store'
import { findSimilarIcons } from '../utils/sketch-search'

const props = defineProps<{
  icon: string
  scope: SimilarScope
}>()

const selectIcon = inject(DetailSelectKey)

const matches = shallowRef<string[]>([])
const loading = ref(false)
const progress = ref<SketchLoadProgress | null>(null)
let controller: AbortController | null = null

const prefix = computed(() => props.icon.split(':')[0] || '')

const displayIcons = computed(() => {
  if (props.scope === 'collection') {
    const p = `${prefix.value}:`
    return matches.value.map(id => id.startsWith(p)
      ? id.slice(p.length)
      : id)
  }
  return matches.value
})

const namespace = computed(() => props.scope === 'collection' && prefix.value
  ? `${prefix.value}:`
  : '')

const statusText = computed(() => {
  if (props.scope === 'favorites' && favoritedCollectionIds.value.length === 0)
    return 'No favorited collections yet.'
  if (loading.value && progress.value && progress.value.source === 'progressive')
    return `Searching ${progress.value.doneSets}/${progress.value.totalSets} sets…`
  if (loading.value)
    return 'Finding similar icons…'
  if (!matches.value.length)
    return 'No similar icons found.'
  return ''
})

async function run() {
  controller?.abort()
  controller = new AbortController()
  const signal = controller.signal

  if (!props.icon) {
    matches.value = []
    loading.value = false
    progress.value = null
    return
  }

  if (props.scope === 'favorites' && favoritedCollectionIds.value.length === 0) {
    matches.value = []
    loading.value = false
    progress.value = null
    return
  }

  loading.value = true
  progress.value = null
  matches.value = []

  try {
    const result = await findSimilarIcons(props.icon, props.scope, sketchAlgorithm.value, {
      limit: 24,
      favoriteIds: favoritedCollectionIds.value,
      signal,
      onUpdate: (found, p) => {
        if (signal.aborted)
          return
        matches.value = found.map(m => m.id)
        progress.value = p
      },
    })
    if (!signal.aborted)
      matches.value = result.map(m => m.id)
  }
  catch {
    // Ignore aborted or failed fetches
  }
  finally {
    if (!signal.aborted)
      loading.value = false
  }
}

watch([
  () => props.icon,
  () => props.scope,
  sketchAlgorithm,
  favoritedCollectionIds,
  () => props.scope === 'collection'
    ? null
    : savedLicenseIds.value,
], () => {
  void run()
}, { immediate: true })

onUnmounted(() => {
  controller?.abort()
})

function onSelect(id: string) {
  selectIcon?.(id)
}
</script>

<template>
  <div class="similar-icons">
    <Icons
      v-if="displayIcons.length > 0"
      class="similar-grid"
      :icons="displayIcons"
      :namespace="namespace"
      size="2xl"
      spacing="m-1.5"
      @select="onSelect"
    />
    <p v-if="statusText" class="similar-status" aria-live="polite">
      {{ statusText }}
    </p>
  </div>
</template>

<style scoped>
.similar-icons {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.similar-grid {
  justify-content: flex-start;
}

.similar-status {
  margin: 0;
  color: var(--k-muted);
  font-size: 0.75rem;
}
</style>
