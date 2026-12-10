<script lang="ts">
import {
  acquireIconSvg,
  acquireIconSvgsBatch,
  releaseIconSvg,
  requestIconLoad,
} from '../utils/icon-render'

type HydrateFn = () => void

const callbacks = new WeakMap<Element, HydrateFn>()
let sharedObserver: IntersectionObserver | null = null

function getObserver(): IntersectionObserver | null {
  if (typeof IntersectionObserver === 'undefined')
    return null
  if (!sharedObserver) {
    sharedObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting)
          continue
        const fn = callbacks.get(entry.target)
        if (fn) {
          callbacks.delete(entry.target)
          sharedObserver?.unobserve(entry.target)
          fn()
        }
      }
    }, { rootMargin: '300px 0px' })
  }
  return sharedObserver
}
</script>

<script setup lang="ts">
// The sample icons of a card on the home page, for the `samples` outlet of `homeView`
const props = defineProps<{
  icons: string[]
  namespace: string
}>()

const rootEl = ref<HTMLDivElement>()
let cancels: (() => void)[] = []
let mounted: [string, SVGSVGElement][] = []
let hydrated = false

function cleanup() {
  if (cancels.length) {
    for (const cancel of cancels)
      cancel()
    cancels = []
  }
  if (mounted.length) {
    for (const [name, svg] of mounted) {
      svg.classList.remove('m-1')
      svg.remove()
      releaseIconSvg(name, svg)
    }
    mounted = []
  }
  if (rootEl.value)
    rootEl.value.textContent = ''
}

function hydrate() {
  cleanup()
  const el = rootEl.value
  if (!el)
    return
  hydrated = true
  const list = props.icons
  const ns = props.namespace
  if (!list.length)
    return
  const fullIds: string[] = []
  for (let i = 0; i < list.length; i++)
    fullIds.push(ns + list[i])

  const svgs = acquireIconSvgsBatch(fullIds)
  const frag = document.createDocumentFragment()
  for (let i = 0; i < fullIds.length; i++) {
    const fullId = fullIds[i]
    const svg = svgs[i]
    if (svg) {
      svg.classList.add('m-1')
      mounted.push([fullId, svg])
      frag.appendChild(svg)
    }
    else {
      const placeholder = document.createElement('span')
      placeholder.className = 'ic-slot m-1'
      frag.appendChild(placeholder)
      cancels.push(requestIconLoad(fullId, (compiled) => {
        if (!placeholder.isConnected)
          return
        const loadedSvg = acquireIconSvg(fullId, compiled)
        if (loadedSvg) {
          loadedSvg.classList.add('m-1')
          mounted.push([fullId, loadedSvg])
          placeholder.replaceWith(loadedSvg)
        }
      }))
    }
  }
  el.appendChild(frag)
}

onMounted(() => {
  const el = rootEl.value
  if (!el)
    return
  const obs = getObserver()
  if (!obs) {
    hydrate()
    return
  }
  callbacks.set(el, hydrate)
  obs.observe(el)
})

watch(() => [props.icons, props.namespace], () => {
  if (hydrated)
    nextTick(hydrate)
})

onBeforeUnmount(() => {
  cleanup()
  if (rootEl.value) {
    callbacks.delete(rootEl.value)
    sharedObserver?.unobserve(rootEl.value)
  }
})
</script>

<template>
  <div
    ref="rootEl"
    aria-hidden="true"
    class="non-dragging select-none flex flex-wrap justify-center text-xl collection-samples"
  />
</template>

<style>
.collection-samples {
  min-height: 28px;
  contain: layout style;
}

.collection-samples > .ic-svg {
  width: 1em;
}

@media (min-width: 768px) {
  .collection-samples {
    min-height: 84px;
  }
}
</style>
