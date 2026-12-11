<script setup lang="ts">
import type { SketchIndex } from 'sketch-svg-match'
import type { Directive } from 'vue'
import type {
  GraphCamera,
  GraphViewport,
  IconGraphData,
  IconGraphNode,
  ProjectedEdgeGeometry,
  ProjectedPoint,
  RelationMode,
  ScreenNodeBox,
} from '../utils/icon-graph'
import { IconSetKey } from '../hooks'
import { activeMode, bags, iconSize, sketchAlgorithm } from '../store'
import {
  buildFisheyeDomeGrid,
  buildIconRelationGraph,
  computeViewportEdgeFade,
  expandIconGraphFromNodes,
  pickCenterMatches,
  projectFisheye,
  pruneDistantGraphNodes,
  resolveScreenOverlaps,
  writeFastFisheyeEdge,
} from '../utils/icon-graph'
import {
  acquireIconSvg,
  acquireIconSvgsBatch,
  getIconRatio,
  onIconRatioChange,
  releaseIconSvg,
  requestIconLoad,
} from '../utils/icon-render'
import { ensureAliasIndex, getCachedAliasIndex } from '../utils/related-icons'
import { formatScoreBreakdown, formatScorePercent } from '../utils/search-groups'
import { getCollectionSketchIndex } from '../utils/sketch-search'

interface AnimNode {
  x: number
  y: number
  tx: number
  ty: number
  alpha: number
  /** Smoothed screen-space overlap separation offset so nodes glide instead of jumping. */
  sepX: number
  sepY: number
  fullId: string
  visualRatio: number
  wasHidden: boolean
}

interface NodeFrameLayout {
  node: IconGraphNode
  el: HTMLElement
  anim: AnimNode
  proj: ProjectedPoint
  rawX: number
  rawY: number
  finalScale: number
  box: ScreenNodeBox
  edgeFade: number
}

const MAX_HISTORY = 30
const DEFAULT_DISTORTION = 0.85
const DRAG_THRESHOLD_PX = 5
const ZOOM_MIN = 0.55
const ZOOM_MAX = 1.85
const SOFT_ACTIVE_NODES = 185
const PRUNE_TRIGGER_NODES = 240
const MAX_ACTIVE_NODES = 220
const EXPAND_SETTLE_MS = 160
const SEARCH_REBUILD_DEBOUNCE_MS = 80
const MAX_SEP_SETTLE_FRAMES = 42
const SCREEN_NODE_GAP_PX = 12
const EDGE_FADE_MARGIN_PX = 96

const {
  icons,
  iconSource,
  searchScores,
  namespace,
  search,
  current,
  collectionCategories,
  graphSearchOnly,
  sketchMatches,
  select,
  selectIcon,
} = inject(IconSetKey)!

const stageRef = ref<HTMLElement>()
const domeRingsRef = ref<SVGGElement>()
const domeMeridiansRef = ref<SVGGElement>()
const edgesGroupRef = ref<SVGGElement>()
const arrowsGroupRef = ref<SVGGElement>()
const nodesContainerRef = ref<HTMLElement>()

const singleCollectionId = computed(() => namespace.value.endsWith(':')
  ? namespace.value.slice(0, -1)
  : '')

const relationMode = ref<RelationMode>('all')
const maxDepth = ref(4)
const distortion = ref(DEFAULT_DISTORTION)
const hoveredId = ref<string | null>(null)
const historyStack = ref<string[]>([])
const historyIndex = ref(-1)
const isDragging = ref(false)
const zoomPercent = ref(100)
const aliasReady = ref(getCachedAliasIndex() !== null)
const visualLoading = ref(false)
const collectionIndex = shallowRef<SketchIndex | null>(null)
const prefersReducedMotion = usePreferredReducedMotion()

const viewport = ref<GraphViewport>({ width: 960, height: 640 })
const topInset = ref(0)

// Non-reactive animation state & pooled buffers driven inside rAF for 60fps smooth transforms
const animNodes = new Map<string, AnimNode>()
const nodeElMap = new Map<string, HTMLElement>()
const edgePathMap = new Map<string, SVGPathElement>()
const edgeArrowMap = new Map<string, SVGPathElement>()
const pooledLayouts = new Map<string, NodeFrameLayout>()
const pooledBoxes: ScreenNodeBox[] = []
const pooledEdgeGeom: ProjectedEdgeGeometry = {
  path: '',
  tipX: 0,
  tipY: 0,
  tipAngle: 0,
  opacity: 1,
  visible: true,
}

let lastDomeKey = ''
let geometrySettled = false
let lastFrameTime = 0
let sepSettleFrames = 0

const camera: GraphCamera = { x: 0, y: 0, zoom: 1 }
const targetCamera: GraphCamera = { x: 0, y: 0, zoom: 1 }
let currentDistortion = DEFAULT_DISTORTION
let velX = 0
let velY = 0
let rafId: number | undefined
let loadSeq = 0
let suppressClickUntil = 0
let rebuildTimer: ReturnType<typeof setTimeout> | undefined
let expandTimer: ReturnType<typeof setTimeout> | undefined
let expandIdleId: number | undefined
let navigatingHistory = false
const expandedIds = new Set<string>()

function stripNs(fullId: string): string {
  const ns = namespace.value
  if (!ns)
    return fullId
  return fullId.startsWith(ns)
    ? fullId.slice(ns.length)
    : ''
}

function toFullId(nodeId: string): string {
  return namespace.value + nodeId
}

function shortLabel(nodeId: string): string {
  const colon = nodeId.indexOf(':')
  return colon >= 0
    ? nodeId.slice(colon + 1)
    : nodeId
}

const bagSet = computed(() => new Set(bags.value))

const currentNodeName = computed(() => {
  if (!current.value)
    return null
  return stripNs(current.value) || null
})

const hasActiveQuery = computed(() => Boolean(search.value.trim() || sketchMatches.value !== null))
const isOverviewMode = computed(() => !currentNodeName.value && !hasActiveQuery.value)
const activeGraphPool = computed(() => {
  if (hasActiveQuery.value && graphSearchOnly.value)
    return icons.value
  return iconSource.value.length
    ? iconSource.value
    : icons.value
})

const searchScoreNumbers = computed<ReadonlyMap<string, number> | undefined>(() => {
  const details = searchScores.value
  if (!details || details.size === 0)
    return undefined
  const map = new Map<string, number>()
  for (const [id, detail] of details)
    map.set(id, detail.score)
  return map
})

const activeRoots = computed<string[]>(() => {
  const pool = icons.value
  if (!pool.length)
    return []
  return pickCenterMatches(pool, {
    focus: currentNodeName.value,
    current: currentNodeName.value,
    search: search.value,
    isSketch: sketchMatches.value !== null,
    searchDriven: !currentNodeName.value,
    overview: isOverviewMode.value,
    categories: collectionCategories.value,
    scores: searchScoreNumbers.value,
    maxCenters: isOverviewMode.value ? 6 : 36,
    fallbackPool: hasActiveQuery.value && !graphSearchOnly.value
      ? iconSource.value
      : undefined,
  })
})

const hasVisualIndex = computed(() => Boolean(singleCollectionId.value && collectionIndex.value))

const effectiveRelationMode = computed<RelationMode>(() => {
  if (relationMode.value === 'visual' && !hasVisualIndex.value)
    return 'all'
  return relationMode.value
})

function computeBaseGraphData(): IconGraphData {
  const roots = activeRoots.value
  const pool = activeGraphPool.value
  if (!roots.length || !pool.length) {
    return {
      rootId: '',
      rootIds: [],
      nodes: [],
      edges: [],
      maxDepth: maxDepth.value,
      worldRadius: 540,
      isOverview: isOverviewMode.value,
    }
  }

  return buildIconRelationGraph({
    rootId: roots[0],
    rootIds: roots,
    overview: isOverviewMode.value,
    pool,
    sketchIndex: singleCollectionId.value
      ? collectionIndex.value
      : null,
    categories: collectionCategories.value,
    searchMatches: hasActiveQuery.value
      ? icons.value
      : undefined,
    searchOnly: hasActiveQuery.value && graphSearchOnly.value,
    relationMode: effectiveRelationMode.value,
    maxDepth: maxDepth.value,
    aliasIndex: getCachedAliasIndex(),
  })
}

const baseGraph = shallowRef<IconGraphData>(computeBaseGraphData())
const graph = shallowRef<IconGraphData>(baseGraph.value)
const isGraphOverview = computed(() => Boolean(graph.value.isOverview))
const hasMultiCenter = computed(() => graph.value.rootIds.length > 1)

function resetExpandedFromBase(base: IconGraphData) {
  expandedIds.clear()
  // Mark nodes that already have tree children as expanded; leave leaf/frontier nodes expandable on drag
  const hasChildren = new Set<string>()
  for (const node of base.nodes) {
    if (node.parentId)
      hasChildren.add(node.parentId)
  }
  for (const id of hasChildren)
    expandedIds.add(id)
}

function applyBaseGraphNow() {
  if (rebuildTimer !== undefined) {
    clearTimeout(rebuildTimer)
    rebuildTimer = undefined
  }
  const nextBase = computeBaseGraphData()
  baseGraph.value = nextBase
  graph.value = nextBase
  resetExpandedFromBase(nextBase)
}

function scheduleBaseGraphRebuild(delayMs = 0) {
  if (rebuildTimer !== undefined) {
    clearTimeout(rebuildTimer)
    rebuildTimer = undefined
  }
  if (delayMs <= 0) {
    applyBaseGraphNow()
    return
  }
  rebuildTimer = setTimeout(() => {
    rebuildTimer = undefined
    applyBaseGraphNow()
  }, delayMs)
}

resetExpandedFromBase(baseGraph.value)

// Immediate rebuild for explicit user controls (selection switch, mode, depth, search-only toggle)
watch([
  currentNodeName,
  effectiveRelationMode,
  maxDepth,
  graphSearchOnly,
  singleCollectionId,
], () => {
  scheduleBaseGraphRebuild(0)
})

// Debounced rebuild for streaming/background updates (search typing, sketch results, async index/alias loading)
watch([
  icons,
  iconSource,
  searchScores,
  collectionIndex,
  collectionCategories,
  aliasReady,
], () => {
  scheduleBaseGraphRebuild(SEARCH_REBUILD_DEBOUNCE_MS)
})

