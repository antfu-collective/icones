<script setup lang="ts">
import type { SketchIndex, Stroke } from '../sketch-match'
import type { SketchLoadProgress } from '../utils/sketch-search'
import { IconSetKey } from '../hooks'
import { matchStrokes } from '../sketch-match'
import { isDark, recentIconIds, sketchAlgorithm, themeName } from '../store'
import {
  getCollectionSketchIndex,
  loadAllSketchIndex,
  loadRecentSketchIndex,
} from '../utils/sketch-search'

const COMPACT_SIZE = 180
const EXPANDED_SIZE = 300
const MATCH_LIMIT = 150

const { collectionId, sketchMatches, sketchWrap, canWrapIcons, closeDraw } = inject(IconSetKey)!

const boxRef = ref<HTMLElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
// Strokes stored in normalized [0, 1] canvas coordinates so resizing preserves drawings cleanly
const strokes = ref<Stroke[]>([])
const activeStroke = ref<Stroke | null>(null)
const mirror = ref(false)
const rotate = ref(false)
const expanded = ref(false)

const currentIndex = shallowRef<SketchIndex | null>(null)
const loadedScopeKey = ref('')
const indexing = ref(false)
const indexError = ref('')
const progress = ref<SketchLoadProgress | null>(null)
const lastQueryMs = ref<number | null>(null)
const matchCount = ref(0)

let loadController: AbortController | null = null
let resizeObserver: ResizeObserver | null = null

const canvasSize = computed(() => expanded.value
  ? EXPANDED_SIZE
  : COMPACT_SIZE)
const isFloatingWrap = computed(() => canWrapIcons.value)
const anchorWidth = computed(() => canvasSize.value)
const anchorHeight = computed(() => isFloatingWrap.value
  ? 0
  : canvasSize.value)
const hasStrokes = computed(() => strokes.value.length > 0 || Boolean(activeStroke.value))
const currentScopeKey = computed(() => `${collectionId.value}:${sketchAlgorithm.value}`)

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
    return `${matchCount.value} · ${lastQueryMs.value.toFixed(1)} ms`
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
  const gridStyle = getComputedStyle(grid)
  const padRight = Number.parseFloat(gridStyle.paddingRight) || 0
  const padTop = Number.parseFloat(gridStyle.paddingTop) || 0
  const contentRight = gridRect.right - padRight
  const contentTop = gridRect.top + padTop

  // Compute exact overlap between the 300px canvas bottom overhang and the icon grid content box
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
  const topInset = 28
  const sideInset = Math.round(size * 0.1)
  const bottomInset = 22
  const boxW = size - sideInset * 2
  const boxH = size - topInset - bottomInset
  ctx.strokeStyle = line
  ctx.lineWidth = 1
  ctx.setLineDash([3, 3])
  ctx.strokeRect(sideInset, topInset, boxW, boxH)
  ctx.beginPath()
  ctx.moveTo(sideInset + boxW / 2, topInset)
  ctx.lineTo(sideInset + boxW / 2, topInset + boxH)
  ctx.moveTo(sideInset, topInset + boxH / 2)
  ctx.lineTo(sideInset + boxW, topInset + boxH / 2)
  ctx.stroke()
  ctx.setLineDash([])

  const allStrokes = activeStroke.value
    ? [...strokes.value, activeStroke.value]
    : strokes.value

  ctx.strokeStyle = fg
  ctx.fillStyle = fg
  ctx.lineWidth = expanded.value ? 6 : 4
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

  // Scale normalized [0, 1] points to [0, 100] for rasterizeStrokes
  const scaled: Stroke[] = allStrokes.map(s => ({
    points: s.points.map(p => ({ x: p.x * 100, y: p.y * 100 })),
  }))

  const t0 = performance.now()
  const results = matchStrokes(index, scaled, {
    limit: MATCH_LIMIT,
    mirror: mirror.value,
    rotate: rotate.value,
  })
  lastQueryMs.value = performance.now() - t0
  matchCount.value = results.length
  sketchMatches.value = results.map(r => r.id)
}

const throttledMatch = useThrottleFn(runMatch, 45, true)

function ensureIndexLoaded() {
  if (loadedScopeKey.value === currentScopeKey.value && (currentIndex.value || indexing.value))
    return
  void loadIndexForCurrentScope()
}

function onPointerDown(event: PointerEvent) {
  if (event.button !== 0 && event.pointerType === 'mouse')
    return
  const canvas = canvasRef.value
  if (!canvas)
    return
  event.preventDefault()
  ensureIndexLoaded()
  canvas.setPointerCapture(event.pointerId)
  activeStroke.value = {
    points: [
      getNormalizedPoint(event),
    ],
  }
  redrawCanvas()
}

