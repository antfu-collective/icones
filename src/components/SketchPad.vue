<script setup lang="ts">
import type { Stroke, StrokePoint } from 'sketch-svg-match'
import type { SketchIndexSource, SketchLoadProgress } from '../utils/sketch-search'
import { enabledCollections } from '../data'
import { IconSetKey } from '../hooks'
import { isDark, isFavoritedCollection, recentIconIds, savedLicenseIds, sketchAlgorithm, themeName } from '../store'
import { eraseSketchStrokes } from '../utils/sketch-eraser'
import { matchSketchByGroups } from '../utils/sketch-groups'
import { decodeSketchQuery, encodeSketchStrokes } from '../utils/sketch-query'
import {
  getCollectionSketchIndex,
  loadAllSketchIndex,
  loadFavoriteSketchIndex,
  loadRecentSketchIndex,
} from '../utils/sketch-search'

const COMPACT_SIZE = 180
const EXPANDED_SIZE = 300

const {
  icons,
  collectionId,
  sketchMatches,
  sketchFilterIds,
  hasTextSearch,
  sketchQuery,
  sketchWrap,
  canWrapIcons,
} = inject(IconSetKey)!

const boxRef = ref<HTMLElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
// Strokes stored in normalized [0, 1] canvas coordinates so resizing preserves drawings cleanly
const initialQuery = sketchQuery.value
let lastSyncedQuery = initialQuery
const strokes = shallowRef<Stroke[]>(decodeSketchQuery(initialQuery))
const undoStack = shallowRef<Stroke[][]>([])
const redoStack = shallowRef<Stroke[][]>([])
const activeStroke = ref<{ points: StrokePoint[] } | null>(null)
const eraserActive = shallowRef(false)
const expanded = ref(false)

let activePointerId: number | null = null
let eraseDrag: { initialStrokes: Stroke[], lastPoint: StrokePoint } | null = null

const currentIndex = shallowRef<SketchIndexSource | null>(null)
const loadedScopeKey = ref('')
const indexing = ref(false)
const indexError = ref('')
const progress = ref<SketchLoadProgress | null>(null)
const lastQueryMs = ref<number | null>(null)
const matchCount = ref(0)

let loadController: AbortController | null = null
let resizeObserver: ResizeObserver | null = null

const { width: windowWidth } = useWindowSize()
const maxCanvasSize = computed(() => Math.max(140, Math.min(EXPANDED_SIZE, windowWidth.value - 32)))
const canvasSize = computed(() => Math.min(
  expanded.value
    ? EXPANDED_SIZE
    : COMPACT_SIZE,
  maxCanvasSize.value,
))
const isFloatingWrap = computed(() => canWrapIcons.value)
const anchorWidth = computed(() => canvasSize.value)
const anchorHeight = computed(() => isFloatingWrap.value
  ? 0
  : canvasSize.value)
const hasStrokes = computed(() => strokes.value.length > 0 || Boolean(activeStroke.value))
const canUndo = computed(() => undoStack.value.length > 0 || strokes.value.length > 0)
const canRedo = computed(() => redoStack.value.length > 0)
const strokeWidth = computed(() => expanded.value ? 6 : 4)
const favoritedEnabledIds = computed(() =>
  enabledCollections.value
    .filter(c => isFavoritedCollection(c.id))
    .map(c => c.id),
)
const currentScopeKey = computed(() => {
  if (collectionId.value === 'favorited')
    return `favorited:${favoritedEnabledIds.value.join(',')}:${sketchAlgorithm.value}`
  if (collectionId.value === 'all')
    return `all:${JSON.stringify(savedLicenseIds.value)}:${sketchAlgorithm.value}`
  return `${collectionId.value}:${sketchAlgorithm.value}`
})