const worldBounds = computed(() => {
  const nodes = graph.value.nodes
  if (!nodes.length) {
    return {
      minX: -480,
      maxX: 480,
      minY: -480,
      maxY: 480,
    }
  }
  let minX = 0
  let maxX = 0
  let minY = 0
  let maxY = 0
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    if (n.worldX < minX)
      minX = n.worldX
    if (n.worldX > maxX)
      maxX = n.worldX
    if (n.worldY < minY)
      minY = n.worldY
    if (n.worldY > maxY)
      maxY = n.worldY
  }
  return { minX, maxX, minY, maxY }
})

const nodeById = computed(() => {
  const map = new Map<string, IconGraphNode>()
  for (const node of graph.value.nodes)
    map.set(node.id, node)
  return map
})

const adjacency = computed(() => {
  const map = new Map<string, Set<string>>()
  for (const edge of graph.value.edges) {
    let a = map.get(edge.source)
    if (!a) {
      a = new Set()
      map.set(edge.source, a)
    }
    a.add(edge.target)
    let b = map.get(edge.target)
    if (!b) {
      b = new Set()
      map.set(edge.target, b)
    }
    b.add(edge.source)
  }
  return map
})

const hoveredNode = computed(() => hoveredId.value
  ? nodeById.value.get(hoveredId.value) ?? null
  : null)

const hoveredMatchDetail = computed(() => (hoveredNode.value && hasActiveQuery.value)
  ? (searchScores.value?.get(hoveredNode.value.id) ?? null)
  : null)

const rootNode = computed(() => graph.value.rootId
  ? nodeById.value.get(graph.value.rootId) ?? null
  : null)

const relationStats = computed(() => {
  let semantic = 0
  let visual = 0
  let both = 0
  for (const edge of graph.value.edges) {
    if (edge.kind === 'both')
      both++
    else if (edge.kind === 'visual')
      visual++
    else
      semantic++
  }
  return { semantic, visual, both }
})

const searchGraphStats = computed(() => {
  let matches = 0
  let related = 0
  for (const node of graph.value.nodes) {
    if (node.isSearchMatch)
      matches++
    else
      related++
  }
  return { matches, related }
})

const baseIconPx = computed(() => iconSize.value)

function depthSizeRatio(depth: number): number {
  if (depth === 0)
    return 1.3
  if (depth === 1)
    return 1.1
  if (depth === 2)
    return 1.0
  if (depth === 3)
    return 0.8
  if (depth === 4)
    return 0.68
  return 0.6
}

const canGoBack = computed(() => historyIndex.value > 0)
const canGoForward = computed(() => historyIndex.value >= 0 && historyIndex.value < historyStack.value.length - 1)
const backTargetLabel = computed(() => canGoBack.value
  ? shortLabel(historyStack.value[historyIndex.value - 1])
  : '')
const forwardTargetLabel = computed(() => canGoForward.value
  ? shortLabel(historyStack.value[historyIndex.value + 1])
  : '')

function recordHistory(nodeId: string) {
  if (!nodeId)
    return
  if (navigatingHistory) {
    navigatingHistory = false
    return
  }
  if (historyStack.value[historyIndex.value] === nodeId)
    return
  const next = [
    ...historyStack.value.slice(0, historyIndex.value + 1),
    nodeId,
  ].slice(-MAX_HISTORY)
  historyStack.value = next
  historyIndex.value = next.length - 1
}

function clampCamera(cam: GraphCamera) {
  const pad = 340
  const b = worldBounds.value
  cam.x = Math.max(b.minX - pad, Math.min(b.maxX + pad, cam.x))
  cam.y = Math.max(b.minY - pad, Math.min(b.maxY + pad, cam.y))
  cam.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, cam.zoom))
}

function recenterCamera(resetZoom = false) {
  velX = 0
  velY = 0
  targetCamera.x = 0
  targetCamera.y = 0
  if (resetZoom) {
    targetCamera.zoom = 1
    zoomPercent.value = 100
    if (graph.value !== baseGraph.value) {
      graph.value = baseGraph.value
      resetExpandedFromBase(baseGraph.value)
    }
  }
  scheduleFrame()
}

function adjustZoom(factor: number) {
  targetCamera.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, targetCamera.zoom * factor))
  zoomPercent.value = Math.round(targetCamera.zoom * 100)
  scheduleFrame()
}

function navigateToNode(nodeId: string, pushHistory = true) {
  if (!nodeId)
    return
  const fullId = toFullId(nodeId)
  hoveredId.value = null
  if (pushHistory)
    recordHistory(nodeId)
  selectIcon(fullId)
  recenterCamera(false)
}

function goBackHistory() {
  if (!canGoBack.value)
    return
  historyIndex.value -= 1
  const target = historyStack.value[historyIndex.value]
  if (target) {
    navigatingHistory = true
    navigateToNode(target, false)
  }
}

function goForwardHistory() {
  if (!canGoForward.value)
    return
  historyIndex.value += 1
  const target = historyStack.value[historyIndex.value]
  if (target) {
    navigatingHistory = true
    navigateToNode(target, false)
  }
}

function onNodeClick(node: IconGraphNode, event: MouseEvent) {
  if (performance.now() < suppressClickUntil)
    return
  const fullId = toFullId(node.id)
  if (event.shiftKey || activeMode.value === 'select' || activeMode.value === 'copy') {
    select(fullId, event)
    return
  }
  // Clicking the currently selected icon toggles selection off
  if (current.value === fullId) {
    hoveredId.value = null
    selectIcon('')
    return
  }
  navigateToNode(node.id)
}

function onStageClick(event: MouseEvent) {
  if (performance.now() < suppressClickUntil)
    return
  if ((event.target as HTMLElement)?.closest('[data-graph-node], [data-graph-hud]'))
    return
  if (current.value)
    selectIcon('')
}

function onStageDoubleClick(event: MouseEvent) {
  if ((event.target as HTMLElement)?.closest('[data-graph-node], [data-graph-hud]'))
    return
  recenterCamera(true)
}

// --- Icon SVG pooling directive (reuses Icônes' fast SVG cache) ---
interface IconSlotBinding {
  name: string
  svg: SVGSVGElement | null
  cancel: (() => void) | null
}
const slotBindings = new WeakMap<HTMLElement, IconSlotBinding>()

function mountSlotIcon(el: HTMLElement, fullId: string) {
  const prev = slotBindings.get(el)
  if (prev?.name === fullId)
    return
  unmountSlotIcon(el)
  const binding: IconSlotBinding = { name: fullId, svg: null, cancel: null }
  slotBindings.set(el, binding)

  const syncSvg = acquireIconSvg(fullId)
  if (syncSvg) {
    binding.svg = syncSvg
    el.replaceChildren(syncSvg)
    return
  }

  el.replaceChildren()
  binding.cancel = requestIconLoad(fullId, (compiled) => {
    if (!el.isConnected || slotBindings.get(el) !== binding)
      return
    const loadedSvg = acquireIconSvg(fullId, compiled)
    if (loadedSvg) {
      binding.svg = loadedSvg
      el.replaceChildren(loadedSvg)
    }
  })
}

function unmountSlotIcon(el: HTMLElement) {
  const binding = slotBindings.get(el)
  if (!binding)
    return
  binding.cancel?.()
  if (binding.svg) {
    binding.svg.remove()
    releaseIconSvg(binding.name, binding.svg)
  }
  slotBindings.delete(el)
}

const vGraphIcon: Directive<HTMLElement, string> = {
  mounted: (el, binding) => mountSlotIcon(el, binding.value),
  updated: (el, binding) => mountSlotIcon(el, binding.value),
  beforeUnmount: el => unmountSlotIcon(el),
}

// --- DOM element lookup maps synced only when graph topology changes (zero inline :ref churn on hover) ---
function syncDomElementMaps() {
  nodeElMap.clear()
  const nodesRoot = nodesContainerRef.value
  if (nodesRoot) {
    const children = nodesRoot.children
    for (let i = 0; i < children.length; i++) {
      const el = children[i] as HTMLElement
      const id = el.dataset.graphNodeId
      if (id)
        nodeElMap.set(id, el)
    }
  }

  edgePathMap.clear()
  const edgesRoot = edgesGroupRef.value
  if (edgesRoot) {
    const children = edgesRoot.children
    for (let i = 0; i < children.length; i++) {
      const el = children[i] as SVGPathElement
      const id = el.dataset.edgeId
      if (id)
        edgePathMap.set(id, el)
    }
  }

  edgeArrowMap.clear()
  const arrowsRoot = arrowsGroupRef.value
  if (arrowsRoot) {
    const children = arrowsRoot.children
    for (let i = 0; i < children.length; i++) {
      const el = children[i] as SVGPathElement
      const id = el.dataset.arrowId
      if (id)
        edgeArrowMap.set(id, el)
    }
  }
}

// --- Render & spring physics loop ---
function effectiveViewport(): GraphViewport {
  return {
    width: viewport.value.width,
    height: Math.max(260, viewport.value.height),
  }
}

function lensViewportOffsetY(): number {
  // Shift the fisheye center slightly below the desktop frosted top bar
  return topInset.value * 0.42
}

