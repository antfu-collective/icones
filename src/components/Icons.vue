<script setup lang="ts">
import type { Directive, PropType } from 'vue'
import { getSearchHighlightHTML } from '../hooks'
import {
  acquireIconSvg,
  acquireIconSvgsBatch,
  getIconRatio,
  onIconRatioChange,
  releaseIconSvg,
  requestIconLoad,
} from '../utils/icon-render'

const props = defineProps({
  icons: {
    type: Array as PropType<string[]>,
    default: () => [],
  },
  /**
   * Optional upper bound on how many items from `icons` to display, avoiding `icons.slice(0, max)` copies.
   */
  limit: {
    type: Number,
    default: undefined,
  },
  selected: {
    type: Array as PropType<string[]>,
    default: () => [],
  },
  size: {
    type: String,
    default: '2xl',
  },
  /**
   * Numeric icon size in pixels (used for row height/packing when `virtual` is enabled).
   */
  iconSize: {
    type: Number,
    default: 24,
  },
  spacing: {
    type: String,
    default: 'm-2',
  },
  search: {
    type: String,
    default: '',
  },
  display: {
    type: String,
    default: 'grid',
  },
  namespace: {
    type: String,
    default: '',
  },
  colorClass: {
    type: String,
    default: 'text-[var(--k-icon)]',
  },
  tooltip: {
    type: Boolean,
    default: true,
  },
  /**
   * Render the icons as buttons. Turn off for decorative previews.
   */
  interactive: {
    type: Boolean,
    default: true,
  },
  /**
   * Clicking an icon toggles it in `selected`. Exposes the state with `aria-pressed`.
   */
  toggle: {
    type: Boolean,
    default: false,
  },
  /**
   * Full icon id (`prefix:name`) currently selected in the icon detail dialog.
   */
  current: {
    type: String,
    default: '',
  },
  /**
   * Icon names (without namespace) related (by name, meaning, or shape) to the currently hovered or selected icon.
   */
  related: {
    type: Array as PropType<string[]>,
    default: () => [],
  },
  /**
   * Optional top-right float cutout so icons wrap around an expanded drawing canvas without overlapping.
   */
  wrapSpacer: {
    type: Object as PropType<{ width: number, height: number }>,
    default: undefined,
  },
  /**
   * Enable windowed row virtualization for large icon sets.
   */
  virtual: {
    type: Boolean,
    default: false,
  },
})

const emit = defineEmits<{
  (event: 'select', id: string, mouseEvent: MouseEvent): void
  (event: 'hover', id: string | null): void
}>()

const OVERSCAN_ROWS = 2

const SPACING_PX: Record<string, number> = {
  'm-0': 0,
  'm-0.5': 4,
  'm-1': 8,
  'm-1.5': 12,
  'm-2': 16,
  'm-3': 24,
  'm-4': 32,
}

const rootEl = ref<HTMLElement>()
const hasWrapSpacer = computed(() => Boolean(props.wrapSpacer && props.wrapSpacer.width > 0 && props.wrapSpacer.height > 0))
const effectiveCount = computed(() => props.limit != null
  ? Math.min(props.limit, props.icons.length)
  : props.icons.length)

// O(k) direct DOM state management for selected, current, and related highlights
// + pooled inline <svg> mounting with single-pass batch HTML parsing per row
const mountedButtons = new Map<string, HTMLElement>()
interface RowBindings {
  cancels: (() => void)[]
  svgs: [string, SVGSVGElement][]
}
const rowBindings = new WeakMap<HTMLElement, RowBindings>()

let selectedSet = new Set(props.selected)
let relatedSet = new Set(props.related)

function stripNamespace(fullId: string): string {
  const ns = props.namespace
  if (!ns)
    return fullId
  return fullId.startsWith(ns)
    ? fullId.slice(ns.length)
    : ''
}

