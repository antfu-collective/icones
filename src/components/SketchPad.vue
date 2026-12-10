<script setup lang="ts">
import type { Stroke, StrokePoint } from 'sketch-svg-match'
import type { SketchSearchResult } from '../utils/sketch-groups'
import type { SketchIndexSource, SketchLoadProgress } from '../utils/sketch-search'
import { enabledCollections } from '../data'
import { IconSetKey } from '../hooks'
import { isDark, isFavoritedCollection, recentIconIds, savedLicenseIds, sketchAlgorithm, themeName } from '../store'
import { eraseSketchStrokes } from '../utils/sketch-eraser'
import SketchMatchWorker from '../utils/sketch-match-worker?worker'
import {
  areSketchSearchResultsEqual,
  createAdaptiveSketchScheduler,
  createWorkerSketchMatcher,
} from '../utils/sketch-matcher'
import { decodeSketchQuery, encodeSketchStrokes } from '../utils/sketch-query'
import {
  getCollectionSketchIndex,
  loadAllSketchIndex,
  loadFavoriteSketchIndex,
  loadRecentSketchIndex,
} from '../utils/sketch-search'

const COMPACT_SIZE = 180
const EXPANDED_SIZE = 300
const MIN_POINT_DISTANCE = 0.008
const ACTIVE_MOTION_WINDOW_MS = 140

const sketchMatcher = createWorkerSketchMatcher(() => new SketchMatchWorker({ name: 'IconesSketchMatchWorker' }))
const adaptiveScheduler = createAdaptiveSketchScheduler()

let afterPaintChannel: MessageChannel | null = null
const afterPaintQueue: (() => void)[] = []

function scheduleAfterPaint(callback: () => void) {
  if (typeof MessageChannel === 'undefined') {
    setTimeout(callback, 0)
    return
  }
  if (!afterPaintChannel) {
    afterPaintChannel = new MessageChannel()
    afterPaintChannel.port1.onmessage = () => {
      const next = afterPaintQueue.shift()
      next?.()
    }
  }
  afterPaintQueue.push(callback)
  afterPaintChannel.port2.postMessage(null)
}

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
const isDrawing = ref(false)
const eraserActive = shallowRef(false)
const expanded = ref(false)

// Keep the in-progress stroke non-reactive so high-frequency pointer sampling avoids Proxy overhead
let activeStroke: { points: StrokePoint[] } | null = null
let activePointerId: number | null = null
let eraseDrag: { initialStrokes: Stroke[], lastPoint: StrokePoint } | null = null
let gestureRect: DOMRect | null = null
let cachedFg = '#111827'
let cachedLine = 'rgba(136, 136, 136, 0.25)'
let redrawRaf: number | undefined

let matchTimer: ReturnType<typeof setTimeout> | undefined
let lastMatchDispatchAt = 0
let lastPointerMoveAt = 0
let matchInFlight = false
let pendingMatch: { immediate: boolean } | null = null
let dispatchGeneration = 0
let strokeRevision = 0
let deferredResult: { result: SketchSearchResult, elapsedMs: number, generation: number, revision: number } | null = null
let measuringCommit = false
let isUnmounted = false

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
const hasStrokes = computed(() => strokes.value.length > 0 || isDrawing.value)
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

function invalidateGestureRect() {
  gestureRect = null
}