function renderFrame(now = performance.now()): boolean {
  const vp = effectiveViewport()
  const offsetY = lensViewportOffsetY()
  const reduced = prefersReducedMotion.value === 'reduce'
  const dt = lastFrameTime > 0
    ? Math.min(48, Math.max(4, now - lastFrameTime))
    : 16
  lastFrameTime = now

  // Frame-rate-independent critically smooth exponential factors
  const nodeLerp = reduced
    ? 1
    : (1 - Math.exp(-dt / 95))
  const camLerp = reduced
    ? 1
    : (1 - Math.exp(-dt / (isDragging.value ? 32 : 88)))
  const sepLerp = reduced
    ? 1
    : (1 - Math.exp(-dt / 60))
  const alphaLerp = reduced
    ? 1
    : (1 - Math.exp(-dt / 120))
  const inertiaDecay = 0.89 ** (dt / 16)

  let moving = false

  // Apply inertia when released from drag
  if (!isDragging.value && (Math.abs(velX) > 0.05 || Math.abs(velY) > 0.05)) {
    targetCamera.x += velX * (dt / 16)
    targetCamera.y += velY * (dt / 16)
    clampCamera(targetCamera)
    velX *= inertiaDecay
    velY *= inertiaDecay
    if (Math.abs(velX) <= 0.05)
      velX = 0
    if (Math.abs(velY) <= 0.05)
      velY = 0
    moving = true
  }

  // Smooth camera & distortion interpolation
  const camDx = targetCamera.x - camera.x
  const camDy = targetCamera.y - camera.y
  const camDz = targetCamera.zoom - camera.zoom
  const distDelta = distortion.value - currentDistortion

  if (Math.abs(camDx) > 0.06 || Math.abs(camDy) > 0.06 || Math.abs(camDz) > 0.0008 || Math.abs(distDelta) > 0.002) {
    camera.x += camDx * camLerp
    camera.y += camDy * camLerp
    camera.zoom += camDz * camLerp
    currentDistortion += distDelta * nodeLerp
    moving = true
  }
  else {
    camera.x = targetCamera.x
    camera.y = targetCamera.y
    camera.zoom = targetCamera.zoom
    currentDistortion = distortion.value
  }

  // Smooth node position & fade-in springs
  for (const node of graph.value.nodes) {
    const anim = animNodes.get(node.id)
    if (!anim)
      continue
    const dx = anim.tx - anim.x
    const dy = anim.ty - anim.y
    const da = 1 - anim.alpha
    if (Math.abs(dx) > 0.06 || Math.abs(dy) > 0.06 || Math.abs(da) > 0.008) {
      anim.x += dx * nodeLerp
      anim.y += dy * nodeLerp
      anim.alpha += da * alphaLerp
      moving = true
    }
    else {
      anim.x = anim.tx
      anim.y = anim.ty
      anim.alpha = 1
    }
  }

  // Shift projected screen coordinates slightly downward to balance the floating top bar
  const projectionViewport: GraphViewport = {
    width: vp.width,
    height: Math.max(260, vp.height - topInset.value * 0.35),
  }

  // Only rebuild dome backdrop paths when camera, distortion, or viewport changed
  const domeKey = `${Math.round(camera.x)}:${Math.round(camera.y)}:${Math.round(camera.zoom * 200)}:${Math.round(currentDistortion * 100)}:${projectionViewport.width}:${projectionViewport.height}`
  if (domeKey !== lastDomeKey) {
    lastDomeKey = domeKey
    const dome = buildFisheyeDomeGrid(camera, projectionViewport, currentDistortion)
    if (domeRingsRef.value) {
      const children = domeRingsRef.value.children
      for (let i = 0; i < dome.rings.length && i < children.length; i++)
        children[i].setAttribute('d', dome.rings[i])
    }
    if (domeMeridiansRef.value) {
      const children = domeMeridiansRef.value.children
      for (let i = 0; i < dome.meridians.length && i < children.length; i++)
        children[i].setAttribute('d', dome.meridians[i])
    }
  }

  const activeHover = hoveredId.value
  const hoveredNeighbors = activeHover
    ? adjacency.value.get(activeHover)
    : undefined

  // 1. Project every node and compute aspect-ratio-aware screen bounding boxes (reusing pooled buffers)
  pooledLayouts.clear()
  pooledBoxes.length = 0
  const iconPx = baseIconPx.value
  const nodes = graph.value.nodes
  const primaryRootId = graph.value.rootId

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]
    const el = nodeElMap.get(node.id)
    const anim = animNodes.get(node.id)
    if (!el || !anim)
      continue

    const proj = projectFisheye(anim.x, anim.y, camera, projectionViewport, currentDistortion)
    const rawX = proj.x
    const rawY = proj.y + offsetY

    if (!proj.visible) {
      if (!anim.wasHidden) {
        anim.wasHidden = true
        el.style.opacity = '0'
        el.style.pointerEvents = 'none'
      }
      continue
    }
    anim.wasHidden = false

    const finalScale = Math.max(0.45, Math.min(1.45, proj.scale))

    const glyphH = iconPx * depthSizeRatio(node.depth)
    const padX = node.depth === 0
      ? 9
      : node.depth === 1
        ? 8
        : 6
    const padY = node.depth === 0
      ? 8
      : node.depth === 1
        ? 7
        : 5
    const halfW = ((glyphH * anim.visualRatio) * 0.5 + padX + 1) * finalScale
    const halfH = (glyphH * 0.5 + padY + 1) * finalScale

    const box: ScreenNodeBox = {
      id: node.id,
      x: rawX,
      y: rawY,
      halfW,
      halfH,
      pinned: node.depth === 0,
    }
    pooledBoxes.push(box)
    pooledLayouts.set(node.id, {
      node,
      el,
      anim,
      proj,
      rawX,
      rawY,
      finalScale,
      box,
      edgeFade: 1,
    })
  }

  // 2. Enforce clean minimal spacing between rendered icons in O(N) via spatial hash grid
  resolveScreenOverlaps(pooledBoxes, SCREEN_NODE_GAP_PX, 4)

  // Smoothly damp screen-space separation offsets so nodes glide past each other without popping
  let sepMoving = false
  if (moving)
    sepSettleFrames = 0
  else
    sepSettleFrames++
  const forceSnapSep = !moving && sepSettleFrames >= MAX_SEP_SETTLE_FRAMES

  for (const layout of pooledLayouts.values()) {
    const { anim, box, rawX, rawY } = layout
    const targetSepX = box.x - rawX
    const targetSepY = box.y - rawY
    const dSepX = targetSepX - anim.sepX
    const dSepY = targetSepY - anim.sepY
    if (!forceSnapSep && (Math.abs(dSepX) > 0.15 || Math.abs(dSepY) > 0.15)) {
      anim.sepX += dSepX * sepLerp
      anim.sepY += dSepY * sepLerp
      sepMoving = true
    }
    else {
      anim.sepX = targetSepX
      anim.sepY = targetSepY
    }
    box.x = rawX + anim.sepX
    box.y = rawY + anim.sepY
    layout.edgeFade = computeViewportEdgeFade(
      box.x,
      box.y,
      vp,
      topInset.value,
      EDGE_FADE_MARGIN_PX,
    )
  }
  if (sepMoving)
    moving = true

  // 3. Draw subtle geodesic curved edges (sibling / cross-branch links stay hidden unless hovered)
  const edges = graph.value.edges
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i]
    const pathEl = edgePathMap.get(edge.id)
    const arrowEl = edgeArrowMap.get(edge.id)
    const sAnim = animNodes.get(edge.source)
    const tAnim = animNodes.get(edge.target)
    if (!pathEl || !sAnim || !tAnim)
      continue

    const sLayout = pooledLayouts.get(edge.source)
    const tLayout = pooledLayouts.get(edge.target)
    if (!sLayout && !tLayout) {
      pathEl.style.opacity = '0'
      if (arrowEl)
        arrowEl.style.opacity = '0'
      continue
    }

    const sProj = sLayout
      ? sLayout.proj
      : projectFisheye(sAnim.x, sAnim.y, camera, projectionViewport, currentDistortion)
    const tProj = tLayout
      ? tLayout.proj
      : projectFisheye(tAnim.x, tAnim.y, camera, projectionViewport, currentDistortion)

    const sDx = sLayout
      ? sLayout.box.x - sLayout.rawX
      : 0
    const sDy = sLayout
      ? sLayout.box.y - sLayout.rawY
      : 0
    const tDx = tLayout
      ? tLayout.box.x - tLayout.rawX
      : 0
    const tDy = tLayout
      ? tLayout.box.y - tLayout.rawY
      : 0

    const sx = sProj.x + sDx
    const sy = sProj.y + sDy
    const tx = tProj.x + tDx
    const ty = tProj.y + tDy
    const targetRadius = tLayout
      ? Math.max(tLayout.box.halfW, tLayout.box.halfH) + 3
      : 16

    writeFastFisheyeEdge(
      pooledEdgeGeom,
      sx,
      sy,
      tx,
      ty,
      (sAnim.x + tAnim.x) * 0.5,
      (sAnim.y + tAnim.y) * 0.5,
      (sDx + tDx) * 0.5,
      (sDy + tDy) * 0.5,
      targetRadius,
      camera,
      projectionViewport,
      currentDistortion,
    )

    const sFade = sLayout ? sLayout.edgeFade : 0
    const tFade = tLayout ? tLayout.edgeFade : 0
    const edgeFade = Math.min(sFade, tFade) * 0.65 + Math.max(sFade, tFade) * 0.35
    const projOpacity = sProj.opacity < tProj.opacity
      ? sProj.opacity
      : tProj.opacity
    const animAlpha = sAnim.alpha < tAnim.alpha
      ? sAnim.alpha
      : tAnim.alpha

    const isHighlighted = Boolean(activeHover && (edge.source === activeHover || edge.target === activeHover))
    let edgeAlpha: number
    if (edge.isCrossLink) {
      edgeAlpha = isHighlighted
        ? Math.min(0.56, projOpacity * edgeFade * animAlpha * 0.52)
        : 0
    }
    else {
      const baseOpacity = edge.depth === 1
        ? 0.18
        : edge.depth === 2
          ? 0.12
          : edge.depth === 3
            ? 0.08
            : 0.05
      edgeAlpha = activeHover
        ? (isHighlighted
            ? Math.min(0.72, projOpacity * edgeFade * animAlpha * 0.68)
            : Math.min(0.08, projOpacity * edgeFade * animAlpha * baseOpacity * 0.22))
        : Math.min(0.24, projOpacity * edgeFade * animAlpha * baseOpacity)
    }

    pathEl.setAttribute('d', pooledEdgeGeom.path)
    pathEl.style.opacity = edgeAlpha.toFixed(2)
    pathEl.toggleAttribute('data-highlighted', isHighlighted)

    if (arrowEl) {
      if (edge.isCrossLink || !isHighlighted || edgeAlpha < 0.04) {
        arrowEl.style.opacity = '0'
      }
      else {
        arrowEl.setAttribute(
          'transform',
          `translate(${Math.round(pooledEdgeGeom.tipX)} ${Math.round(pooledEdgeGeom.tipY)}) rotate(${Math.round(pooledEdgeGeom.tipAngle)})`,
        )
        arrowEl.style.opacity = Math.min(0.72, edgeAlpha * 1.05).toFixed(2)
        arrowEl.toggleAttribute('data-highlighted', isHighlighted)
      }
    }
  }

  // 4. Apply GPU-accelerated subpixel transforms & edge fade to every visible node
  const dimRelated = hasActiveQuery.value && !graphSearchOnly.value
  for (const layout of pooledLayouts.values()) {
    const { node, el, anim, proj, finalScale, box, edgeFade } = layout
    const isHover = activeHover === node.id
    const isConnected = Boolean(activeHover && hoveredNeighbors?.has(node.id))
    const relatedDim = dimRelated && !node.isSearchMatch && node.depth > 0 && !isHover && !isConnected
      ? 0.72
      : 1
    const dimFactor = activeHover && !isHover && !isConnected
      ? 0.34
      : relatedDim
    const finalOpacity = Math.min(1, proj.opacity * edgeFade * anim.alpha * dimFactor)

    const tiltX = isHover
      ? proj.tiltX * 0.15
      : proj.tiltX
    const tiltY = isHover
      ? proj.tiltY * 0.15
      : proj.tiltY
    const zIndex = isHover
      ? 500
      : node.depth === 0
        ? (node.id === primaryRootId
            ? 310
            : 295)
        : Math.max(10, Math.round(200 - proj.radialDist * 120 - node.depth * 14))

    const hasTilt = Math.abs(tiltX) > 0.35 || Math.abs(tiltY) > 0.35
    el.style.transform = hasTilt
      ? `translate3d(${box.x.toFixed(2)}px,${box.y.toFixed(2)}px,0) translate(-50%,-50%) perspective(1100px) rotateX(${tiltX.toFixed(1)}deg) rotateY(${tiltY.toFixed(1)}deg) scale(${finalScale.toFixed(3)})`
      : `translate3d(${box.x.toFixed(2)}px,${box.y.toFixed(2)}px,0) translate(-50%,-50%) scale(${finalScale.toFixed(3)})`
    el.style.opacity = finalOpacity.toFixed(2)
    el.style.zIndex = String(zIndex)
    el.style.pointerEvents = finalOpacity > 0.12
      ? 'auto'
      : 'none'
    el.toggleAttribute('data-connected', isConnected)
    el.toggleAttribute('data-hovered', isHover)
  }

  geometrySettled = !moving
  return moving
}