function syncButtonState(btn: HTMLElement, icon: string) {
  const fullId = props.namespace + icon
  const isActive = selectedSet.has(fullId)
  btn.classList.toggle('active', isActive)
  if (props.interactive && props.toggle)
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false')
  btn.classList.toggle('current', props.current !== '' && props.current === fullId)
  btn.classList.toggle('related', relatedSet.has(icon))
}

function bindRowContainer(el: HTMLElement) {
  unbindRowContainer(el)
  const cancels: (() => void)[] = []
  const svgs: [string, SVGSVGElement][] = []
  const children = el.children
  const buttons: HTMLElement[] = []
  const fullIds: string[] = []
  const ns = props.namespace

  for (let i = 0; i < children.length; i++) {
    const btn = children[i] as HTMLElement
    const icon = btn.dataset.icon
    if (!icon)
      continue
    mountedButtons.set(icon, btn)
    syncButtonState(btn, icon)
    buttons.push(btn)
    fullIds.push(ns + icon)
  }

  if (fullIds.length > 0) {
    const acquired = acquireIconSvgsBatch(fullIds)
    for (let i = 0; i < fullIds.length; i++) {
      const btn = buttons[i]
      const fullId = fullIds[i]
      const svg = acquired[i]
      if (svg) {
        svgs.push([fullId, svg])
        const first = btn.firstElementChild
        if (first && first.tagName === 'svg')
          first.replaceWith(svg)
        else
          btn.insertBefore(svg, first)
      }
      else {
        cancels.push(requestIconLoad(fullId, (compiled) => {
          if (!btn.isConnected)
            return
          const loadedSvg = acquireIconSvg(fullId, compiled)
          if (loadedSvg) {
            svgs.push([fullId, loadedSvg])
            const first = btn.firstElementChild
            if (first && first.tagName === 'svg')
              first.replaceWith(loadedSvg)
            else
              btn.insertBefore(loadedSvg, first)
          }
        }))
      }
    }
  }

  rowBindings.set(el, { cancels, svgs })
}

function unbindRowContainer(el: HTMLElement) {
  const binding = rowBindings.get(el)
  if (binding) {
    for (const cancel of binding.cancels)
      cancel()
    for (const [name, svg] of binding.svgs) {
      svg.remove()
      releaseIconSvg(name, svg)
    }
    rowBindings.delete(el)
  }
  const children = el.children
  for (let i = 0; i < children.length; i++) {
    const btn = children[i] as HTMLElement
    const icon = btn.dataset.icon
    if (icon && mountedButtons.get(icon) === btn)
      mountedButtons.delete(icon)
  }
}

const vIconRow: Directive<HTMLElement> = {
  mounted: bindRowContainer,
  updated: bindRowContainer,
  beforeUnmount: unbindRowContainer,
}

watch(() => props.selected, (next) => {
  const nextSet = new Set(next)
  const prevSet = selectedSet
  selectedSet = nextSet
  for (const fullId of prevSet) {
    if (!nextSet.has(fullId)) {
      const name = stripNamespace(fullId)
      const btn = name
        ? mountedButtons.get(name)
        : undefined
      if (btn) {
        btn.classList.remove('active')
        if (props.interactive && props.toggle)
          btn.setAttribute('aria-pressed', 'false')
      }
    }
  }
  for (const fullId of nextSet) {
    if (!prevSet.has(fullId)) {
      const name = stripNamespace(fullId)
      const btn = name
        ? mountedButtons.get(name)
        : undefined
      if (btn) {
        btn.classList.add('active')
        if (props.interactive && props.toggle)
          btn.setAttribute('aria-pressed', 'true')
      }
    }
  }
}, { deep: true })

watch(() => props.current, (next, prev) => {
  if (prev) {
    const name = stripNamespace(prev)
    if (name)
      mountedButtons.get(name)?.classList.remove('current')
  }
  if (next) {
    const name = stripNamespace(next)
    if (name)
      mountedButtons.get(name)?.classList.add('current')
  }
})