function updateWrapSpacer() {
  invalidateGestureRect()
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

function getCanvasRect(): DOMRect | null {
  if (!gestureRect)
    gestureRect = canvasRef.value?.getBoundingClientRect() ?? null
  return gestureRect
}

function pointFromClient(clientX: number, clientY: number, rect: DOMRect): StrokePoint {
  return {
    x: (clientX - rect.left) / Math.max(1, rect.width),
    y: (clientY - rect.top) / Math.max(1, rect.height),
  }
}

function getCoalescedPointerEvents(event: PointerEvent): readonly PointerEvent[] {
  const coalesced = event.getCoalescedEvents?.()
  return coalesced && coalesced.length > 0
    ? coalesced
    : [event]
}

function refreshCanvasColors() {
  const canvas = canvasRef.value
  if (!canvas)
    return
  const styles = getComputedStyle(canvas)
  cachedFg = styles.color || '#111827'
  cachedLine = styles.getPropertyValue('--k-line').trim() || 'rgba(136, 136, 136, 0.25)'
}

function cancelScheduledRedraw() {
  if (redrawRaf !== undefined) {
    cancelAnimationFrame(redrawRaf)
    redrawRaf = undefined
  }
}

function scheduleRedraw() {
  if (typeof requestAnimationFrame === 'undefined') {
    redrawCanvas()
    return
  }
  if (redrawRaf !== undefined)
    return
  redrawRaf = requestAnimationFrame(() => {
    redrawRaf = undefined
    redrawCanvas()
  })
}

function redrawCanvas() {
  cancelScheduledRedraw()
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

  // Subtle safe-area guide and crosshairs
  const inset = Math.round(size * 0.11)
  const boxSize = size - inset * 2
  ctx.strokeStyle = cachedLine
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

  const allStrokes = activeStroke
    ? [...strokes.value, activeStroke]
    : strokes.value

  ctx.strokeStyle = cachedFg
  ctx.fillStyle = cachedFg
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
    if (pts.length === 2) {
      ctx.lineTo(pts[1].x * size, pts[1].y * size)
    }
    else {
      for (let i = 1; i < pts.length - 1; i++) {
        const xc = (pts[i].x + pts[i + 1].x) * 0.5 * size
        const yc = (pts[i].y + pts[i + 1].y) * 0.5 * size
        ctx.quadraticCurveTo(pts[i].x * size, pts[i].y * size, xc, yc)
      }
      const last = pts[pts.length - 1]
      ctx.lineTo(last.x * size, last.y * size)
    }
    ctx.stroke()
  }

  ctx.restore()
}

function cancelMatchTimer() {
  if (matchTimer !== undefined) {
    clearTimeout(matchTimer)
    matchTimer = undefined
  }
}

function commitMatches(result: SketchSearchResult, elapsedMs: number) {
  deferredResult = null
  lastQueryMs.value = elapsedMs
  matchCount.value = result.matches.length
  if (areSketchSearchResultsEqual(sketchMatches.value, result))
    return

  if (measuringCommit) {
    sketchMatches.value = result
    return
  }

  measuringCommit = true
  const flushStart = performance.now()
  sketchMatches.value = result
  void nextTick(() => {
    const flushMs = performance.now() - flushStart
    if (isUnmounted) {
      measuringCommit = false
      return
    }
    if (typeof requestAnimationFrame === 'undefined') {
      measuringCommit = false
      adaptiveScheduler.recordMetrics({ commitMs: flushMs })
      return
    }
    requestAnimationFrame(() => {
      if (isUnmounted) {
        measuringCommit = false
        return
      }
      const paintStart = performance.now()
      scheduleAfterPaint(() => {
        measuringCommit = false
        if (isUnmounted)
          return
        const paintMs = performance.now() - paintStart
        adaptiveScheduler.recordMetrics({ commitMs: flushMs + paintMs })
      })
    })
  })
}

function flushPendingMatch() {
  const next = pendingMatch
  if (!next)
    return
  pendingMatch = null
  if (next.immediate)
    dispatchMatch(true)
  else
    scheduleLiveMatch()
}