/**
 * Fast hover-only DOM pass when geometry is already settled: updates opacity
 * and highlight attributes without re-projecting or rewriting SVG paths.
 */
function applyHoverStyles() {
  const activeHover = hoveredId.value
  const hoveredNeighbors = activeHover
    ? adjacency.value.get(activeHover)
    : undefined
  const primaryRootId = graph.value.rootId

  const edges = graph.value.edges
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i]
    const pathEl = edgePathMap.get(edge.id)
    const arrowEl = edgeArrowMap.get(edge.id)
    if (!pathEl)
      continue
    const sLayout = pooledLayouts.get(edge.source)
    const tLayout = pooledLayouts.get(edge.target)
    if (!sLayout && !tLayout)
      continue

    const sFade = sLayout ? sLayout.edgeFade : 0
    const tFade = tLayout ? tLayout.edgeFade : 0
    const edgeFade = Math.min(sFade, tFade) * 0.65 + Math.max(sFade, tFade) * 0.35
    const sOp = sLayout ? sLayout.proj.opacity : 0.6
    const tOp = tLayout ? tLayout.proj.opacity : 0.6
    const projOpacity = sOp < tOp
      ? sOp
      : tOp

    const isHighlighted = Boolean(activeHover && (edge.source === activeHover || edge.target === activeHover))
    let edgeAlpha: number
    if (edge.isCrossLink) {
      edgeAlpha = isHighlighted
        ? Math.min(0.56, projOpacity * edgeFade * 0.52)
        : 0
    }
    else {
      const baseOpacity = edge.depth === 1
        ? 0.18
        : edge.depth === 2
          ? 0.12
          : edge.depth === 3
            ? 0.08
            : 0.05
      edgeAlpha = activeHover
        ? (isHighlighted
            ? Math.min(0.72, projOpacity * edgeFade * 0.68)
            : Math.min(0.08, projOpacity * edgeFade * baseOpacity * 0.22))
        : Math.min(0.24, projOpacity * edgeFade * baseOpacity)
    }

    pathEl.style.opacity = edgeAlpha.toFixed(2)
    pathEl.toggleAttribute('data-highlighted', isHighlighted)
    if (arrowEl && !edge.isCrossLink) {
      if (!isHighlighted || edgeAlpha < 0.04) {
        arrowEl.style.opacity = '0'
      }
      else {
        const sAnim = animNodes.get(edge.source)
        const tAnim = animNodes.get(edge.target)
        if (sAnim && tAnim && sLayout && tLayout) {
          const vp = effectiveViewport()
          const projectionViewport: GraphViewport = {
            width: vp.width,
            height: Math.max(260, vp.height - topInset.value * 0.35),
          }
          const sDx = sLayout.box.x - sLayout.rawX
          const sDy = sLayout.box.y - sLayout.rawY
          const tDx = tLayout.box.x - tLayout.rawX
          const tDy = tLayout.box.y - tLayout.rawY
          writeFastFisheyeEdge(
            pooledEdgeGeom,
            sLayout.proj.x + sDx,
            sLayout.proj.y + sDy,
            tLayout.proj.x + tDx,
            tLayout.proj.y + tDy,
            (sAnim.x + tAnim.x) * 0.5,
            (sAnim.y + tAnim.y) * 0.5,
            (sDx + tDx) * 0.5,
            (sDy + tDy) * 0.5,
            Math.max(tLayout.box.halfW, tLayout.box.halfH) + 3,
            camera,
            projectionViewport,
            currentDistortion,
          )
          arrowEl.setAttribute(
            'transform',
            `translate(${Math.round(pooledEdgeGeom.tipX)} ${Math.round(pooledEdgeGeom.tipY)}) rotate(${Math.round(pooledEdgeGeom.tipAngle)})`,
          )
        }
        arrowEl.style.opacity = Math.min(0.72, edgeAlpha * 1.05).toFixed(2)
        arrowEl.toggleAttribute('data-highlighted', isHighlighted)
      }
    }
  }

  const dimRelated = hasActiveQuery.value && !graphSearchOnly.value
  for (const layout of pooledLayouts.values()) {
    const { node, el, proj, edgeFade } = layout
    const isHover = activeHover === node.id
    const isConnected = Boolean(activeHover && hoveredNeighbors?.has(node.id))
    const relatedDim = dimRelated && !node.isSearchMatch && node.depth > 0 && !isHover && !isConnected
      ? 0.72
      : 1
    const dimFactor = activeHover && !isHover && !isConnected
      ? 0.34
      : relatedDim
    const finalOpacity = Math.min(1, proj.opacity * edgeFade * dimFactor)
    const zIndex = isHover
      ? 500
      : node.depth === 0
        ? (node.id === primaryRootId
            ? 310
            : 295)
        : Math.max(10, Math.round(200 - proj.radialDist * 120 - node.depth * 14))

    el.style.opacity = finalOpacity.toFixed(2)
    el.style.zIndex = String(zIndex)
    el.toggleAttribute('data-connected', isConnected)
    el.toggleAttribute('data-hovered', isHover)
  }
}

function cancelScheduledExpand() {
  if (expandTimer !== undefined) {
    clearTimeout(expandTimer)
    expandTimer = undefined
  }
  if (expandIdleId !== undefined && typeof cancelIdleCallback === 'function') {
    cancelIdleCallback(expandIdleId)
    expandIdleId = undefined
  }
}

function scheduleExpandCheck(delayMs = EXPAND_SETTLE_MS) {
  cancelScheduledExpand()
  if (Math.hypot(targetCamera.x, targetCamera.y) < 36 && targetCamera.zoom < 1.15)
    return
  expandTimer = setTimeout(() => {
    expandTimer = undefined
    const run = () => {
      expandIdleId = undefined
      if (!isDragging.value)
        maybeExpandVisibleEdges()
    }
    if (typeof requestIdleCallback === 'function')
      expandIdleId = requestIdleCallback(run, { timeout: 200 })
    else
      run()
  }, delayMs)
}

function maybeExpandVisibleEdges() {
  let workingGraph = graph.value
  if (!workingGraph.nodes.length)
    return

  // Trigger once the user drags, scrolls, or zooms away from the initial origin
  if (Math.hypot(targetCamera.x, targetCamera.y) < 36 && targetCamera.zoom < 1.15)
    return

  const vp = effectiveViewport()
  const projectionViewport: GraphViewport = {
    width: vp.width,
    height: Math.max(260, vp.height - topInset.value * 0.35),
  }

  // 1. Auto-offload far-offscreen nodes behind the camera with hysteresis so prune/expand never thrash
  let changed = false
  let prunedAny = false
  if (workingGraph.nodes.length > PRUNE_TRIGGER_NODES) {
    const offloadRadius = Math.max(820, (Math.hypot(vp.width, vp.height) * 0.72) / Math.max(0.55, targetCamera.zoom))
    const pruned = pruneDistantGraphNodes({
      graph: workingGraph,
      cameraX: targetCamera.x,
      cameraY: targetCamera.y,
      offloadRadius,
      softMaxNodes: SOFT_ACTIVE_NODES,
      expandedIds,
    })
    if (pruned) {
      workingGraph = pruned.graph
      changed = true
      prunedAny = true
    }
  }

  // 2. Load more icons from visible unexpanded frontier nodes ahead of the camera
  if (!prunedAny && workingGraph.nodes.length < MAX_ACTIVE_NODES) {
    const candidates: { id: string, dist: number }[] = []
    for (let i = 0; i < workingGraph.nodes.length; i++) {
      const node = workingGraph.nodes[i]
      if (expandedIds.has(node.id))
        continue
      const proj = projectFisheye(node.worldX, node.worldY, targetCamera, projectionViewport, currentDistortion)
      if (!proj.visible || proj.radialDist > 0.84)
        continue
      const dist = Math.hypot(node.worldX - targetCamera.x, node.worldY - targetCamera.y)
      candidates.push({ id: node.id, dist })
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => a.dist - b.dist)
      const frontierIds = candidates.slice(0, 3).map(c => c.id)

      const expanded = expandIconGraphFromNodes({
        graph: workingGraph,
        frontierIds,
        expandedIds,
        pool: activeGraphPool.value,
        sketchIndex: singleCollectionId.value
          ? collectionIndex.value
          : null,
        categories: collectionCategories.value,
        searchMatches: hasActiveQuery.value
          ? icons.value
          : undefined,
        searchOnly: hasActiveQuery.value && graphSearchOnly.value,
        relationMode: effectiveRelationMode.value,
        aliasIndex: getCachedAliasIndex(),
        branchCap: 3,
        maxTotalNodes: MAX_ACTIVE_NODES,
      })

      if (expanded) {
        workingGraph = expanded.graph
        changed = true
      }
    }
  }

  if (changed) {
    graph.value = workingGraph
    scheduleFrame()
  }
}