watch(() => props.related, (next) => {
  const nextSet = new Set(next)
  const prevSet = relatedSet
  relatedSet = nextSet
  for (const name of prevSet) {
    if (!nextSet.has(name))
      mountedButtons.get(name)?.classList.remove('related')
  }
  for (const name of nextSet) {
    if (!prevSet.has(name))
      mountedButtons.get(name)?.classList.add('related')
  }
})

// --- Virtualization state ---
const containerWidth = ref(0)
const viewportHeight = ref(typeof window !== 'undefined'
  ? window.innerHeight
  : 900)
const scrollTop = ref(0)
const containerOffsetTop = ref(0)
const ratioVersion = ref(0)

let scrollerEl: HTMLElement | Window | null = null
let resizeObserver: ResizeObserver | null = null
let scrollRaf: number | undefined
let measureRaf: number | undefined
let unsubRatio: (() => void) | undefined

const spacingPx = computed(() => SPACING_PX[props.spacing] ?? 16)
const rowHeight = computed(() => (props.display === 'list'
  ? Math.max(props.iconSize, 20)
  : props.iconSize) + spacingPx.value)

function resolveScroller(): HTMLElement | Window {
  const el = rootEl.value
  if (el && window.innerWidth >= 768) {
    const found = el.closest<HTMLElement>('[data-slot="collection-scroller"]')
    if (found)
      return found
  }
  return window
}

function measureOffset() {
  const el = rootEl.value
  if (!el)
    return
  const scroller = scrollerEl ?? resolveScroller()
  if (scroller === window) {
    containerOffsetTop.value = el.getBoundingClientRect().top + window.scrollY
    viewportHeight.value = window.innerHeight
  }
  else {
    const sEl = scroller as HTMLElement
    containerOffsetTop.value = el.getBoundingClientRect().top - sEl.getBoundingClientRect().top + sEl.scrollTop
    viewportHeight.value = sEl.clientHeight || window.innerHeight
  }
}

function readScrollTop(): number {
  const scroller = scrollerEl
  if (!scroller || scroller === window) {
    return typeof window !== 'undefined'
      ? window.scrollY
      : 0
  }
  return (scroller as HTMLElement).scrollTop
}

function handleScroll() {
  if (scrollRaf !== undefined)
    return
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = undefined
    scrollTop.value = readScrollTop()
  })
}

function attachScroller() {
  detachScroller()
  if (!props.virtual || typeof window === 'undefined')
    return
  scrollerEl = resolveScroller()
  measureOffset()
  scrollTop.value = readScrollTop()
  scrollerEl.addEventListener('scroll', handleScroll, { passive: true })
  window.addEventListener('resize', onWindowResize, { passive: true })
}

function detachScroller() {
  if (scrollRaf !== undefined) {
    cancelAnimationFrame(scrollRaf)
    scrollRaf = undefined
  }
  if (measureRaf !== undefined) {
    cancelAnimationFrame(measureRaf)
    measureRaf = undefined
  }
  if (scrollerEl) {
    scrollerEl.removeEventListener('scroll', handleScroll)
    scrollerEl = null
  }
  if (typeof window !== 'undefined')
    window.removeEventListener('resize', onWindowResize)
}

function onWindowResize() {
  const next = resolveScroller()
  if (next !== scrollerEl) {
    attachScroller()
    return
  }
  measureOffset()
  scrollTop.value = readScrollTop()
}

function fallbackContainerWidth(): number {
  if (typeof window === 'undefined')
    return 1000
  return window.innerWidth >= 768
    ? Math.max(320, window.innerWidth - 340)
    : Math.max(240, window.innerWidth - 16)
}

onMounted(() => {
  if (!props.virtual)
    return
  const el = rootEl.value
  if (el) {
    containerWidth.value = el.clientWidth || fallbackContainerWidth()
    resizeObserver = new ResizeObserver((entries) => {
      const width = Math.floor(entries[0]?.contentRect.width || 0)
      if (width > 0 && width !== containerWidth.value) {
        containerWidth.value = width
        measureOffset()
      }
    })
    resizeObserver.observe(el)
  }
  attachScroller()
  unsubRatio = onIconRatioChange(() => {
    ratioVersion.value++
  })
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
  detachScroller()
  unsubRatio?.()
  unsubRatio = undefined
  mountedButtons.clear()
})

