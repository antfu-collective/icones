<script setup lang="ts">
import type { Directive, PropType } from 'vue'
import type { SearchGroupId, SearchMatchDetail, SearchResultGroup } from '../utils/search-groups'
import { getSearchHighlightHTML } from '../hooks'
import {
  acquireIconSvg,
  acquireIconSvgsBatch,
  getIconRatio,
  onIconRatioChange,
  releaseIconSvg,
  requestIconLoad,
} from '../utils/icon-render'
import { buildRichTooltipPayload, formatScorePercent } from '../utils/search-groups'

const props = defineProps({
  icons: {
    type: Array as PropType<string[]>,
    default: () => [],
  },
  /**
   * Optional score-tiered groups (`>90%`, `>75%`, `>50%`, `>30%`) for active search/drawing results.
   */
  groups: {
    type: Array as PropType<readonly SearchResultGroup[] | null>,
    default: null,
  },
  /**
   * Optional per-icon match score details (for hover tooltips and list highlights).
   */
  scores: {
    type: Object as PropType<ReadonlyMap<string, SearchMatchDetail> | null>,
    default: null,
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

const GROUP_HEADER_HEIGHT = 34
const GROUP_HEADER_SPACED_HEIGHT = 48

interface LayoutHeaderRow {
  kind: 'header'
  groupId: SearchGroupId
  label: string
  shown: number
  total: number
  isFirst: boolean
  height: number
  padRight: number
}

interface LayoutIconRow {
  kind: 'icons'
  height: number
  padRight: number
  icons: string[]
}

type GroupedLayoutRow = LayoutHeaderRow | LayoutIconRow

// Row packing with incremental prefix preservation when `limit` increases
interface PackedLayout {
  version: number
  rowStarts: number[]
  rowPadRights: number[] | null
  rowCount: number
  /** Present in grouped mode: variable-height header + icon rows and cumulative Y offsets. */
  groupedRows: GroupedLayoutRow[] | null
  rowTops: number[] | null
  totalHeight: number
  source: string[]
  groupsRef: readonly SearchResultGroup[] | null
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
  const groups = props.groups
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

  if (!props.virtual) {
    lastLayout = {
      version: ++layoutSeq,
      rowStarts: [0],
      rowPadRights: null,
      rowCount: 0,
      groupedRows: null,
      rowTops: null,
      totalHeight: 0,
      source: list,
      groupsRef: groups,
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

  // Grouped mode: emit group headers + packed icon rows in a unified virtualized stream
  if (groups != null) {
    const version = ++layoutSeq
    const groupedRows: GroupedLayoutRow[] = []
    const rowTops: number[] = [0]
    let y = 0

    for (let gIdx = 0; gIdx < groups.length; gIdx++) {
      const group = groups[gIdx]
      if (!group.icons.length)
        continue
      const isFirst = groupedRows.length === 0
      const headerH = isFirst
        ? GROUP_HEADER_HEIGHT
        : GROUP_HEADER_SPACED_HEIGHT
      const headerPadRight = (spacerH > 0 && y < spacerH)
        ? spacerW
        : 0
      groupedRows.push({
        kind: 'header',
        groupId: group.id,
        label: group.label,
        shown: group.icons.length,
        total: group.total,
        isFirst,
        height: headerH,
        padRight: headerPadRight,
      })
      y += headerH
      rowTops.push(y)

      const gIcons = group.icons
      let rowIcons: string[] = []
      let curRowWidth = 0
      let curPadRight = (spacerH > 0 && y < spacerH)
        ? spacerW
        : 0
      let curAvail = curPadRight > 0
        ? Math.max(iconPx + sp, width - curPadRight)
        : width

      for (let i = 0; i < gIcons.length; i++) {
        const icon = gIcons[i]
        const ratio = getIconRatio(ns + icon)
        const itemW = isList
          ? Math.ceil(ratio * iconPx) + 12 + Math.ceil(icon.length * 8.6) + sp + 12
          : Math.ceil(ratio * iconPx) + sp

        if (curRowWidth > 0 && curRowWidth + itemW > curAvail) {
          groupedRows.push({
            kind: 'icons',
            height: rH,
            padRight: curPadRight,
            icons: rowIcons,
          })
          y += rH
          rowTops.push(y)
          rowIcons = [icon]
          curPadRight = (spacerH > 0 && y < spacerH)
            ? spacerW
            : 0
          curAvail = curPadRight > 0
            ? Math.max(itemW, width - curPadRight)
            : width
          curRowWidth = itemW
        }
        else {
          rowIcons.push(icon)
          curRowWidth += itemW
        }
      }

      if (rowIcons.length > 0) {
        groupedRows.push({
          kind: 'icons',
          height: rH,
          padRight: curPadRight,
          icons: rowIcons,
        })
        y += rH
        rowTops.push(y)
      }
    }

    lastLayout = {
      version,
      rowStarts: [0],
      rowPadRights: null,
      rowCount: groupedRows.length,
      groupedRows,
      rowTops,
      totalHeight: y,
      source: list,
      groupsRef: groups,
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
  }

  if (count === 0) {
    lastLayout = {
      version: ++layoutSeq,
      rowStarts: [0],
      rowPadRights: null,
      rowCount: 0,
      groupedRows: null,
      rowTops: null,
      totalHeight: 0,
      source: list,
      groupsRef: null,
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
    && lastLayout.groupsRef === null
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

  const rowCount = rowStarts.length - 1
  lastLayout = {
    version,
    rowStarts,
    rowPadRights,
    rowCount,
    groupedRows: null,
    rowTops: null,
    totalHeight: rowCount * rH,
    source: list,
    groupsRef: null,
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

const totalHeight = computed(() => packedLayout.value.totalHeight)

function findRowAtY(tops: number[], y: number): number {
  let lo = 0
  let hi = tops.length - 2
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (tops[mid] <= y)
      lo = mid
    else
      hi = mid - 1
  }
  return lo
}

const visibleRange = computed(() => {
  const layout = packedLayout.value
  if (layout.rowCount === 0)
    return { start: 0, end: 0 }
  const relTop = Math.max(0, scrollTop.value - containerOffsetTop.value)
  const relBottom = relTop + viewportHeight.value
  if (layout.rowTops) {
    const first = findRowAtY(layout.rowTops, relTop)
    const last = findRowAtY(layout.rowTops, relBottom)
    return {
      start: Math.max(0, first - OVERSCAN_ROWS),
      end: Math.min(layout.rowCount, last + 1 + OVERSCAN_ROWS),
    }
  }
  const rH = rowHeight.value
  const start = Math.max(0, Math.floor(relTop / rH) - OVERSCAN_ROWS)
  const end = Math.min(layout.rowCount, Math.ceil(relBottom / rH) + OVERSCAN_ROWS)
  return { start, end }
})

const offsetY = computed(() => {
  const layout = packedLayout.value
  const start = visibleRange.value.start
  if (layout.rowTops)
    return layout.rowTops[start] ?? 0
  return start * rowHeight.value
})

type VirtualRow
  = | {
    kind: 'header'
    key: string
    groupId: SearchGroupId
    label: string
    shown: number
    total: number
    isFirst: boolean
    height: number
    padRight: number
  }
  | {
    kind: 'icons'
    key: string
    height: number
    padRight: number
    icons: string[]
  }

const visibleRows = computed<VirtualRow[]>(() => {
  if (!props.virtual)
    return []
  const layout = packedLayout.value
  const { start, end } = visibleRange.value
  const rows: VirtualRow[] = []

  if (layout.groupedRows) {
    for (let r = start; r < end; r++) {
      const row = layout.groupedRows[r]
      if (row.kind === 'header') {
        rows.push({
          kind: 'header',
          key: `${layout.version}:h:${row.groupId}`,
          groupId: row.groupId,
          label: row.label,
          shown: row.shown,
          total: row.total,
          isFirst: row.isFirst,
          height: row.height,
          padRight: row.padRight,
        })
      }
      else {
        rows.push({
          kind: 'icons',
          key: `${layout.version}:i:${r}:${row.icons.length}`,
          height: row.height,
          padRight: row.padRight,
          icons: row.icons,
        })
      }
    }
    return rows
  }

  const list = props.icons
  const rH = rowHeight.value
  for (let r = start; r < end; r++) {
    const s = layout.rowStarts[r]
    const e = layout.rowStarts[r + 1]
    rows.push({
      kind: 'icons',
      key: `${layout.version}:${r}:${e - s}`,
      height: rH,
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

const nonVirtualGroups = computed(() => (!props.virtual && props.groups)
  ? props.groups
  : null)

function getIconTooltip(icon: string): string | undefined {
  if (!props.tooltip)
    return undefined
  const detail = props.scores?.get(icon)
  if (props.display === 'list' && !detail)
    return undefined
  if (detail)
    return `${icon} · ${formatScorePercent(detail.score)}`
  return icon
}

function getIconRichTooltip(icon: string): string | undefined {
  if (!props.tooltip)
    return undefined
  const detail = props.scores?.get(icon)
  if (props.display === 'list' && !detail)
    return undefined
  const payload = buildRichTooltipPayload(icon, props.search, detail)
  return payload
    ? JSON.stringify(payload)
    : undefined
}

function getListLabelHTML(icon: string): string {
  const detail = props.scores?.get(icon)
  return getSearchHighlightHTML(icon, props.search, 'color-fade', 'text-primary', detail?.matchedTerms)
}

function formatGroupCount(shown: number, total: number): string {
  return total > shown
    ? `${shown} / ${total}`
    : String(shown)
}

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

watch(() => [props.icons, props.groups, props.wrapSpacer], () => {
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
        v-memo="[row.key, display, search, namespace, interactive, toggle, tooltip, spacing, row.padRight, scores]"
      >
        <div
          v-if="row.kind === 'header'"
          class="icons-group-header"
          :class="{ 'is-first': row.isFirst }"
          :data-group="row.groupId"
          :style="{
            height: `${row.height}px`,
            paddingRight: row.padRight ? `${row.padRight}px` : undefined,
          }"
        >
          <span class="icons-group-badge" :data-score-tier="row.groupId">{{ row.label }}</span>
          <span class="icons-group-count">{{ formatGroupCount(row.shown, row.total) }}</span>
          <span class="icons-group-rule" aria-hidden="true" />
        </div>
        <div
          v-else
          v-icon-row
          class="icons-row"
          :style="{
            height: `${row.height}px`,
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
            :data-tooltip="getIconTooltip(icon)"
            :data-tooltip-rich="getIconRichTooltip(icon)"
            :aria-label="interactive ? namespace + icon : undefined"
          >
            <span
              v-if="display === 'list'"
              class="text-sm px-1 m-auto whitespace-nowrap"
              v-html="getListLabelHTML(icon)"
            />
          </component>
        </div>
      </div>
    </div>
  </div>
  <div
    v-else-if="nonVirtualGroups"
    :role="interactive ? 'group' : undefined"
    :aria-label="interactive ? 'Icons' : undefined"
    :aria-hidden="interactive ? undefined : 'true'"
    class="non-dragging select-none"
    :class="[`text-${size} ${colorClass}`]"
    @click="onClick"
    @pointerover="onPointerOver"
    @pointerleave="clearHover"
  >
    <div
      v-for="(group, gIdx) of nonVirtualGroups"
      :key="group.id"
      class="icons-group-block"
    >
      <div
        class="icons-group-header"
        :class="{ 'is-first': gIdx === 0 }"
        :data-group="group.id"
      >
        <span class="icons-group-badge" :data-score-tier="group.id">{{ group.label }}</span>
        <span class="icons-group-count">{{ formatGroupCount(group.icons.length, group.total) }}</span>
        <span class="icons-group-rule" aria-hidden="true" />
      </div>
      <div
        v-icon-row
        class="flex flex-wrap justify-start"
      >
        <component
          :is="interactive ? 'button' : 'div'"
          v-for="icon of group.icons"
          :key="icon"
          :type="interactive ? 'button' : undefined"
          class="non-dragging icons-item relative"
          :class="[spacing, display === 'list' ? 'icons-item-list' : '']"
          :data-icon="icon"
          :data-tooltip="getIconTooltip(icon)"
          :data-tooltip-rich="getIconRichTooltip(icon)"
          :aria-label="interactive ? namespace + icon : undefined"
        >
          <span
            v-if="display === 'list'"
            class="text-sm px-1 m-auto"
            v-html="getListLabelHTML(icon)"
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
      hasWrapSpacer ? 'block text-left' : 'flex flex-wrap justify-start',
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
      :data-tooltip="getIconTooltip(icon)"
      :data-tooltip-rich="getIconRichTooltip(icon)"
      :aria-label="interactive ? namespace + icon : undefined"
    >
      <span
        v-if="display === 'list'"
        class="text-sm px-1 m-auto"
        v-html="getListLabelHTML(icon)"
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

.icons-group-header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-inline: 8px;
  padding-top: 14px;
  padding-bottom: 4px;
  box-sizing: border-box;
  font-size: 0.75rem;
  line-height: 1;
  color: var(--k-muted);
  contain: layout style;
}

.icons-group-header.is-first {
  padding-top: 2px;
}

.icons-group-badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 7px;
  border-radius: 999px;
  font-family: var(--k-font-mono);
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.01em;
  border: 1px solid var(--k-line);
  color: var(--k-muted);
  background: transparent;
}

.icons-group-badge[data-score-tier='95'] {
  color: var(--k-accent);
  border-color: color-mix(in srgb, var(--k-accent) 42%, transparent);
  background: color-mix(in srgb, var(--k-accent) 16%, transparent);
}

.icons-group-badge[data-score-tier='90'] {
  color: var(--k-accent);
  border-color: color-mix(in srgb, var(--k-accent) 28%, transparent);
  background: color-mix(in srgb, var(--k-accent) 10%, transparent);
}

.icons-group-badge[data-score-tier='75'] {
  color: var(--k-fg);
  border-color: color-mix(in srgb, var(--k-accent) 22%, var(--k-line));
  background: color-mix(in srgb, var(--k-accent) 6%, transparent);
}

.icons-group-badge[data-score-tier='30'] {
  border-style: dashed;
  opacity: 0.85;
}

.icons-group-count {
  font-family: var(--k-font-mono);
  font-size: 0.6875rem;
  font-variant-numeric: tabular-nums;
  color: var(--k-muted);
  opacity: 0.8;
}

.icons-group-rule {
  flex: 1 1 auto;
  height: 1px;
  background: var(--k-line);
  opacity: 0.6;
}

.icons-row {
  display: flex;
  flex-wrap: nowrap;
  justify-content: flex-start;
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