function tick(now: number) {
  rafId = undefined
  const stillMoving = renderFrame(now)
  if (stillMoving) {
    rafId = requestAnimationFrame(tick)
  }
  else {
    lastFrameTime = 0
    scheduleExpandCheck(120)
  }
}

function scheduleFrame() {
  geometrySettled = false
  if (rafId === undefined) {
    lastFrameTime = 0
    rafId = requestAnimationFrame(tick)
  }
}

// --- Sync graph changes into spring targets ---
watch(graph, (nextGraph, prevGraph) => {
  const rootChanged = Boolean(prevGraph && prevGraph.rootId && nextGraph.rootId && prevGraph.rootId !== nextGraph.rootId)

  // Re-express existing animated coordinates in the new origin-centered frame (0px jump on focus switch)
  const prevPositions = new Map<string, { x: number, y: number }>()
  if (rootChanged && (Math.abs(camera.x) > 0.5 || Math.abs(camera.y) > 0.5)) {
    for (const [id, anim] of animNodes) {
      anim.x -= camera.x
      anim.y -= camera.y
      prevPositions.set(id, { x: anim.x, y: anim.y })
    }
    camera.x = 0
    camera.y = 0
    targetCamera.x = 0
    targetCamera.y = 0
    velX = 0
    velY = 0
  }
  else {
    for (const [id, anim] of animNodes)
      prevPositions.set(id, { x: anim.x, y: anim.y })
  }

  const nextIds = new Set(nextGraph.nodes.map(n => n.id))
  for (const id of Array.from(animNodes.keys())) {
    if (!nextIds.has(id))
      animNodes.delete(id)
  }

  // Pre-parse all newly appearing SVGs in a single batch HTML pass (eliminating per-node innerHTML parses)
  const batchIds: string[] = []
  for (let i = 0; i < nextGraph.nodes.length; i++) {
    const node = nextGraph.nodes[i]
    const fullId = toFullId(node.id)
    const existing = animNodes.get(node.id)
    if (existing) {
      existing.tx = node.worldX
      existing.ty = node.worldY
    }
    else {
      batchIds.push(fullId)
      const parentPos = node.parentId
        ? (prevPositions.get(node.parentId) ?? animNodes.get(node.parentId))
        : null
      const spawnX = parentPos
        ? parentPos.x
        : node.worldX * 0.65
      const spawnY = parentPos
        ? parentPos.y
        : node.worldY * 0.65
      const rawRatio = getIconRatio(fullId)
      animNodes.set(node.id, {
        x: spawnX,
        y: spawnY,
        tx: node.worldX,
        ty: node.worldY,
        alpha: 0,
        sepX: 0,
        sepY: 0,
        fullId,
        visualRatio: Math.max(1, Math.min(2.2, rawRatio)),
        wasHidden: false,
      })
    }
  }
  if (batchIds.length > 0) {
    const preAcquired = acquireIconSvgsBatch(batchIds)
    for (let i = 0; i < preAcquired.length; i++) {
      if (preAcquired[i])
        releaseIconSvg(batchIds[i], preAcquired[i])
    }
  }

  geometrySettled = false
  sepSettleFrames = 0
  if (currentNodeName.value && nextGraph.rootId === currentNodeName.value && nextGraph.rootId !== prevGraph?.rootId)
    recordHistory(nextGraph.rootId)

  void nextTick(() => {
    syncDomElementMaps()
    scheduleFrame()
  })
}, { immediate: true })

watch(hoveredId, () => {
  if (geometrySettled && rafId === undefined && pooledLayouts.size > 0)
    applyHoverStyles()
  else
    scheduleFrame()
})

watch([
  distortion,
  iconSize,
  viewport,
  topInset,
  hasActiveQuery,
], () => {
  geometrySettled = false
  scheduleFrame()
})

watch(graphSearchOnly, (only) => {
  if (only && currentNodeName.value && !icons.value.includes(currentNodeName.value))
    selectIcon('')
  geometrySettled = false
  scheduleFrame()
})

// --- Pointer drag & wheel scroll/zoom navigation ---
interface DragState {
  pointerId: number
  startX: number
  startY: number
  lastX: number
  lastY: number
  lastTime: number
  moved: boolean
}
let dragState: DragState | null = null

function onPointerDown(event: PointerEvent) {
  if (event.button !== 0)
    return
  if ((event.target as HTMLElement)?.closest('[data-graph-hud]'))
    return
  velX = 0
  velY = 0
  dragState = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    lastX: event.clientX,
    lastY: event.clientY,
    lastTime: performance.now(),
    moved: false,
  }
}

function onPointerMove(event: PointerEvent) {
  if (!dragState || event.pointerId !== dragState.pointerId)
    return

  const totalDx = event.clientX - dragState.startX
  const totalDy = event.clientY - dragState.startY
  if (!dragState.moved) {
    if (Math.hypot(totalDx, totalDy) < DRAG_THRESHOLD_PX)
      return
    dragState.moved = true
    isDragging.value = true
    hoveredId.value = null
    try {
      stageRef.value?.setPointerCapture(event.pointerId)
    }
    catch {
      // Ignore synthetic events without active pointer capture
    }
  }

  const now = performance.now()
  const dt = Math.max(8, now - dragState.lastTime)
  const stepX = (event.clientX - dragState.lastX) / Math.max(0.4, camera.zoom)
  const stepY = (event.clientY - dragState.lastY) / Math.max(0.4, camera.zoom)

  targetCamera.x -= stepX
  targetCamera.y -= stepY
  clampCamera(targetCamera)

  // Exponentially smoothed release velocity (scaled to ~16ms frame)
  const frameFactor = 16 / dt
  velX = velX * 0.45 + (-stepX * frameFactor) * 0.55
  velY = velY * 0.45 + (-stepY * frameFactor) * 0.55

  dragState.lastX = event.clientX
  dragState.lastY = event.clientY
  dragState.lastTime = now
  cancelScheduledExpand()
  scheduleFrame()
}

function finishDrag(event: PointerEvent) {
  if (!dragState || event.pointerId !== dragState.pointerId)
    return
  const wasDragging = dragState.moved
  dragState = null
  isDragging.value = false
  if (wasDragging) {
    suppressClickUntil = performance.now() + 180
    // Clamp inertia speed
    const speed = Math.hypot(velX, velY)
    if (speed > 34) {
      velX = (velX / speed) * 34
      velY = (velY / speed) * 34
    }
    scheduleExpandCheck()
    scheduleFrame()
  }
}

function onWheel(event: WheelEvent) {
  if ((event.target as HTMLElement)?.closest('[data-graph-hud]'))
    return
  event.preventDefault()

  if (event.ctrlKey || event.metaKey) {
    const zoomFactor = Math.exp(-event.deltaY * 0.0045)
    adjustZoom(zoomFactor)
    scheduleExpandCheck()
    return
  }

  velX = 0
  velY = 0
  const scale = 1 / Math.max(0.5, camera.zoom)
  targetCamera.x += event.deltaX * scale
  targetCamera.y += event.deltaY * scale
  clampCamera(targetCamera)
  scheduleExpandCheck()
  scheduleFrame()
}

// --- Keyboard navigation (when not typing in inputs) ---
function isTypingElement(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return Boolean(el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)))
}

function onKeyDown(event: KeyboardEvent) {
  if (isTypingElement(event.target) || event.metaKey || event.ctrlKey)
    return
  if (event.altKey) {
    if (event.key === 'ArrowLeft' && canGoBack.value) {
      event.preventDefault()
      goBackHistory()
    }
    else if (event.key === 'ArrowRight' && canGoForward.value) {
      event.preventDefault()
      goForwardHistory()
    }
    return
  }
  const step = 90 / Math.max(0.5, camera.zoom)
  switch (event.key) {
    case 'Escape':
      if (current.value) {
        event.preventDefault()
        selectIcon('')
      }
      break
    case 'ArrowLeft':
      event.preventDefault()
      targetCamera.x -= step
      clampCamera(targetCamera)
      scheduleExpandCheck()
      scheduleFrame()
      break
    case 'ArrowRight':
      event.preventDefault()
      targetCamera.x += step
      clampCamera(targetCamera)
      scheduleExpandCheck()
      scheduleFrame()
      break
    case 'ArrowUp':
      event.preventDefault()
      targetCamera.y -= step
      clampCamera(targetCamera)
      scheduleExpandCheck()
      scheduleFrame()
      break
    case 'ArrowDown':
      event.preventDefault()
      targetCamera.y += step
      clampCamera(targetCamera)
      scheduleExpandCheck()
      scheduleFrame()
      break
    case '0':
    case 'Home':
      event.preventDefault()
      recenterCamera(true)
      break
    case 'Backspace':
      if (canGoBack.value) {
        event.preventDefault()
        goBackHistory()
      }
      break
  }
}

// --- Sync external selection & search ---
watch([search, sketchMatches], () => {
  recenterCamera(false)
})

watch(current, (next, prev) => {
  if (!next || next === prev)
    return
  const stripped = stripNs(next)
  if (!stripped)
    return
  recenterCamera(false)
})

watch(singleCollectionId, () => {
  historyStack.value = []
  historyIndex.value = -1
  hoveredId.value = null
  recenterCamera(true)
})