watch(() => props.virtual, (isVirtual) => {
  if (isVirtual) {
    nextTick(() => {
      if (rootEl.value)
        containerWidth.value = rootEl.value.clientWidth || containerWidth.value
      attachScroller()
    })
  }
  else {
    detachScroller()
  }
})

// Row packing with incremental prefix preservation when `limit` increases
interface PackedLayout {
  version: number
  rowStarts: number[]
  rowPadRights: number[] | null
  rowCount: number
  source: string[]
  packedCount: number
  width: number
  iconSize: number
  display: string
  namespace: string
  spacerW: number
  spacerH: number
  ratioVer: number
}

let layoutSeq = 0
let lastLayout: PackedLayout | null = null

const packedLayout = computed<PackedLayout>(() => {
  const list = props.icons
  const count = effectiveCount.value
  const width = containerWidth.value || fallbackContainerWidth()
  const iconPx = props.iconSize
  const display = props.display
  const ns = props.namespace
  const spacerW = hasWrapSpacer.value ? props.wrapSpacer!.width : 0
  const spacerH = hasWrapSpacer.value ? props.wrapSpacer!.height : 0
  const ratioVer = ratioVersion.value
  const sp = spacingPx.value
  const rH = rowHeight.value
  const isList = display === 'list'

  if (!props.virtual || count === 0) {
    lastLayout = {
      version: ++layoutSeq,
      rowStarts: [0],
      rowPadRights: null,
      rowCount: 0,
      source: list,
      packedCount: 0,
      width,
      iconSize: iconPx,
      display,
      namespace: ns,
      spacerW,
      spacerH,
      ratioVer,
    }
    return lastLayout
  }

  const canAppend = Boolean(
    lastLayout
    && lastLayout.source === list
    && count >= lastLayout.packedCount
    && lastLayout.width === width
    && lastLayout.iconSize === iconPx
    && lastLayout.display === display
    && lastLayout.namespace === ns
    && lastLayout.spacerW === spacerW
    && lastLayout.spacerH === spacerH
    && lastLayout.ratioVer === ratioVer
    && lastLayout.rowCount > 0,
  )

  let rowStarts: number[]
  let rowPadRights: number[] | null
  let startIndex: number
  let version: number

  if (canAppend && lastLayout) {
    if (count === lastLayout.packedCount)
      return lastLayout
    version = lastLayout.version
    rowStarts = lastLayout.rowStarts.slice(0, lastLayout.rowCount)
    rowPadRights = lastLayout.rowPadRights
      ? lastLayout.rowPadRights.slice(0, lastLayout.rowCount - 1)
      : null
    startIndex = rowStarts[rowStarts.length - 1]
  }
  else {
    version = ++layoutSeq
    rowStarts = [0]
    rowPadRights = spacerH > 0
      ? []
      : null
    startIndex = 0
  }

  let rowIndex = rowStarts.length - 1
  let curRowWidth = 0
  let curAvail = (spacerH > 0 && rowIndex * rH < spacerH)
    ? Math.max(iconPx + sp, width - spacerW)
    : width
  if (rowPadRights) {
    rowPadRights.push(spacerH > 0 && rowIndex * rH < spacerH
      ? spacerW
      : 0)
  }

  for (let i = startIndex; i < count; i++) {
    const icon = list[i]
    const ratio = getIconRatio(ns + icon)
    const itemW = isList
      ? Math.ceil(ratio * iconPx) + 12 + Math.ceil(icon.length * 8.6) + sp + 12
      : Math.ceil(ratio * iconPx) + sp

    if (curRowWidth > 0 && curRowWidth + itemW > curAvail) {
      rowStarts.push(i)
      rowIndex++
      curAvail = (spacerH > 0 && rowIndex * rH < spacerH)
        ? Math.max(itemW, width - spacerW)
        : width
      if (rowPadRights) {
        rowPadRights.push(spacerH > 0 && rowIndex * rH < spacerH
          ? spacerW
          : 0)
      }
      curRowWidth = itemW
    }
    else {
      curRowWidth += itemW
    }
  }
  rowStarts.push(count)

  lastLayout = {
    version,
    rowStarts,
    rowPadRights,
    rowCount: rowStarts.length - 1,
    source: list,
    packedCount: count,
    width,
    iconSize: iconPx,
    display,
    namespace: ns,
    spacerW,
    spacerH,
    ratioVer,
  }
  return lastLayout
})