const statusText = computed(() => {
  if (indexError.value)
    return indexError.value
  if (indexing.value && progress.value) {
    const p = progress.value
    if (p.source === 'progressive')
      return `Indexing ${p.doneSets}/${p.totalSets}…`
    return 'Indexing…'
  }
  if (indexing.value)
    return 'Indexing…'
  if (!hasStrokes.value)
    return 'Draw to match'
  if (lastQueryMs.value != null)
    return `${icons.value.length} · ${lastQueryMs.value.toFixed(1)} ms`
  return ''
})

function updateWrapSpacer() {
  if (!isFloatingWrap.value || !boxRef.value) {
    sketchWrap.value = { width: 0, height: 0 }
    return
  }
  const grid = document.querySelector<HTMLElement>('[data-slot="collection-grid"]')
  if (!grid) {
    sketchWrap.value = { width: 0, height: 0 }
    return
  }
  const boxRect = boxRef.value.getBoundingClientRect()
  const gridRect = grid.getBoundingClientRect()
  const scroller = grid.closest<HTMLElement>('[data-slot="collection-scroller"]')
  const gridStyle = getComputedStyle(grid)
  const padRight = Number.parseFloat(gridStyle.paddingRight) || 0
  const padTop = Number.parseFloat(gridStyle.paddingTop) || 0
  const contentRight = gridRect.right - padRight
  const contentTop = gridRect.top + (scroller?.scrollTop ?? 0) + padTop

  const overlapHeight = Math.max(0, Math.ceil(boxRect.bottom - contentTop + 12))
  const overlapWidth = Math.max(0, Math.ceil(contentRight - boxRect.left + 12))

  sketchWrap.value = overlapHeight > 0 && overlapWidth > 0
    ? { width: overlapWidth, height: overlapHeight }
    : { width: 0, height: 0 }
}

function getNormalizedPoint(event: PointerEvent) {
  const canvas = canvasRef.value!
  const rect = canvas.getBoundingClientRect()
  return {
    x: (event.clientX - rect.left) / Math.max(1, rect.width),
    y: (event.clientY - rect.top) / Math.max(1, rect.height),
  }
}

function redrawCanvas() {
  const canvas = canvasRef.value
  if (!canvas)
    return
  const ctx = canvas.getContext('2d')
  if (!ctx)
    return

  const size = canvasSize.value
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const pixelSize = Math.round(size * dpr)
  if (canvas.width !== pixelSize || canvas.height !== pixelSize) {
    canvas.width = pixelSize
    canvas.height = pixelSize
  }

  ctx.save()
  ctx.scale(dpr, dpr)
  ctx.clearRect(0, 0, size, size)

  const styles = getComputedStyle(canvas)
  const fg = styles.color || '#111827'
  const line = styles.getPropertyValue('--k-line').trim() || 'rgba(136, 136, 136, 0.25)'

  // Subtle safe-area guide and crosshairs
  const inset = Math.round(size * 0.11)
  const boxSize = size - inset * 2
  ctx.strokeStyle = line
  ctx.lineWidth = 1
  ctx.setLineDash([3, 3])
  ctx.strokeRect(inset, inset, boxSize, boxSize)
  ctx.beginPath()
  ctx.moveTo(size / 2, inset)
  ctx.lineTo(size / 2, size - inset)
  ctx.moveTo(inset, size / 2)
  ctx.lineTo(size - inset, size / 2)
  ctx.stroke()
  ctx.setLineDash([])

  const allStrokes = activeStroke.value
    ? [...strokes.value, activeStroke.value]
    : strokes.value

  ctx.strokeStyle = fg
  ctx.fillStyle = fg
  ctx.lineWidth = strokeWidth.value
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  for (const stroke of allStrokes) {
    const pts = stroke.points
    if (!pts.length)
      continue
    if (pts.length === 1) {
      ctx.beginPath()
      ctx.arc(pts[0].x * size, pts[0].y * size, ctx.lineWidth / 2, 0, Math.PI * 2)
      ctx.fill()
      continue
    }
    ctx.beginPath()
    ctx.moveTo(pts[0].x * size, pts[0].y * size)
    for (let i = 1; i < pts.length; i++)
      ctx.lineTo(pts[i].x * size, pts[i].y * size)
    ctx.stroke()
  }

  ctx.restore()
}