// --- Load semantic alias table & visual sketch index ---
async function loadIndices() {
  const seq = ++loadSeq
  const colId = singleCollectionId.value

  if (!aliasReady.value) {
    void ensureAliasIndex().then((idx) => {
      if (idx)
        aliasReady.value = true
    })
  }

  if (!colId) {
    collectionIndex.value = null
    visualLoading.value = false
    return
  }

  visualLoading.value = true
  try {
    const [idx] = await Promise.all([
      getCollectionSketchIndex(colId, sketchAlgorithm.value, false),
      ensureAliasIndex(),
    ])
    if (seq !== loadSeq || singleCollectionId.value !== colId)
      return
    collectionIndex.value = idx
    aliasReady.value = getCachedAliasIndex() !== null
  }
  catch {
    if (seq === loadSeq)
      collectionIndex.value = null
  }
  finally {
    if (seq === loadSeq)
      visualLoading.value = false
  }
}

watch([singleCollectionId, sketchAlgorithm], () => {
  collectionIndex.value = null
  void loadIndices()
}, { immediate: true })

// --- Stage size & top bar inset measurement ---
let resizeObserver: ResizeObserver | undefined
let unsubRatio: (() => void) | undefined

function measureStage(schedule = true) {
  const el = stageRef.value
  if (!el)
    return
  let changed = false
  const rect = el.getBoundingClientRect()
  if (rect.width > 0 && rect.height > 0) {
    const nextW = Math.round(rect.width)
    const nextH = Math.round(rect.height)
    if (nextW !== viewport.value.width || nextH !== viewport.value.height) {
      viewport.value = {
        width: nextW,
        height: nextH,
      }
      changed = true
    }
  }
  const main = el.closest<HTMLElement>('[data-slot="collection-main"]')
  let nextTop = 0
  if (main) {
    const raw = getComputedStyle(main).getPropertyValue('--top-bar-height')
    const parsed = Number.parseFloat(raw)
    nextTop = Number.isFinite(parsed) && window.innerWidth >= 768
      ? parsed
      : 0
  }
  if (nextTop !== topInset.value) {
    topInset.value = nextTop
    changed = true
  }
  if (changed && schedule)
    scheduleFrame()
}

const onWindowResize = () => measureStage(true)

onMounted(() => {
  measureStage(false)
  syncDomElementMaps()
  // Snap initial root position immediately so View Transitions capture the focal node at dome center
  const primaryRoot = animNodes.get(graph.value.rootId)
  if (primaryRoot) {
    primaryRoot.x = primaryRoot.tx
    primaryRoot.y = primaryRoot.ty
    primaryRoot.alpha = 1
  }
  renderFrame()
  scheduleFrame()
  if (typeof ResizeObserver !== 'undefined' && stageRef.value) {
    resizeObserver = new ResizeObserver(onWindowResize)
    resizeObserver.observe(stageRef.value)
  }
  unsubRatio = onIconRatioChange(() => {
    for (const anim of animNodes.values())
      anim.visualRatio = Math.max(1, Math.min(2.2, getIconRatio(anim.fullId)))
    geometrySettled = false
    scheduleFrame()
  })
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('resize', onWindowResize, { passive: true })
})

onBeforeUnmount(() => {
  if (rafId !== undefined)
    cancelAnimationFrame(rafId)
  if (rebuildTimer !== undefined)
    clearTimeout(rebuildTimer)
  cancelScheduledExpand()
  resizeObserver?.disconnect()
  unsubRatio?.()
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('resize', onWindowResize)
})

function formatPercent(score: number): string {
  return `${Math.round(Math.max(0, Math.min(1, score)) * 100)}%`
}

function relationLabel(node: IconGraphNode): string {
  if (node.depth === 0) {
    if (isGraphOverview.value)
      return 'Cluster hub'
    if (hasMultiCenter.value) {
      const idx = graph.value.rootIds.indexOf(node.id)
      return idx >= 0
        ? `Top match #${idx + 1}`
        : 'Top match'
    }
    return 'Selected'
  }
  if (node.kind === 'both')
    return 'Semantic + Visual'
  if (node.kind === 'visual')
    return 'Visual'
  return 'Semantic'
}

const domeRingIndices = [
  0,
  1,
  2,
  3,
  4,
]
const domeMeridianIndices = [0, 1, 2, 3, 4, 5, 6, 7]
</script>