const totalHeight = computed(() => packedLayout.value.rowCount * rowHeight.value)

const visibleRange = computed(() => {
  const layout = packedLayout.value
  if (layout.rowCount === 0)
    return { start: 0, end: 0 }
  const rH = rowHeight.value
  const relTop = Math.max(0, scrollTop.value - containerOffsetTop.value)
  const start = Math.max(0, Math.floor(relTop / rH) - OVERSCAN_ROWS)
  const end = Math.min(layout.rowCount, Math.ceil((relTop + viewportHeight.value) / rH) + OVERSCAN_ROWS)
  return { start, end }
})

const offsetY = computed(() => visibleRange.value.start * rowHeight.value)

interface VirtualRow {
  key: string
  padRight: number
  icons: string[]
}

const visibleRows = computed<VirtualRow[]>(() => {
  if (!props.virtual)
    return []
  const layout = packedLayout.value
  const { start, end } = visibleRange.value
  const list = props.icons
  const rows: VirtualRow[] = []

  for (let r = start; r < end; r++) {
    const s = layout.rowStarts[r]
    const e = layout.rowStarts[r + 1]
    rows.push({
      key: `${layout.version}:${r}:${e - s}`,
      padRight: layout.rowPadRights ? layout.rowPadRights[r] : 0,
      icons: list.slice(s, e),
    })
  }
  return rows
})

const nonVirtualIcons = computed(() => props.virtual
  ? []
  : (props.limit != null
      ? props.icons.slice(0, props.limit)
      : props.icons))

function scheduleMeasureOffset() {
  if (typeof requestAnimationFrame === 'undefined') {
    nextTick(measureOffset)
    return
  }
  if (measureRaf !== undefined)
    return
  measureRaf = requestAnimationFrame(() => {
    measureRaf = undefined
    measureOffset()
  })
}

watch(() => [props.icons, props.wrapSpacer], () => {
  if (props.virtual)
    scheduleMeasureOffset()
})

function getItem(e: Event) {
  return (e.target as HTMLElement).closest<HTMLElement>('[data-icon]')
}

function onClick(e: MouseEvent) {
  const item = getItem(e)
  if (item)
    emit('select', props.namespace + item.dataset.icon, e)
}

function onPointerOver(e: PointerEvent) {
  if (e.pointerType === 'touch')
    return
  const item = getItem(e)
  if (!item) {
    emit('hover', null)
    return
  }
  emit('hover', item.dataset.icon!)
}

function clearHover() {
  emit('hover', null)
}

useEventListener('scroll', clearHover, { capture: true, passive: true })
</script>