function onPointerMove(event: PointerEvent) {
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

function finishStroke(event: PointerEvent) {
  if (!activeStroke.value)
    return
  const canvas = canvasRef.value
  if (canvas?.hasPointerCapture(event.pointerId))
    canvas.releasePointerCapture(event.pointerId)
  strokes.value = [...strokes.value, activeStroke.value]
  activeStroke.value = null
  redrawCanvas()
  runMatch()
}

function undo() {
  if (!strokes.value.length)
    return
  strokes.value = strokes.value.slice(0, -1)
  redrawCanvas()
  runMatch()
}

function clear() {
  strokes.value = []
  activeStroke.value = null
  sketchMatches.value = null
  lastQueryMs.value = null
  matchCount.value = 0
  redrawCanvas()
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

// Re-index automatically if the user switches collection or algorithm while strokes are active
watch([collectionId, sketchAlgorithm], () => {
  loadController?.abort()
  currentIndex.value = null
  loadedScopeKey.value = ''
  indexing.value = false
  progress.value = null
  if (hasStrokes.value)
    void loadIndexForCurrentScope()
})

watch([mirror, rotate], () => {
  if (hasStrokes.value)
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

onKeyStroke(['z', 'Z'], (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || !strokes.value.length)
    return
  const el = e.target as HTMLElement | null
  if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)))
    return
  e.preventDefault()
  undo()
})

onMounted(() => {
  redrawCanvas()
  updateWrapSpacer()
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(updateWrapSpacer)
    const main = boxRef.value?.closest('[data-slot="collection-main"]')
    if (main)
      resizeObserver.observe(main)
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
      :style="{ width: `${canvasSize}px`, height: `${canvasSize}px` }"
      role="region"
      aria-label="Draw to search icons"
      @transitionend="updateWrapSpacer"
    >
      <canvas
        ref="canvasRef"
        class="sketch-canvas"
        :style="{ width: `${canvasSize}px`, height: `${canvasSize}px` }"
        aria-label="Icon sketch canvas"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="finishStroke"
        @pointercancel="finishStroke"
      />
      <div class="sketch-toolbar" role="toolbar" aria-label="Canvas actions">
        <button
          v-if="strokes.length"
          type="button"
          class="sketch-icon-btn"
          aria-label="Undo last stroke"
          title="Undo (Ctrl+Z)"
          @click="undo"
        >
          <span class="i-carbon-undo" aria-hidden="true" />
        </button>
        <button
          v-if="hasStrokes"
          type="button"
          class="sketch-icon-btn"
          aria-label="Clear canvas"
          title="Clear"
          @click="clear"
        >
          <span class="i-carbon-erase" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="sketch-icon-btn"
          aria-label="Match horizontally mirrored icons"
          title="Mirror"
          :aria-pressed="mirror"
          @click="mirror = !mirror"
        >
          <span class="i-carbon-reflect-horizontal" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="sketch-icon-btn"
          aria-label="Match 90 degree rotated icons"
          title="Rotate 90°"
          :aria-pressed="rotate"
          @click="rotate = !rotate"
        >
          <span class="i-carbon-rotate-clockwise" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="sketch-icon-btn"
          :aria-label="expanded ? 'Make canvas smaller' : 'Make canvas larger'"
          :title="expanded ? 'Smaller' : 'Larger'"
          :aria-pressed="expanded"
          @click="expanded = !expanded"
        >
          <span :class="expanded ? 'i-carbon-minimize' : 'i-carbon-maximize'" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="sketch-icon-btn"
          aria-label="Close drawing canvas"
          title="Close"
          @click="closeDraw"
        >
          <span class="i-carbon-close" aria-hidden="true" />
        </button>
      </div>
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
  background: var(--k-raised);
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

.sketch-toolbar {
  position: absolute;
  top: 4px;
  right: 4px;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: calc(var(--k-radius) - 2px);
  background: color-mix(in srgb, var(--k-raised) 88%, transparent);
  backdrop-filter: blur(4px);
}

.sketch-icon-btn {
  display: inline-grid;
  place-items: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--k-fg);
  font-size: 0.875rem;
  opacity: 0.6;
  cursor: pointer;
  transition:
    opacity 0.15s,
    color 0.15s,
    background-color 0.15s;
}

.sketch-icon-btn:hover {
  opacity: 1;
  background: color-mix(in srgb, var(--k-fg) 8%, transparent);
}

.sketch-icon-btn[aria-pressed='true'] {
  opacity: 1;
  color: var(--k-accent);
  background: color-mix(in srgb, var(--k-accent) 14%, transparent);
}

.sketch-status {
  position: absolute;
  right: 6px;
  bottom: 4px;
  left: 6px;
  color: var(--k-muted);
  font-family: var(--k-font-mono);
  font-size: 0.6875rem;
  line-height: 1.2;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
  user-select: none;
}
</style>