function runMatch() {
  const index = currentIndex.value
  const allStrokes = activeStroke.value
    ? [...strokes.value, activeStroke.value]
    : strokes.value

  if (!allStrokes.length) {
    sketchMatches.value = null
    lastQueryMs.value = null
    matchCount.value = 0
    return
  }
  if (!index)
    return

  const scaled: Stroke[] = allStrokes.map(s => ({
    points: s.points.map(p => ({ x: p.x * 100, y: p.y * 100 })),
  }))

  const t0 = performance.now()
  const result = matchSketchByGroups(index, scaled, {
    filterIds: sketchFilterIds.value,
    includeBelowMinScore: hasTextSearch.value,
  })
  lastQueryMs.value = performance.now() - t0
  matchCount.value = result.matches.length
  sketchMatches.value = result
}

const throttledMatch = useThrottleFn(runMatch, 45, true)

function ensureIndexLoaded() {
  if (loadedScopeKey.value === currentScopeKey.value && (currentIndex.value || indexing.value))
    return
  void loadIndexForCurrentScope()
}

function onPointerDown(event: PointerEvent) {
  if (activePointerId !== null || (event.button !== 0 && event.pointerType === 'mouse'))
    return
  const canvas = canvasRef.value
  if (!canvas)
    return
  event.preventDefault()
  activePointerId = event.pointerId
  canvas.setPointerCapture(event.pointerId)
  const point = getNormalizedPoint(event)
  if (eraserActive.value) {
    eraseDrag = { initialStrokes: strokes.value, lastPoint: point }
    eraseTo(point)
    return
  }
  ensureIndexLoaded()
  activeStroke.value = {
    points: [point],
  }
  redrawCanvas()
}

function eraseTo(point: StrokePoint) {
  if (!eraseDrag)
    return
  // The eraser and the ink each contribute half the brush width to the clipping distance.
  const clipRadius = strokeWidth.value / canvasSize.value
  const remaining = eraseSketchStrokes(strokes.value, eraseDrag.lastPoint, point, clipRadius)
  eraseDrag.lastPoint = point
  if (remaining === strokes.value)
    return
  strokes.value = remaining
  redrawCanvas()
  throttledMatch()
}

function onPointerMove(event: PointerEvent) {
  if (activePointerId !== event.pointerId)
    return
  if (eraseDrag) {
    eraseTo(getNormalizedPoint(event))
    return
  }
  if (!activeStroke.value)
    return
  const pt = getNormalizedPoint(event)
  const pts = activeStroke.value.points
  const last = pts[pts.length - 1]
  if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.01) {
    pts.push(pt)
    redrawCanvas()
    throttledMatch()
  }
}

function syncQueryFromStrokes() {
  const encoded = encodeSketchStrokes(strokes.value)
  lastSyncedQuery = encoded
  if (sketchQuery.value !== encoded)
    sketchQuery.value = encoded
}

function resetGesture() {
  const pointerId = activePointerId
  activePointerId = null
  eraseDrag = null
  activeStroke.value = null
  const canvas = canvasRef.value
  if (pointerId !== null && canvas?.hasPointerCapture(pointerId))
    canvas.releasePointerCapture(pointerId)
}

function updateSketch() {
  redrawCanvas()
  runMatch()
  syncQueryFromStrokes()
}

function finishGesture(event: PointerEvent) {
  if (activePointerId !== event.pointerId)
    return
  const previous = eraseDrag?.initialStrokes ?? strokes.value
  if (eraseDrag && event.type === 'pointerup')
    eraseTo(getNormalizedPoint(event))
  if (activeStroke.value)
    strokes.value = [...strokes.value, activeStroke.value]
  resetGesture()
  if (previous === strokes.value)
    return
  undoStack.value = [...undoStack.value, previous]
  redoStack.value = []
  updateSketch()
}

