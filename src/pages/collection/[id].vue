<script setup lang='ts'>
import { specialTabs } from '../../data'
import { pushRecentCollection, setCurrentCollection } from '../../store'

const props = defineProps<{
  id: string
}>()

watch(
  () => props.id,
  () => setCurrentCollection(props.id),
  { immediate: true },
)

onUnmounted(() => setCurrentCollection(''))

onMounted(() => {
  if (!specialTabs.includes(props.id))
    pushRecentCollection(props.id)
})
</script>

<template>
  <!-- The page shows its own loading state, until the set is ready -->
  <IconSet />
</template>