<template>
  <div
    v-if="virtual"
    ref="rootEl"
    :role="interactive ? 'group' : undefined"
    :aria-label="interactive ? 'Icons' : undefined"
    :aria-hidden="interactive ? undefined : 'true'"
    class="non-dragging select-none icons-virtual-root"
    :class="[`text-${size}`, colorClass]"
    :style="{ height: `${totalHeight}px` }"
    @click="onClick"
    @pointerover="onPointerOver"
    @pointerleave="clearHover"
  >
    <div
      class="icons-virtual-window"
      :style="{ transform: `translate3d(0, ${offsetY}px, 0)` }"
    >
      <div
        v-for="row of visibleRows"
        :key="row.key"
        v-memo="[row.key, display, search, namespace, interactive, toggle, tooltip, spacing, row.padRight]"
        v-icon-row
        class="icons-row"
        :style="{
          height: `${rowHeight}px`,
          paddingRight: row.padRight ? `${row.padRight}px` : undefined,
        }"
      >
        <component
          :is="interactive ? 'button' : 'div'"
          v-for="icon of row.icons"
          :key="icon"
          :type="interactive ? 'button' : undefined"
          class="non-dragging icons-item relative"
          :class="[spacing, display === 'list' ? 'icons-item-list' : '']"
          :data-icon="icon"
          :data-tooltip="tooltip && display !== 'list' ? icon : undefined"
          :aria-label="interactive ? namespace + icon : undefined"
        >
          <span
            v-if="display === 'list'"
            class="text-sm px-1 m-auto whitespace-nowrap"
            v-html="getSearchHighlightHTML(icon, search)"
          />
        </component>
      </div>
    </div>
  </div>
  <div
    v-else
    v-icon-row
    :role="interactive ? 'group' : undefined"
    :aria-label="interactive ? 'Icons' : undefined"
    :aria-hidden="interactive ? undefined : 'true'"
    class="non-dragging select-none"
    :class="[
      hasWrapSpacer ? 'block text-center' : 'flex flex-wrap justify-center',
      `text-${size} ${colorClass}`,
    ]"
    @click="onClick"
    @pointerover="onPointerOver"
    @pointerleave="clearHover"
  >
    <div
      v-if="hasWrapSpacer"
      aria-hidden="true"
      class="float-right pointer-events-none"
      :style="{ width: `${wrapSpacer!.width}px`, height: `${wrapSpacer!.height}px` }"
    />
    <component
      :is="interactive ? 'button' : 'div'"
      v-for="icon of nonVirtualIcons"
      :key="icon"
      :type="interactive ? 'button' : undefined"
      class="non-dragging icons-item relative"
      :class="[
        hasWrapSpacer ? 'inline-flex align-middle' : '',
        spacing,
        display === 'list' ? 'icons-item-list' : '',
      ]"
      :data-icon="icon"
      :data-tooltip="tooltip && display !== 'list' ? icon : undefined"
      :aria-label="interactive ? namespace + icon : undefined"
    >
      <span
        v-if="display === 'list'"
        class="text-sm px-1 m-auto"
        v-html="getSearchHighlightHTML(icon, search)"
      />
    </component>
  </div>
</template>

<style>
.icons-virtual-root {
  position: relative;
  width: 100%;
  contain: layout style;
}

.icons-virtual-window {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  will-change: transform;
}

.icons-row {
  display: flex;
  flex-wrap: nowrap;
  justify-content: center;
  align-items: center;
  box-sizing: border-box;
  contain: layout style;
}

.icons-item {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1em;
  min-height: 1em;
  line-height: 1;
  transition: color 0.15s;
}

.icons-item-list {
  gap: 0.25rem;
}

.icons-item:hover,
.icons-item.active,
.icons-item.current {
  color: var(--k-accent);
}

.icons-item.related:not(:hover):not(.active):not(.current) {
  color: color-mix(in oklch, var(--k-accent) 60%, var(--k-icon));
  color: oklch(from var(--k-accent) l calc(c * 0.78) calc(h + 48));
}

.icons-item.active::after,
.icons-item.current::after {
  content: '';
  position: absolute;
  inset: -3px;
  border-radius: 4px;
  background: var(--k-accent);
  opacity: 0.1;
  pointer-events: none;
}

.icons-item:hover::before,
.icons-item.current::before {
  content: '';
  position: absolute;
  inset: -4px;
  border-radius: 4px;
  border: 1px solid var(--k-accent);
  opacity: 0.4;
  pointer-events: none;
}

.icons-item.current::before {
  opacity: 0.65;
}

.icons-item.related:not(:hover):not(.current)::before {
  content: '';
  position: absolute;
  inset: -4px;
  border-radius: 4px;
  border: 1px dashed currentColor;
  opacity: 0.55;
  pointer-events: none;
}
</style>