function undo() {
  if (activePointerId !== null || !canUndo.value)
    return
  // Sketches loaded from the URL have no edit history yet.
  const previous = undoStack.value.at(-1) ?? strokes.value.slice(0, -1)
  undoStack.value = undoStack.value.slice(0, -1)
  redoStack.value = [...redoStack.value, strokes.value]
  strokes.value = previous
  updateSketch()
}

function redo() {
  const next = redoStack.value.at(-1)
  if (activePointerId !== null || !next)
    return
  undoStack.value = [...undoStack.value, strokes.value]
  redoStack.value = redoStack.value.slice(0, -1)
  strokes.value = next
  updateSketch()
}

function clear() {
  resetGesture()
  eraserActive.value = false
  strokes.value = []
  undoStack.value = []
  redoStack.value = []
  updateSketch()
}

async function loadIndexForCurrentScope() {
  loadController?.abort()
  loadController = new AbortController()
  const signal = loadController.signal

  const id = collectionId.value
  const scopeKey = currentScopeKey.value
  if (!id)
    return

  loadedScopeKey.value = scopeKey
  indexing.value = true
  indexError.value = ''
  progress.value = null
  currentIndex.value = null

  try {
    if (id === 'all') {
      const merged = await loadAllSketchIndex(sketchAlgorithm.value, {
        signal,
        onUpdate: (idx, p) => {
          if (signal.aborted)
            return
          currentIndex.value = idx
          progress.value = p
          if (hasStrokes.value)
            runMatch()
        },
      })
      if (!signal.aborted && merged)
        currentIndex.value = merged
    }
    else if (id === 'favorited') {
      const merged = await loadFavoriteSketchIndex(favoritedEnabledIds.value, sketchAlgorithm.value, {
        signal,
        onUpdate: (idx, p) => {
          if (signal.aborted)
            return
          currentIndex.value = idx
          progress.value = p
          if (hasStrokes.value)
            runMatch()
        },
      })
      if (!signal.aborted && merged)
        currentIndex.value = merged
    }
    else if (id === 'recent') {
      const idx = await loadRecentSketchIndex(recentIconIds.value, sketchAlgorithm.value, signal)
      if (!signal.aborted)
        currentIndex.value = idx
    }
    else {
      const idx = await getCollectionSketchIndex(id, sketchAlgorithm.value, false)
      if (!signal.aborted) {
        currentIndex.value = idx
        progress.value = {
          doneSets: 1,
          totalSets: 1,
          iconCount: idx.ids.length,
          source: 'collection',
        }
      }
    }
  }
  catch (err) {
    if (!signal.aborted) {
      indexError.value = err instanceof Error
        ? err.message
        : 'Failed to load visual index'
      if (hasStrokes.value)
        sketchMatches.value = { matches: [] }
    }
  }
  finally {
    if (!signal.aborted) {
      indexing.value = false
      if (hasStrokes.value)
        runMatch()
    }
  }
}

watch(sketchQuery, (encoded) => {
  if (encoded === lastSyncedQuery)
    return
  lastSyncedQuery = encoded
  const decoded = decodeSketchQuery(encoded)
  resetGesture()
  strokes.value = decoded
  undoStack.value = []
  redoStack.value = []
  redrawCanvas()
  if (decoded.length) {
    ensureIndexLoaded()
    runMatch()
  }
  else {
    sketchMatches.value = null
    lastQueryMs.value = null
    matchCount.value = 0
  }
})

watch(currentScopeKey, () => {
  loadController?.abort()
  currentIndex.value = null
  loadedScopeKey.value = ''
  indexing.value = false
  progress.value = null
  sketchMatches.value = null
  if (hasStrokes.value)
    void loadIndexForCurrentScope()
})

watch([sketchFilterIds, hasTextSearch], () => {
  if (hasStrokes.value && currentIndex.value)
    runMatch()
})