function dispatchMatch(immediate: boolean) {
  cancelMatchTimer()
  const index = currentIndex.value
  const allStrokes = activeStroke
    ? [...strokes.value, activeStroke]
    : strokes.value

  if (!allStrokes.length) {
    deferredResult = null
    pendingMatch = null
    sketchMatches.value = null
    lastQueryMs.value = null
    matchCount.value = 0
    return
  }
  if (!index)
    return

  if (
    deferredResult
    && deferredResult.generation === dispatchGeneration
    && deferredResult.revision === strokeRevision
  ) {
    const ready = deferredResult
    commitMatches(ready.result, ready.elapsedMs)
    return
  }

  if (matchInFlight) {
    pendingMatch = {
      immediate: immediate || Boolean(pendingMatch?.immediate),
    }
    return
  }

  const scaled: Stroke[] = allStrokes.map(s => ({
    points: s.points.map(p => ({ x: p.x * 100, y: p.y * 100 })),
  }))

  const generation = dispatchGeneration
  const revision = strokeRevision
  matchInFlight = true
  lastMatchDispatchAt = performance.now()

  void sketchMatcher.matchGrouped(index, scaled, {
    filterIds: sketchFilterIds.value,
    includeBelowMinScore: hasTextSearch.value,
  })
    .then((result) => {
      matchInFlight = false
      if (isUnmounted || generation !== dispatchGeneration) {
        flushPendingMatch()
        return
      }

      adaptiveScheduler.recordMetrics({ matchMs: result.elapsedMs })

      // If the user already finished the gesture while this intermediate match was in flight,
      // skip flashing stale mid-stroke results and run the final match immediately.
      if (pendingMatch?.immediate && activePointerId === null) {
        flushPendingMatch()
        return
      }

      const payload: SketchSearchResult = {
        matches: result.matches,
        groupTotals: result.groupTotals,
      }
      const policy = adaptiveScheduler.getPolicy()
      const activelyMoving = activePointerId !== null
        && (performance.now() - lastPointerMoveAt) < ACTIVE_MOTION_WINDOW_MS

      if (activelyMoving && policy.deferMidStrokeCommit) {
        deferredResult = {
          result: payload,
          elapsedMs: result.elapsedMs,
          generation,
          revision,
        }
        scheduleLiveMatch()
      }
      else {
        commitMatches(payload, result.elapsedMs)
      }

      flushPendingMatch()
    })
    .catch(() => {
      matchInFlight = false
      if (!isUnmounted)
        flushPendingMatch()
    })
}

function scheduleLiveMatch() {
  const policy = adaptiveScheduler.getPolicy()
  if (policy.mode === 'debounce') {
    cancelMatchTimer()
    matchTimer = setTimeout(() => {
      matchTimer = undefined
      dispatchMatch(false)
    }, policy.delayMs)
    return
  }

  if (matchTimer !== undefined)
    return
  const elapsed = performance.now() - lastMatchDispatchAt
  const wait = lastMatchDispatchAt > 0
    ? Math.max(16, policy.delayMs - elapsed)
    : policy.delayMs
  matchTimer = setTimeout(() => {
    matchTimer = undefined
    dispatchMatch(false)
  }, wait)
}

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
  lastPointerMoveAt = performance.now()
  canvas.setPointerCapture(event.pointerId)
  gestureRect = canvas.getBoundingClientRect()
  const point = pointFromClient(event.clientX, event.clientY, gestureRect)
  if (eraserActive.value) {
    eraseDrag = { initialStrokes: strokes.value, lastPoint: point }
    if (eraseTo(point)) {
      strokeRevision++
      scheduleRedraw()
      scheduleLiveMatch()
    }
    return
  }
  ensureIndexLoaded()
  activeStroke = {
    points: [point],
  }
  isDrawing.value = true
  strokeRevision++
  scheduleRedraw()
}

function eraseTo(point: StrokePoint): boolean {
  if (!eraseDrag)
    return false
  // The eraser and the ink each contribute half the brush width to the clipping distance.
  const clipRadius = strokeWidth.value / canvasSize.value
  const remaining = eraseSketchStrokes(strokes.value, eraseDrag.lastPoint, point, clipRadius)
  eraseDrag.lastPoint = point
  if (remaining === strokes.value)
    return false
  strokes.value = remaining
  return true
}

function onPointerMove(event: PointerEvent) {
  if (activePointerId !== event.pointerId)
    return
  const rect = getCanvasRect()
  if (!rect)
    return
  lastPointerMoveAt = performance.now()
  const samples = getCoalescedPointerEvents(event)

  if (eraseDrag) {
    let changed = false
    for (const sample of samples) {
      if (eraseTo(pointFromClient(sample.clientX, sample.clientY, rect)))
        changed = true
    }
    if (changed) {
      strokeRevision++
      scheduleRedraw()
      scheduleLiveMatch()
    }
    return
  }

  if (!activeStroke)
    return

  const pts = activeStroke.points
  let added = false
  for (const sample of samples) {
    const pt = pointFromClient(sample.clientX, sample.clientY, rect)
    const last = pts[pts.length - 1]
    if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= MIN_POINT_DISTANCE) {
      pts.push(pt)
      added = true
    }
  }
  if (added) {
    strokeRevision++
    scheduleRedraw()
    scheduleLiveMatch()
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
  activeStroke = null
  isDrawing.value = false
  gestureRect = null
  const canvas = canvasRef.value
  if (pointerId !== null && canvas?.hasPointerCapture(pointerId))
    canvas.releasePointerCapture(pointerId)
}

