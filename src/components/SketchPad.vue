<script setup lang="ts">
import type { SketchAlgorithm, SketchIndex, Stroke } from '../sketch-match'
import type { SketchLoadProgress } from '../utils/sketch-search'
import { IconSetKey } from '../hooks'
import { matchStrokes } from '../sketch-match'
import { isDark, recentIconIds, themeName } from '../store'
import {
  getCollectionSketchIndex,
  loadAllSketchIndex,
  loadRecentSketchIndex,
} from '../utils/sketch-search'

const CANVAS_SIZE = 156
const MATCH_LIMIT = 150

const ALGORITHMS: { value: SketchAlgorithm, label: string }[] = [
  { value: 'hybrid', label: 'Hybrid' },
  { value: 'hog', label: 'HOG' },
  { value: 'distance-grid', label: 'Distance' },
  { value: 'dhash', label: 'dHash' },
]

const { collectionId, sketchMatches } = inject(IconSetKey)!

const canvasRef = ref<HTMLCanvasElement | null>(null)
const strokes = ref<Stroke[]>([])
const activeStroke = ref<Stroke | null>(null)
const algorithm = ref<SketchAlgorithm>('hybrid')
const mirror = ref(false)
const rotate = ref(false)

const currentIndex = shallowRef<SketchIndex | null>(null)
const indexing = ref(false)
const indexError = ref('')
const progress = ref<SketchLoadProgress | null>(null)
const lastQueryMs = ref<number | null>(null)
const matchCount = ref(0)

let loadController: AbortController | null = null

const hasStrokes = computed(() => strokes.value.length > 0 || Boolean(activeStroke.value))

const statusText = computed(() => {
  if (indexError.value)
    return indexError.value
  if (indexing.value && progress.value) {
    const p = progress.value
    if (p.source === 'progressive')
      return `Indexing ${p.doneSets}/${p.totalSets} sets (${p.iconCount.toLocaleString()} icons)…`
    return `Indexing ${p.iconCount.toLocaleString()} icons…`
  }
  if (indexing.value)
    return 'Preparing visual index…'
  if (!hasStrokes.value) {
    const total = currentIndex.value?.ids.length ?? 0
    return total > 0
      ? `Draw a shape to search ${total.toLocaleString()} icons`
      : 'Draw a shape to search icons'
  }
  if (lastQueryMs.value != null)
    return `${matchCount.value} matches in ${lastQueryMs.value.toFixed(1)} ms`
  return ''
})

function getCanvasPoint(event: PointerEvent) {
  const canvas = canvasRef.value!
  const rect = canvas.getBoundingClientRect()
  const scaleX = CANVAS_SIZE / Math.max(1, rect.width)
  const scaleY = CANVAS_SIZE / Math.max(1, rect.height)
  return {
    x: (event.clientX - rect.left) * scaleX,
    y: (event.clientY - rect.top) * scaleY,
  }
}

function redrawCanvas() {
  const canvas = canvasRef.value
  if (!canvas)
    return
  const ctx = canvas.getContext('2d')
  if (!ctx)
    return

  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const pixelSize = Math.round(CANVAS_SIZE * dpr)
  if (canvas.width !== pixelSize || canvas.height !== pixelSize) {
    canvas.width = pixelSize
    canvas.height = pixelSize
  }

  ctx.save()
  ctx.scale(dpr, dpr)
  ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE)

  const styles = getComputedStyle(canvas)
  const fg = styles.color || '#111827'
  const line = styles.getPropertyValue('--k-line').trim() || 'rgba(136, 136, 136, 0.25)'

  // Safe-area guide and subtle center crosshairs
  const inset = 18
  ctx.strokeStyle = line
  ctx.lineWidth = 1
  ctx.setLineDash([4, 4])
  ctx.strokeRect(inset, inset, CANVAS_SIZE - inset * 2, CANVAS_SIZE - inset * 2)
  ctx.beginPath()
  ctx.moveTo(CANVAS_SIZE / 2, inset)
  ctx.lineTo(CANVAS_SIZE / 2, CANVAS_SIZE - inset)
  ctx.moveTo(inset, CANVAS_SIZE / 2)
  ctx.lineTo(CANVAS_SIZE - inset, CANVAS_SIZE / 2)
  ctx.stroke()
  ctx.setLineDash([])

  // Render strokes
  const allStrokes = activeStroke.value
    ? [...strokes.value, activeStroke.value]
    : strokes.value

  ctx.strokeStyle = fg
  ctx.fillStyle = fg
  ctx.lineWidth = 5
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  for (const stroke of allStrokes) {
    const pts = stroke.points
    if (!pts.length)
      continue
    if (pts.length === 1) {
      ctx.beginPath()
      ctx.arc(pts[0].x, pts[0].y, 2.5, 0, Math.PI * 2)
      ctx.fill()
      continue
    }
    ctx.beginPath()
    ctx.moveTo(pts[0].x, pts[0].y)
    for (let i = 1; i < pts.length; i++)
      ctx.lineTo(pts[i].x, pts[i].y)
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

  const t0 = performance.now()
  const results = matchStrokes(index, allStrokes, {
    limit: MATCH_LIMIT,
    mirror: mirror.value,
    rotate: rotate.value,
  })
  lastQueryMs.value = performance.now() - t0
  matchCount.value = results.length
  sketchMatches.value = results.map(r => r.id)
}

const throttledMatch = useThrottleFn(runMatch, 45, true)