watch([isDark, themeName, canvasSize], () => {
  nextTick(redrawCanvas)
})

watch([
  isFloatingWrap,
  canvasSize,
  collectionId,
  hasStrokes,
  themeName,
], () => {
  nextTick(() => {
    updateWrapSpacer()
    requestAnimationFrame(updateWrapSpacer)
  })
})

useEventListener('resize', updateWrapSpacer, { passive: true })

onKeyStroke(['z', 'Z', 'y', 'Y'], (e) => {
  if (activePointerId !== null || !(e.ctrlKey || e.metaKey))
    return
  const el = e.target as HTMLElement | null
  if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)))
    return
  const key = e.key.toLowerCase()
  if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey)) {
    if (!canRedo.value)
      return
    e.preventDefault()
    redo()
  }
  else if (key === 'z' && !e.shiftKey) {
    if (!canUndo.value)
      return
    e.preventDefault()
    undo()
  }
})

onMounted(() => {
  redrawCanvas()
  updateWrapSpacer()
  if (strokes.value.length)
    ensureIndexLoaded()
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(updateWrapSpacer)
    const main = boxRef.value?.closest('[data-slot="collection-main"]')
    if (main)
      resizeObserver.observe(main)
    const topMain = main?.querySelector('[data-slot="collection-top-main"]')
    if (topMain)
      resizeObserver.observe(topMain)
    if (boxRef.value)
      resizeObserver.observe(boxRef.value)
  }
})

onUnmounted(() => {
  loadController?.abort()
  resizeObserver?.disconnect()
  sketchMatches.value = null
  sketchWrap.value = { width: 0, height: 0 }
})
</script>

<template>
  <div
    class="sketch-anchor"
    :style="{ width: `${anchorWidth}px`, height: `${anchorHeight}px` }"
  >
    <div
      ref="boxRef"
      class="sketch-box"
      :class="{
        'sketch-box-floating': isFloatingWrap,
        'sketch-box-expanded': expanded,
      }"
      :data-sketch-expanded="expanded ? '' : undefined"
      :style="{ width: `${canvasSize}px`, height: `${canvasSize}px` }"
      role="region"
      aria-label="Draw to search icons"
      @transitionend="updateWrapSpacer"
    >
      <canvas
        ref="canvasRef"
        class="sketch-canvas"
        :class="{ 'sketch-canvas-erasing': eraserActive }"
        :style="{ width: `${canvasSize}px`, height: `${canvasSize}px` }"
        aria-label="Icon sketch canvas"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="finishGesture"
        @pointercancel="finishGesture"
        @lostpointercapture="finishGesture"
      />
      <div v-if="canUndo || canRedo" class="sketch-history-bar">
        <button
          type="button"
          class="sketch-icon-btn"
          aria-label="Undo last edit"
          data-tooltip="Undo (Ctrl+Z)"
          :disabled="!canUndo"
          @click="undo"
        >
          <span class="i-carbon-undo" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="sketch-icon-btn"
          aria-label="Redo edit"
          data-tooltip="Redo (Ctrl+Shift+Z)"
          :disabled="!canRedo"
          @click="redo"
        >
          <span class="i-carbon-redo" aria-hidden="true" />
        </button>
      </div>
      <div v-if="hasStrokes || eraserActive" class="sketch-edit-bar">
        <button
          type="button"
          class="sketch-icon-btn"
          aria-label="Eraser"
          data-tooltip="Eraser"
          :aria-pressed="eraserActive"
          @click="eraserActive = !eraserActive"
        >
          <span class="i-carbon-erase" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="sketch-icon-btn"
          aria-label="Clear canvas"
          data-tooltip="Clear"
          :disabled="!hasStrokes"
          @click="clear"
        >
          <span class="i-carbon-trash-can" aria-hidden="true" />
        </button>
      </div>
      <button
        type="button"
        class="sketch-icon-btn sketch-expand-btn"
        :aria-label="expanded ? 'Make canvas smaller' : 'Make canvas larger'"
        :data-tooltip="expanded ? 'Smaller' : 'Larger'"
        :aria-pressed="expanded"
        @click="expanded = !expanded"
      >
        <span :class="expanded ? 'i-carbon-minimize' : 'i-carbon-maximize'" aria-hidden="true" />
      </button>
      <span class="sketch-status" aria-live="polite">
        {{ statusText }}
      </span>
    </div>
  </div>