function updateSketch(invalidateGeneration = false) {
  if (invalidateGeneration) {
    dispatchGeneration++
    deferredResult = null
    pendingMatch = null
  }
  redrawCanvas()
  dispatchMatch(true)
  syncQueryFromStrokes()
}

function finishGesture(event: PointerEvent) {
  if (activePointerId !== event.pointerId)
    return
  const previous = eraseDrag?.initialStrokes ?? strokes.value
  if (eraseDrag && event.type === 'pointerup') {
    const rect = getCanvasRect()
    if (rect && eraseTo(pointFromClient(event.clientX, event.clientY, rect)))
      strokeRevision++
  }
  if (activeStroke)
    strokes.value = [...strokes.value, activeStroke]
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
  strokeRevision++
  updateSketch(true)
}

function redo() {
  const next = redoStack.value.at(-1)
  if (activePointerId !== null || !next)
    return
  undoStack.value = [...undoStack.value, strokes.value]
  redoStack.value = redoStack.value.slice(0, -1)
  strokes.value = next
  strokeRevision++
  updateSketch(true)
}

function clear() {
  resetGesture()
  cancelMatchTimer()
  eraserActive.value = false
  strokes.value = []
  undoStack.value = []
  redoStack.value = []
  strokeRevision++
  updateSketch(true)
}

function onIndexUpdated() {
  deferredResult = null
  if (!hasStrokes.value)
    return
  if (activePointerId !== null)
    scheduleLiveMatch()
  else
    dispatchMatch(true)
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
          onIndexUpdated()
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
          onIndexUpdated()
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
      onIndexUpdated()
    }
  }
}

watch(sketchQuery, (encoded) => {
  if (encoded === lastSyncedQuery)
    return
  lastSyncedQuery = encoded
  const decoded = decodeSketchQuery(encoded)
  resetGesture()
  cancelMatchTimer()
  dispatchGeneration++
  deferredResult = null
  pendingMatch = null
  strokes.value = decoded
  undoStack.value = []
  redoStack.value = []
  strokeRevision++
  redrawCanvas()
  if (decoded.length) {
    ensureIndexLoaded()
    dispatchMatch(true)
  }
  else {
    sketchMatches.value = null
    lastQueryMs.value = null
    matchCount.value = 0
  }
})

watch(currentScopeKey, () => {
  loadController?.abort()
  cancelMatchTimer()
  dispatchGeneration++
  deferredResult = null
  pendingMatch = null
  sketchMatcher.clear()
  currentIndex.value = null
  loadedScopeKey.value = ''
  indexing.value = false
  progress.value = null
  sketchMatches.value = null
  if (hasStrokes.value)
    void loadIndexForCurrentScope()
})

watch([sketchFilterIds, hasTextSearch], () => {
  if (hasStrokes.value && currentIndex.value) {
    strokeRevision++
    dispatchMatch(true)
  }
})

watch([isDark, themeName], () => {
  nextTick(() => {
    refreshCanvasColors()
    redrawCanvas()
  })
})

watch(canvasSize, () => {
  invalidateGestureRect()
  nextTick(redrawCanvas)
})

watch([
  isFloatingWrap,
  canvasSize,
  collectionId,
  hasStrokes,
  themeName,
], () => {
  invalidateGestureRect()
  nextTick(() => {
    updateWrapSpacer()
    requestAnimationFrame(updateWrapSpacer)
  })
})

useEventListener('resize', updateWrapSpacer, { passive: true })
useEventListener('scroll', invalidateGestureRect, { capture: true, passive: true })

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
  refreshCanvasColors()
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
  isUnmounted = true
  dispatchGeneration++
  cancelMatchTimer()
  cancelScheduledRedraw()
  pendingMatch = null
  deferredResult = null
  measuringCommit = false
  loadController?.abort()
  resizeObserver?.disconnect()
  sketchMatcher.clear()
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