function onPointerDown(event: PointerEvent) {
  if (event.button !== 0 && event.pointerType === 'mouse')
    return
  const canvas = canvasRef.value
  if (!canvas)
    return
  event.preventDefault()
  canvas.setPointerCapture(event.pointerId)
  activeStroke.value = {
    points: [
      getCanvasPoint(event),
    ],
  }
  redrawCanvas()
}

function onPointerMove(event: PointerEvent) {
  if (!activeStroke.value)
    return
  const pt = getCanvasPoint(event)
  const pts = activeStroke.value.points
  const last = pts[pts.length - 1]
  if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 2) {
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
  if (!id)
    return

  indexing.value = true
  indexError.value = ''
  progress.value = null
  currentIndex.value = null

  try {
    if (id === 'all') {
      const merged = await loadAllSketchIndex(algorithm.value, {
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
      const idx = await loadRecentSketchIndex(recentIconIds.value, algorithm.value, signal)
      if (!signal.aborted)
        currentIndex.value = idx
    }
    else {
      const idx = await getCollectionSketchIndex(id, algorithm.value, false)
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

watch([collectionId, algorithm], () => {
  void loadIndexForCurrentScope()
}, { immediate: true })

watch([mirror, rotate], () => {
  if (hasStrokes.value)
    runMatch()
})

watch([isDark, themeName], () => {
  nextTick(redrawCanvas)
})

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
})

onUnmounted(() => {
  loadController?.abort()
  sketchMatches.value = null
})
</script>

<template>
  <div class="sketch-pad" role="region" aria-label="Draw to search icons">
    <div class="sketch-canvas-wrap">
      <canvas
        ref="canvasRef"
        class="sketch-canvas"
        :style="{ width: `${CANVAS_SIZE}px`, height: `${CANVAS_SIZE}px` }"
        aria-label="Icon sketch canvas"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="finishStroke"
        @pointercancel="finishStroke"
      />
    </div>
    <div class="sketch-controls">
      <div class="sketch-row">
        <button
          type="button"
          class="sketch-btn"
          title="Undo last stroke (Ctrl+Z)"
          :disabled="!strokes.length"
          @click="undo"
        >
          <span class="sketch-btn-icon i-carbon-undo" aria-hidden="true" />
          <span>Undo</span>
        </button>
        <button
          type="button"
          class="sketch-btn"
          title="Clear canvas"
          :disabled="!hasStrokes"
          @click="clear"
        >
          <span class="sketch-btn-icon i-carbon-erase" aria-hidden="true" />
          <span>Clear</span>
        </button>
        <button
          type="button"
          class="sketch-btn"
          title="Also match horizontally mirrored icons"
          :aria-pressed="mirror"
          @click="mirror = !mirror"
        >
          <span class="sketch-btn-icon i-carbon-reflect-horizontal" aria-hidden="true" />
          <span>Mirror</span>
        </button>
        <button
          type="button"
          class="sketch-btn"
          title="Also match 90° rotated icons"
          :aria-pressed="rotate"
          @click="rotate = !rotate"
        >
          <span class="sketch-btn-icon i-carbon-rotate-clockwise" aria-hidden="true" />
          <span>Rotate 90°</span>
        </button>
      </div>
      <div class="sketch-row" role="group" aria-label="Matching algorithm">
        <span class="sketch-label">Matcher</span>
        <button
          v-for="item in ALGORITHMS"
          :key="item.value"
          type="button"
          class="sketch-chip"
          :aria-pressed="algorithm === item.value"
          @click="algorithm = item.value"
        >
          {{ item.label }}
        </button>
      </div>
      <p class="sketch-status" aria-live="polite">
        {{ statusText }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.sketch-pad {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px;
  padding: 12px 16px;
  border: 1px solid var(--k-line);
  border-radius: 0 0 var(--k-radius) var(--k-radius);
  background: var(--k-raised);
  color: var(--k-fg);

  @media (max-width: 767.9px) {
    border-radius: var(--k-radius);
  }
}

.sketch-canvas-wrap {
  flex: none;
}

.sketch-canvas {
  display: block;
  border: 1px solid var(--k-line);
  border-radius: var(--k-radius);
  background: var(--k-surface);
  color: var(--k-fg);
  cursor: crosshair;
  touch-action: none;
  user-select: none;
}

.sketch-controls {
  display: flex;
  flex: 1 1 220px;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.sketch-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.sketch-label {
  margin-right: 4px;
  color: var(--k-muted);
  font-size: 0.75rem;
}

.sketch-btn,
.sketch-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border: 1px solid var(--k-line);
  border-radius: var(--k-radius);
  background: var(--k-surface);
  color: var(--k-fg);
  font-size: 0.8125rem;
  line-height: 1.4;
  cursor: pointer;
  transition:
    border-color 0.15s,
    color 0.15s,
    background-color 0.15s;
}

.sketch-btn-icon {
  width: 1em;
  height: 1em;
  flex: none;
}

.sketch-btn:hover:not(:disabled),
.sketch-chip:hover:not(:disabled) {
  border-color: var(--k-accent);
  color: var(--k-accent);
}

.sketch-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.sketch-btn[aria-pressed='true'],
.sketch-chip[aria-pressed='true'] {
  border-color: var(--k-accent);
  background: color-mix(in srgb, var(--k-accent) 12%, var(--k-surface));
  color: var(--k-accent);
}

.sketch-status {
  margin: 0;
  color: var(--k-muted);
  font-family: var(--k-font-mono);
  font-size: 0.75rem;
}
</style>