</template>

<style scoped>
.sketch-anchor {
  position: relative;
  flex: none;
  transition:
    width 0.15s ease,
    height 0.15s ease;
}

.sketch-box {
  position: relative;
  border: 1px solid var(--k-line);
  border-radius: var(--k-radius);
  background: color-mix(in srgb, var(--k-raised) 82%, transparent);
  backdrop-filter: blur(16px) saturate(160%);
  color: var(--k-fg);
  overflow: hidden;
  transition:
    width 0.15s ease,
    height 0.15s ease,
    border-color 0.15s;

  @media (min-width: 768px) {
    border-top: 0;
    border-right: 0;
    border-radius: 0 0 0 var(--k-radius);
  }
}

.sketch-box-floating {
  position: absolute;
  top: 0;
  right: 0;
  z-index: 15;
}

.sketch-box-floating.sketch-box-expanded {
  border-color: color-mix(in srgb, var(--k-accent) 55%, var(--k-line));
}

.sketch-box:hover {
  border-color: color-mix(in srgb, var(--k-accent) 55%, var(--k-line));
}

.sketch-canvas {
  display: block;
  color: var(--k-fg);
  cursor: crosshair;
  touch-action: none;
  user-select: none;
}

.sketch-canvas-erasing {
  cursor: cell;
}

.sketch-history-bar,
.sketch-edit-bar {
  position: absolute;
  top: 6px;
  display: flex;
  align-items: center;
  gap: 2px;
}

.sketch-history-bar {
  left: 6px;
}

.sketch-edit-bar {
  right: 6px;
}

.sketch-icon-btn {
  display: inline-grid;
  place-items: center;
  width: 36px;
  height: 36px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: color-mix(in srgb, var(--k-raised) 85%, transparent);
  color: var(--k-fg);
  font-size: 1rem;
  opacity: 0.7;
  cursor: pointer;
  transition:
    opacity 0.15s,
    color 0.15s,
    background-color 0.15s;

  @media (min-width: 768px) {
    width: 24px;
    height: 24px;
    border-radius: 4px;
    font-size: 0.875rem;
    opacity: 0.6;
  }

  @media (pointer: coarse) {
    width: 36px;
    height: 36px;
    border-radius: 6px;
    font-size: 1rem;
    opacity: 0.7;
  }

  @media (max-width: 195px) {
    width: 30px;
  }
}

.sketch-expand-btn {
  position: absolute;
  bottom: 6px;
  left: 6px;
}

.sketch-icon-btn:hover:not(:disabled) {
  opacity: 1;
  background: color-mix(in srgb, var(--k-fg) 8%, transparent);
}

.sketch-icon-btn:disabled {
  opacity: 0.25;
  cursor: not-allowed;
}

.sketch-icon-btn[aria-pressed='true'] {
  opacity: 1;
  color: var(--k-accent);
  background: color-mix(in srgb, var(--k-accent) 14%, transparent);
}

.sketch-status {
  position: absolute;
  right: 8px;
  bottom: 10px;
  left: 46px;
  color: var(--k-muted);
  font-family: var(--k-font-mono);
  font-size: 0.6875rem;
  line-height: 1.2;
  text-align: right;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
  user-select: none;

  @media (min-width: 768px) {
    bottom: 6px;
    left: 34px;
  }

  @media (pointer: coarse) {
    bottom: 10px;
    left: 46px;
  }
}
</style>
