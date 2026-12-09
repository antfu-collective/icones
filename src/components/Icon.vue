<script setup lang="ts">
import {
  acquireIconSvg,
  getCompiledIcon,
  mountIconIntoSlot,
  releaseIconSvg,
  requestIconLoad,
} from '../utils/icon-render'

const props = defineProps({
  icon: {
    type: String,
    required: true,
  },
  class: {
    type: String,
    default: '',
  },
  outerClass: {
    type: String,
    default: '',
  },
})

const el = ref<HTMLSpanElement>()
let cancelLoad: (() => void) | undefined
let currentSvg: SVGSVGElement | null = null
let currentIconName = ''

function cleanupSvg() {
  cancelLoad?.()
  cancelLoad = undefined
  if (currentSvg && currentIconName) {
    currentSvg.remove()
    releaseIconSvg(currentIconName, currentSvg)
    currentSvg = null
    currentIconName = ''
  }
}

function hydrate(name: string) {
  cleanupSvg()
  const node = el.value
  if (!node)
    return
  const compiled = getCompiledIcon(name)
  if (compiled) {
    const svg = acquireIconSvg(name, compiled)
    if (svg) {
      currentSvg = svg
      currentIconName = name
      mountIconIntoSlot(node, name, svg, compiled.ratio)
      return
    }
  }
  node.classList.add('ic-pending')
  node.style.removeProperty('--icon-ratio')
  cancelLoad = requestIconLoad(name, (loaded) => {
    if (!el.value || props.icon !== name)
      return
    const svg = acquireIconSvg(name, loaded)
    if (svg) {
      currentSvg = svg
      currentIconName = name
      mountIconIntoSlot(el.value, name, svg, loaded.ratio)
    }
  })
}

onMounted(() => {
  hydrate(props.icon)
})

watch(() => props.icon, (name) => {
  hydrate(name)
})

onBeforeUnmount(() => {
  cleanupSvg()
})
</script>

<template>
  <span
    ref="el"
    class="icon-container ic-slot"
    :class="[props.class, props.outerClass]"
  />
</template>

<style>
.icon-container {
  line-height: 1em !important;
  box-sizing: content-box;
}
</style>