<template>
  <div
    ref="stageRef"
    class="fisheye-stage"
    :class="{ 'is-dragging': isDragging }"
    :style="{ '--graph-top-inset': `${topInset}px`, '--graph-icon-px': `${baseIconPx}px` }"
    role="region"
    aria-label="Interactive fisheye icon relation graph"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="finishDrag"
    @pointercancel="finishDrag"
    @wheel="onWheel"
    @click="onStageClick"
    @dblclick="onStageDoubleClick"
  >
    <!-- Spherical dome backdrop & curved geodesic relation edges -->
    <svg
      class="fisheye-svg"
      :viewBox="`0 0 ${viewport.width} ${viewport.height}`"
      aria-hidden="true"
    >
      <g :transform="`translate(0 ${lensViewportOffsetY().toFixed(1)})`">
        <g ref="domeMeridiansRef" class="dome-meridians">
          <path v-for="m in domeMeridianIndices" :key="`m-${m}`" class="dome-line" />
        </g>
        <g ref="domeRingsRef" class="dome-rings">
          <path v-for="r in domeRingIndices" :key="`r-${r}`" class="dome-ring" />
        </g>

        <g ref="edgesGroupRef" class="graph-edges">
          <path
            v-for="edge in graph.edges"
            :key="edge.id"
            :data-edge-id="edge.id"
            class="graph-edge"
            :class="[
              `edge-${edge.kind}`,
              { 'is-cross': edge.isCrossLink },
            ]"
          />
        </g>

        <g ref="arrowsGroupRef" class="graph-arrows">
          <path
            v-for="edge in graph.edges"
            :key="`a-${edge.id}`"
            :data-arrow-id="edge.id"
            d="M -4.5 -2.4 L 0 0 L -4.5 2.4 Z"
            class="graph-arrow"
            :class="`arrow-${edge.kind}`"
          />
        </g>
      </g>
    </svg>

    <!-- GPU-transformed interactive icon nodes -->
    <div ref="nodesContainerRef" class="fisheye-nodes">
      <p v-if="!graph.nodes.length" class="fisheye-empty">
        No matching icons to display in the graph.
      </p>
      <button
        v-for="node in graph.nodes"
        :key="node.id"
        type="button"
        data-graph-node
        :data-graph-node-id="node.id"
        class="graph-node"
        :class="[
          `depth-${node.depth}`,
          `kind-${node.kind}`,
          {
            'is-root': node.depth === 0 && !isGraphOverview,
            'is-primary-root': node.id === graph.rootId && !isGraphOverview,
            'is-center-peer': node.depth === 0 && node.id !== graph.rootId && !isGraphOverview,
            'is-overview-hub': node.depth === 0 && isGraphOverview,
            'is-bag': bagSet.has(toFullId(node.id)),
            'is-current': current === toFullId(node.id),
            'is-search': hasActiveQuery && node.isSearchMatch,
            'is-search-related': hasActiveQuery && !graphSearchOnly && !node.isSearchMatch,
          },
        ]"
        :aria-label="current === toFullId(node.id) ? `${toFullId(node.id)} (selected, click to deselect)` : `${toFullId(node.id)} (${relationLabel(node)}, click to select)`"
        :aria-pressed="activeMode === 'select' ? bagSet.has(toFullId(node.id)) : current === toFullId(node.id)"
        @click="onNodeClick(node, $event)"
        @pointerenter="hoveredId = node.id"
        @pointerleave="hoveredId === node.id && (hoveredId = null)"
        @focus="hoveredId = node.id"
        @blur="hoveredId === node.id && (hoveredId = null)"
      >
        <span
          v-graph-icon="toFullId(node.id)"
          class="node-icon"
          aria-hidden="true"
        />
        <span class="node-label">{{ shortLabel(node.id) }}</span>
      </button>
    </div>

    <!-- Top-left floating experimental badge & back/forward history controls -->
    <div class="hud-top-left" data-graph-hud>
      <div class="hud-top-row">
        <div
          v-if="historyStack.length > 1"
          class="hud-pill hud-history"
          role="group"
          aria-label="Graph navigation history"
        >
          <button
            type="button"
            class="hud-icon-btn"
            :disabled="!canGoBack"
            aria-label="Previous icon"
            :title="backTargetLabel ? `Back to ${backTargetLabel} (Backspace)` : 'Back'"
            @click="goBackHistory"
          >
            ←
          </button>
          <button
            type="button"
            class="hud-icon-btn"
            :disabled="!canGoForward"
            aria-label="Next icon"
            :title="forwardTargetLabel ? `Forward to ${forwardTargetLabel} (Alt+→)` : 'Forward'"
            @click="goForwardHistory"
          >
            →
          </button>
        </div>

        <div class="hud-pill hud-meta">
          <span class="hud-badge">Experimental</span>
          <span class="hud-stat">
            <template v-if="hasActiveQuery && !graphSearchOnly && searchGraphStats.related > 0">
              {{ searchGraphStats.matches }} matches · {{ searchGraphStats.related }} related · {{ graph.edges.length }} links
            </template>
            <template v-else>
              {{ graph.nodes.length }} icons · {{ graph.edges.length }} links
            </template>
          </span>
          <span v-if="visualLoading" class="hud-indexing">
            Indexing shapes…
          </span>
        </div>
      </div>
    </div>

    <!-- Bottom floating HUD bar: controls, inspector, and zoom -->
    <div class="hud-bottom-bar" data-graph-hud>
      <div class="hud-pill hud-controls">
        <div class="hud-group" role="group" aria-label="Relation type">
          <button
            type="button"
            class="hud-seg"
            :aria-pressed="relationMode === 'all'"
            @click="relationMode = 'all'"
          >
            All
          </button>
          <button
            type="button"
            class="hud-seg"
            :aria-pressed="relationMode === 'semantic'"
            @click="relationMode = 'semantic'"
          >
            <span class="legend-dot dot-semantic" aria-hidden="true" />
            Semantic
          </button>
          <button
            type="button"
            class="hud-seg"
            :disabled="!hasVisualIndex && !visualLoading"
            :title="singleCollectionId ? 'Connect visually similar shapes' : 'Visual shape matching is available inside a single collection'"
            :aria-pressed="relationMode === 'visual'"
            @click="relationMode = 'visual'"
          >
            <span class="legend-dot dot-visual" aria-hidden="true" />
            Visual
          </button>
        </div>

        <template v-if="hasActiveQuery">
          <span class="hud-divider" aria-hidden="true" />

          <div class="hud-group" role="group" aria-label="Search results filter">
            <button
              type="button"
              class="hud-seg"
              :aria-pressed="graphSearchOnly"
              title="Only show icons matching the current search"
              @click="graphSearchOnly = !graphSearchOnly"
            >
              <span class="legend-dot dot-search" aria-hidden="true" />
              Search only
            </button>
          </div>
        </template>

        <span class="hud-divider" aria-hidden="true" />

        <div class="hud-group" role="group" aria-label="Network depth">
          <span class="hud-field-label">Levels</span>
          <button
            v-for="d in [2, 3, 4, 5]"
            :key="d"
            type="button"
            class="hud-seg hud-seg-num"
            :aria-pressed="maxDepth === d"
            @click="maxDepth = d"
          >
            {{ d }}
          </button>
        </div>

        <span class="hud-divider" aria-hidden="true" />

        <label class="hud-slider-wrap">
          <span class="hud-field-label">Fisheye</span>
          <input
            v-model.number="distortion"
            type="range"
            min="0"
            max="2.6"
            step="0.05"
            class="hud-slider"
            aria-label="Fisheye lens distortion strength"
          >
        </label>
      </div>

      <div v-if="hoveredNode || rootNode" class="hud-pill hud-inspector">
        <template v-if="hoveredNode">
          <code class="inspector-id">{{ toFullId(hoveredNode.id) }}</code>
          <span
            v-if="hasActiveQuery && !graphSearchOnly && hoveredNode.depth > 0"
            class="inspector-kind"
            :class="hoveredNode.isSearchMatch ? 'kind-tag-search' : 'kind-tag-related'"
          >
            {{ hoveredNode.isSearchMatch ? 'Match' : 'Related' }}
          </span>
          <span class="inspector-kind" :class="`kind-tag-${hoveredNode.kind}`">
            {{ relationLabel(hoveredNode) }}
          </span>
          <span v-if="hoveredMatchDetail" class="inspector-scores">
            {{ formatScorePercent(hoveredMatchDetail.score) }}
            <template v-if="hoveredMatchDetail.textScore !== undefined && hoveredMatchDetail.sketchScore !== undefined">
              ({{ formatScoreBreakdown(hoveredMatchDetail) }})
            </template>
            <template v-else-if="hoveredMatchDetail.predictedFrom">
              · via "{{ hoveredMatchDetail.predictedFrom.word }}"
            </template>
          </span>
          <span v-if="hoveredNode.depth > 0" class="inspector-scores">
            <template v-if="hoveredNode.semanticScore > 0">
              Sem {{ formatPercent(hoveredNode.semanticScore) }}
            </template>
            <template v-if="hoveredNode.semanticScore > 0 && hoveredNode.visualScore > 0">
              ·
            </template>
            <template v-if="hoveredNode.visualScore > 0">
              Vis {{ formatPercent(hoveredNode.visualScore) }}
            </template>
          </span>
          <span class="inspector-hint">
            {{ current === toFullId(hoveredNode.id) ? 'Click to deselect' : 'Click to select' }}
          </span>
        </template>
        <template v-else-if="isGraphOverview">
          <span class="inspector-kind kind-tag-overview">
            Overview
          </span>
          <span class="inspector-scores">
            {{ graph.rootIds.length }} clusters
          </span>
          <span class="inspector-hint">
            Click any icon to select
          </span>
        </template>
        <template v-else-if="rootNode">
          <span v-if="hasMultiCenter" class="inspector-kind kind-tag-root">
            {{ graph.rootIds.length }} top matches
          </span>
          <code class="inspector-id">{{ toFullId(rootNode.id) }}</code>
          <span class="inspector-scores">
            <template v-if="relationStats.both + relationStats.semantic > 0">
              {{ relationStats.both + relationStats.semantic }} semantic
            </template>
            <template v-if="(relationStats.both + relationStats.semantic > 0) && relationStats.visual > 0">
              ·
            </template>
            <template v-if="relationStats.visual > 0">
              {{ relationStats.visual }} visual
            </template>
          </span>
          <button
            v-if="current !== toFullId(rootNode.id)"
            type="button"
            class="hud-action-btn"
            @click="selectIcon(toFullId(rootNode.id))"
          >
            Select
          </button>
          <button
            v-else
            type="button"
            class="hud-action-btn"
            @click="selectIcon('')"
          >
            Deselect
          </button>
        </template>
      </div>

      <div class="hud-pill hud-zoom">
        <button
          type="button"
          class="hud-icon-btn"
          aria-label="Zoom out"
          title="Zoom out"
          @click="adjustZoom(0.84)"
        >
          −
        </button>
        <button
          type="button"
          class="hud-zoom-val"
          aria-label="Reset zoom and center graph"
          title="Recenter canvas (0)"
          @click="recenterCamera(true)"
        >
          {{ zoomPercent }}%
        </button>
        <button
          type="button"
          class="hud-icon-btn"
          aria-label="Zoom in"
          title="Zoom in"
          @click="adjustZoom(1.19)"
        >
          +
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.fisheye-stage {
  --graph-semantic: color-mix(in srgb, var(--k-muted) 82%, var(--k-accent) 18%);
  --graph-visual: color-mix(in srgb, var(--k-muted) 82%, light-dark(#6366f1, #818cf8) 18%);
  --graph-both: color-mix(in srgb, var(--k-muted) 72%, var(--k-accent) 28%);
  --graph-semantic-active: color-mix(in srgb, var(--k-muted) 22%, var(--k-accent) 78%);
  --graph-visual-active: color-mix(in srgb, var(--k-muted) 24%, light-dark(#6366f1, #818cf8) 76%);
  --graph-both-active: var(--k-accent);

  position: relative;
  z-index: 0;
  isolation: isolate;
  flex: 1 1 0;
  width: 100%;
  min-height: max(540px, calc(100dvh - 180px));
  overflow: hidden;
  user-select: none;
  touch-action: none;
  cursor: grab;
  background:
    radial-gradient(
      ellipse 78% 72% at 50% calc(50% + var(--graph-top-inset, 0px) * 0.42),
      color-mix(in srgb, var(--k-accent) 3.5%, transparent) 0%,
      transparent 76%
    ),
    var(--k-surface);
}

@media (min-width: 768px) {
  .fisheye-stage {
    min-height: 100%;
  }
}

.fisheye-stage.is-dragging {
  cursor: grabbing;
}

.fisheye-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  mask-image:
    linear-gradient(to right, transparent 0, #000 72px, #000 calc(100% - 72px), transparent 100%),
    linear-gradient(
      to bottom,
      transparent 0,
      #000 calc(var(--graph-top-inset, 0px) + 56px),
      #000 calc(100% - 72px),
      transparent 100%
    );
  mask-composite: intersect;
  -webkit-mask-image:
    linear-gradient(to right, transparent 0, #000 72px, #000 calc(100% - 72px), transparent 100%),
    linear-gradient(
      to bottom,
      transparent 0,
      #000 calc(var(--graph-top-inset, 0px) + 56px),
      #000 calc(100% - 72px),
      transparent 100%
    );
  -webkit-mask-composite: source-in;
}

.dome-ring,
.dome-line {
  fill: none;
  stroke: var(--k-line);
  stroke-width: 1;
  opacity: 0.16;
}

.dome-ring {
  stroke-dasharray: 4 6;
}

.dome-line {
  opacity: 0.09;
}

.graph-edge {
  fill: none;
  stroke-linecap: round;
  transition:
    opacity 0.16s ease,
    stroke 0.16s ease,
    stroke-width 0.16s ease;
}

.graph-edge.edge-semantic {
  stroke: var(--graph-semantic);
  stroke-width: 1;
}

.graph-edge.edge-visual {
  stroke: var(--graph-visual);
  stroke-width: 1;
  stroke-dasharray: 4 3.5;
}

.graph-edge.edge-both {
  stroke: var(--graph-both);
  stroke-width: 1.1;
}

.graph-edge.is-cross {
  stroke-width: 1;
  stroke-dasharray: 2.5 3.5;
}

.graph-edge[data-highlighted] {
  stroke-width: 1.65;
}

.graph-arrow {
  transition:
    opacity 0.16s ease,
    fill 0.16s ease;
}

.graph-edge.edge-semantic[data-highlighted] {
  stroke: var(--graph-semantic-active);
}

.graph-edge.edge-visual[data-highlighted] {
  stroke: var(--graph-visual-active);
}

.graph-edge.edge-both[data-highlighted] {
  stroke: var(--graph-both-active);
}

.graph-arrow.arrow-semantic {
  fill: var(--graph-semantic);
}

.graph-arrow.arrow-visual {
  fill: var(--graph-visual);
}

.graph-arrow.arrow-both {
  fill: var(--graph-both);
}

.graph-arrow.arrow-semantic[data-highlighted] {
  fill: var(--graph-semantic-active);
}

.graph-arrow.arrow-visual[data-highlighted] {
  fill: var(--graph-visual-active);
}

.graph-arrow.arrow-both[data-highlighted] {
  fill: var(--graph-both-active);
}

.fisheye-nodes {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.fisheye-empty {
  position: absolute;
  top: 50%;
  left: 50%;
  margin: 0;
  transform: translate(-50%, -50%);
  color: var(--k-muted);
  font-size: 0.9rem;
}

.graph-node {
  position: absolute;
  top: 0;
  left: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 6px 7px;
  border: 1px solid color-mix(in srgb, var(--k-line) 72%, transparent);
  border-radius: calc(var(--k-radius) * 0.9);
  background: color-mix(in srgb, var(--k-fg) 3.5%, var(--k-surface));
  color: var(--k-icon);
  cursor: pointer;
  pointer-events: auto;
  will-change: transform, opacity;
  transition:
    border-color 0.14s ease,
    color 0.14s ease,
    background-color 0.14s ease,
    box-shadow 0.14s ease;
}

.graph-node:where(.is-search:not(.is-root)) {
  border-color: color-mix(in srgb, var(--k-accent) 34%, var(--k-line));
  background: color-mix(in srgb, var(--k-accent) 6.5%, var(--k-surface));
  color: var(--k-fg);
}

.graph-node:where(.is-search-related:not(.is-root)) {
  border-style: dashed;
  border-color: color-mix(in srgb, var(--k-line) 64%, transparent);
  background: color-mix(in srgb, var(--k-fg) 2%, var(--k-surface));
  color: color-mix(in srgb, var(--k-icon) 78%, var(--k-muted));
}

.graph-node:hover,
.graph-node[data-hovered],
.graph-node:focus-visible {
  border-style: solid;
  border-color: color-mix(in srgb, var(--k-accent) 65%, var(--k-line));
  background: color-mix(in srgb, var(--k-accent) 12%, var(--k-surface));
  color: var(--k-accent);
  box-shadow: 0 2px 14px color-mix(in srgb, var(--k-accent) 16%, transparent);
  outline: none;
}

.graph-node[data-connected] {
  border-style: solid;
  border-color: color-mix(in srgb, var(--k-accent) 35%, var(--k-line));
  color: var(--k-fg);
}

.graph-node.is-root {
  padding: 8px 9px;
  border-color: color-mix(in srgb, var(--k-accent) 44%, var(--k-line));
  border-radius: calc(var(--k-radius) * 1.15);
  background: color-mix(in srgb, var(--k-accent) 11%, var(--k-surface));
  color: var(--k-accent);
  box-shadow: 0 2px 20px color-mix(in srgb, var(--k-accent) 18%, transparent);
}

.graph-node.is-center-peer {
  padding: 8px 9px;
  border-color: color-mix(in srgb, var(--k-accent) 32%, var(--k-line));
  border-radius: calc(var(--k-radius) * 1.05);
  background: color-mix(in srgb, var(--k-accent) 8%, var(--k-surface));
  color: color-mix(in srgb, var(--k-accent) 82%, var(--k-fg));
  box-shadow: 0 2px 14px color-mix(in srgb, var(--k-accent) 12%, transparent);
}

.graph-node.is-overview-hub {
  padding: 8px 9px;
  border-color: color-mix(in srgb, var(--k-fg) 18%, var(--k-line));
  border-radius: calc(var(--k-radius) * 1.05);
  background: color-mix(in srgb, var(--k-fg) 6%, var(--k-surface));
  color: var(--k-fg);
  box-shadow: 0 2px 12px rgb(0 0 0 / 8%);
}

.graph-node.is-bag {
  border-style: solid;
  border-color: color-mix(in srgb, var(--k-accent) 55%, var(--k-line));
  background: color-mix(in srgb, var(--k-accent) 15%, var(--k-surface));
  color: var(--k-accent);
}

.graph-node.is-current:not(.is-root) {
  border-style: solid;
  border-color: color-mix(in srgb, var(--k-accent) 48%, var(--k-line));
  color: var(--k-accent);
}

.graph-node.depth-1 {
  padding: 7px 8px;
}

.graph-node.depth-2,
.graph-node.depth-3,
.graph-node.depth-4,
.graph-node.depth-5 {
  padding: 5px 6px;
}

.dot-semantic {
  background: var(--graph-semantic);
}

.dot-visual {
  background: var(--graph-visual);
}

.dot-search {
  background: var(--k-accent);
}

.node-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: var(--graph-icon-px, 24px);
  line-height: 1;
  min-width: 1em;
  min-height: 1em;
  transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);
}

.graph-node:hover .node-icon,
.graph-node[data-hovered] .node-icon,
.graph-node:focus-visible .node-icon {
  transform: scale(1.14);
}

.graph-node.depth-0 .node-icon {
  font-size: calc(var(--graph-icon-px, 24px) * 1.3);
}

.graph-node.is-primary-root .node-icon {
  color: var(--k-accent);
}

.graph-node.depth-1 .node-icon {
  font-size: calc(var(--graph-icon-px, 24px) * 1.1);
}

.graph-node.depth-2 .node-icon {
  font-size: var(--graph-icon-px, 24px);
}

.graph-node.depth-3 .node-icon {
  font-size: calc(var(--graph-icon-px, 24px) * 0.8);
}

.graph-node.depth-4 .node-icon {
  font-size: calc(var(--graph-icon-px, 24px) * 0.68);
}

.graph-node.depth-5 .node-icon {
  font-size: calc(var(--graph-icon-px, 24px) * 0.6);
}

.node-icon :deep(svg) {
  display: block;
  width: auto;
  max-width: 2.2em;
  height: 1em;
}

.node-label {
  position: absolute;
  top: calc(100% + 4px);
  left: 50%;
  transform: translateX(-50%);
  padding: 2px 6px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--k-raised) 94%, transparent);
  color: var(--k-fg);
  font-family: var(--k-font-mono);
  font-size: 0.6875rem;
  line-height: 1.2;
  white-space: nowrap;
  box-shadow: 0 2px 10px rgb(0 0 0 / 12%);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.12s ease;
}

.graph-node:hover .node-label,
.graph-node[data-hovered] .node-label,
.graph-node:focus-visible .node-label {
  opacity: 1;
}

/* Floating frosted HUD */
.hud-top-left,
.hud-bottom-bar {
  position: absolute;
  z-index: 600;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  pointer-events: none;
}

.hud-top-left {
  top: calc(var(--graph-top-inset, 0px) + 12px);
  left: 16px;
  flex-direction: column;
  align-items: flex-start;
  max-width: calc(100% - 32px);
}

.hud-bottom-bar {
  right: 16px;
  bottom: 16px;
  left: 16px;
  justify-content: space-between;
}

.hud-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  border: 1px solid var(--k-line);
  border-radius: 999px;
  background: color-mix(in srgb, var(--k-surface) 84%, transparent);
  backdrop-filter: blur(8px) saturate(135%);
  color: var(--k-fg);
  font-size: 0.7rem;
  line-height: 1.2;
  box-shadow: 0 3px 12px rgb(0 0 0 / 7%);
  pointer-events: auto;
}

.hud-badge {
  padding: 2px 7px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--k-accent) 16%, transparent);
  color: var(--k-accent);
  font-weight: 600;
  font-size: 0.6875rem;
  letter-spacing: 0.02em;
}

.hud-stat {
  color: var(--k-muted);
}

.hud-indexing {
  color: var(--graph-visual);
  font-weight: 500;
}

.hud-top-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.hud-history {
  gap: 2px;
  padding: 2px 4px;
}

.hud-controls {
  flex-wrap: wrap;
  gap: 6px;
  padding: 4px 8px;
}

.hud-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.hud-divider {
  width: 1px;
  height: 16px;
  background: var(--k-line);
}

.hud-field-label {
  margin-inline: 4px 2px;
  color: var(--k-muted);
  font-size: 0.7rem;
}

.hud-seg {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--k-muted);
  font-size: 0.72rem;
  cursor: pointer;
  transition:
    background-color 0.14s,
    color 0.14s;
}

.hud-seg:hover:not(:disabled) {
  background: color-mix(in srgb, var(--k-accent) 10%, transparent);
  color: var(--k-fg);
}

.hud-seg[aria-pressed='true'] {
  background: color-mix(in srgb, var(--k-accent) 18%, transparent);
  color: var(--k-accent);
  font-weight: 600;
}

.hud-seg:disabled {
  opacity: 0.38;
  cursor: not-allowed;
}

.hud-seg-num {
  min-width: 24px;
  justify-content: center;
  padding-inline: 6px;
}

.legend-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
}

.hud-slider-wrap {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.hud-slider {
  width: 74px;
  accent-color: var(--k-accent);
  cursor: pointer;
}

.hud-inspector {
  gap: 8px;
  padding: 5px 12px;
  max-width: 100%;
}

.inspector-id {
  font-family: var(--k-font-mono);
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--k-fg);
}

.inspector-kind {
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 0.6875rem;
  font-weight: 600;
}

.kind-tag-overview {
  background: color-mix(in srgb, var(--k-fg) 10%, transparent);
  color: var(--k-fg);
}

.kind-tag-root,
.kind-tag-semantic {
  background: color-mix(in srgb, var(--graph-semantic) 16%, transparent);
  color: var(--graph-semantic);
}

.kind-tag-visual {
  background: color-mix(in srgb, var(--graph-visual) 18%, transparent);
  color: var(--graph-visual);
}

.kind-tag-both {
  background: color-mix(in srgb, var(--graph-both) 18%, transparent);
  color: var(--graph-both);
}

.kind-tag-search {
  background: color-mix(in srgb, var(--k-accent) 16%, transparent);
  color: var(--k-accent);
}

.kind-tag-related {
  background: color-mix(in srgb, var(--k-muted) 14%, transparent);
  color: var(--k-muted);
}

.inspector-scores,
.inspector-hint {
  color: var(--k-muted);
  font-size: 0.72rem;
  white-space: nowrap;
}

@media (max-width: 640px) {
  .inspector-hint {
    display: none;
  }
}

.hud-action-btn {
  padding: 3px 9px;
  border: 1px solid color-mix(in srgb, var(--k-accent) 45%, var(--k-line));
  border-radius: 999px;
  background: color-mix(in srgb, var(--k-accent) 12%, transparent);
  color: var(--k-accent);
  font-size: 0.72rem;
  font-weight: 600;
  cursor: pointer;
}

.hud-action-btn:hover {
  background: color-mix(in srgb, var(--k-accent) 22%, transparent);
}

.hud-zoom {
  gap: 2px;
  padding: 3px 5px;
}

.hud-icon-btn,
.hud-zoom-val {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 26px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--k-fg);
  font-size: 0.85rem;
  cursor: pointer;
}

.hud-icon-btn {
  width: 26px;
}

.hud-zoom-val {
  min-width: 44px;
  padding-inline: 6px;
  font-family: var(--k-font-mono);
  font-size: 0.72rem;
  color: var(--k-muted);
}

.hud-icon-btn:disabled {
  opacity: 0.32;
  cursor: default;
}

.hud-icon-btn:hover:not(:disabled),
.hud-zoom-val:hover {
  background: color-mix(in srgb, var(--k-accent) 12%, transparent);
  color: var(--k-accent);
}
</style>
