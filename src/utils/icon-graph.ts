import type { SketchIndex } from 'sketch-svg-match'
import type { AliasIndex, RelatedIconDetail, RelationKind, RelationMode } from './related-icons'
import {
  createNameIndex,
  findRelatedIconsDetailed,
  matchRelatedByNameDetailed,
} from './related-icons'

export type { RelationKind, RelationMode }

export interface IconGraphNode {
  id: string
  depth: number
  parentId: string | null
  score: number
  semanticScore: number
  visualScore: number
  kind: RelationKind | 'root'
  isSearchHint: boolean
  worldX: number
  worldY: number
  angle: number
}

export interface IconGraphEdge {
  id: string
  source: string
  target: string
  depth: number
  score: number
  semanticScore: number
  visualScore: number
  kind: RelationKind
  isCrossLink: boolean
}

export interface IconGraphData {
  rootId: string
  nodes: IconGraphNode[]
  edges: IconGraphEdge[]
  maxDepth: number
  worldRadius: number
}

export interface BuildIconGraphOptions {
  rootId: string
  pool: readonly string[]
  sketchIndex?: SketchIndex | null
  categories?: Record<string, string[]>
  searchHints?: readonly string[]
  relationMode?: RelationMode
  maxDepth?: number
  maxNodes?: number
  aliasIndex?: AliasIndex | null
}

export interface ExpandIconGraphOptions {
  graph: IconGraphData
  frontierIds: readonly string[]
  expandedIds: Set<string>
  pool: readonly string[]
  sketchIndex?: SketchIndex | null
  categories?: Record<string, string[]>
  relationMode?: RelationMode
  aliasIndex?: AliasIndex | null
  branchCap?: number
  maxTotalNodes?: number
}

export interface ExpandIconGraphResult {
  graph: IconGraphData
  addedNodes: IconGraphNode[]
  addedEdges: IconGraphEdge[]
}

export interface GraphCamera {
  x: number
  y: number
  zoom: number
}

export interface GraphViewport {
  width: number
  height: number
}

export interface ProjectedPoint {
  x: number
  y: number
  scale: number
  /** Subtle 3D spherical tilt around X axis (degrees). */
  tiltX: number
  /** Subtle 3D spherical tilt around Y axis (degrees). */
  tiltY: number
  /** Normalized radial distance from viewport center (`0` at center, `~1` near lens rim). */
  radialDist: number
  opacity: number
  visible: boolean
}

export interface ScreenNodeBox {
  id: string
  x: number
  y: number
  halfW: number
  halfH: number
  pinned?: boolean
}

export interface EdgeEndpointOffset {
  startDx: number
  startDy: number
  endDx: number
  endDy: number
}

export interface ProjectedEdgeGeometry {
  path: string
  tipX: number
  tipY: number
  tipAngle: number
  opacity: number
  visible: boolean
}

const DEFAULT_HUB_CANDIDATES = [
  'home',
  'house',
  'search',
  'star',
  'heart',
  'user',
  'arrow-right',
  'settings',
  'bell',
  'folder',
  'mail',
  'check',
  'compass',
  'sun',
  'cloud',
]

const RING_RADII = [0, 142, 278, 414, 550, 686]
const LEVEL_BRANCH_CAPS = [14, 5, 3, 2, 2]
const LEVEL_TOTAL_CAPS = [1, 14, 56, 118, 175, 230]

function stripPrefix(id: string): string {
  const colon = id.indexOf(':')
  return colon >= 0
    ? id.slice(colon + 1)
    : id
}

/**
 * Whether the experimental fisheye relation graph view is enabled for the given page/collection.
 * Disabled on the home index, `/collection/all`, and flag collections (`category === 'Flags'`).
 */
export function isGraphViewSupported(options: {
  isHome?: boolean
  collectionId?: string | null
  collectionCategory?: string | null
}): boolean {
  if (options.isHome)
    return false
  if (!options.collectionId || options.collectionId === 'all')
    return false
  if (options.collectionCategory?.toLowerCase() === 'flags')
    return false
  return true
}

/**
 * Pick an informative default focal icon when none is explicitly selected.
 */
export function pickDefaultGraphRoot(
  pool: readonly string[],
  options: {
    focus?: string | null
    current?: string | null
    search?: string
  } = {},
): string | null {
  if (!pool.length)
    return null

  const poolSet = new Set(pool)
  if (options.focus && poolSet.has(options.focus))
    return options.focus
  if (options.current && poolSet.has(options.current))
    return options.current
  if (options.search?.trim())
    return pool[0]

  // Prefer a recognizable, well-connected hub icon when browsing an unfiltered set
  for (const candidate of DEFAULT_HUB_CANDIDATES) {
    if (poolSet.has(candidate))
      return candidate
  }
  for (let i = 0; i < Math.min(pool.length, 400); i++) {
    const bare = stripPrefix(pool[i])
    if (DEFAULT_HUB_CANDIDATES.includes(bare))
      return pool[i]
  }
  return pool[0]
}

function buildCategoryLookup(categories?: Record<string, string[]>): Map<string, string[]> | null {
  if (!categories)
    return null
  const map = new Map<string, string[]>()
  for (const [cat, list] of Object.entries(categories)) {
    for (let i = 0; i < list.length; i++) {
      const id = list[i]
      let cats = map.get(id)
      if (!cats) {
        cats = []
        map.set(id, cats)
      }
      cats.push(cat)
    }
  }
  return map.size > 0
    ? map
    : null
}

function getCategorySiblings(
  iconId: string,
  categories: Record<string, string[]>,
  iconToCats: Map<string, string[]>,
  filterIds: ReadonlySet<string>,
  excludeIds: ReadonlySet<string>,
  limit: number,
): RelatedIconDetail[] {
  const cats = iconToCats.get(iconId)
  if (!cats?.length)
    return []
  const out: RelatedIconDetail[] = []
  const seen = new Set<string>()
  for (const cat of cats) {
    const members = categories[cat]
    if (!members)
      continue
    const idx = members.indexOf(iconId)
    const start = idx >= 0
      ? Math.max(0, idx - limit)
      : 0
    for (let step = 1; step < members.length && out.length < limit; step++) {
      const candidates = idx >= 0
        ? [members[idx + step], members[idx - step]]
        : [members[start + step - 1]]
      for (const candidate of candidates) {
        if (!candidate || candidate === iconId || seen.has(candidate) || excludeIds.has(candidate) || !filterIds.has(candidate))
          continue
        seen.add(candidate)
        out.push({
          id: candidate,
          score: 0.36,
          semanticScore: 0.36,
          visualScore: 0,
          kind: 'semantic',
        })
        if (out.length >= limit)
          break
      }
    }
  }
  return out
}

function edgeKey(a: string, b: string): string {
  return a < b
    ? `${a}\0${b}`
    : `${b}\0${a}`
}

/**
 * Build a multi-level semantic & visual icon relation network centered on `rootId`
 * and compute a deterministic, collision-relaxed radial layout in world coordinates.
 */
export function buildIconRelationGraph(options: BuildIconGraphOptions): IconGraphData {
  const {
    rootId,
    pool,
    sketchIndex = null,
    categories,
    searchHints,
    relationMode = 'all',
    aliasIndex,
  } = options
  const maxDepth = Math.max(1, Math.min(5, options.maxDepth ?? 4))
  const maxNodes = Math.max(8, Math.min(260, options.maxNodes ?? LEVEL_TOTAL_CAPS[maxDepth] ?? 175))

  if (!rootId || !pool.length) {
    return {
      rootId,
      nodes: [],
      edges: [],
      maxDepth,
      worldRadius: RING_RADII[maxDepth] ?? 500,
    }
  }

  const filterIds = new Set(pool)
  if (!filterIds.has(rootId))
    filterIds.add(rootId)

  const nameIndex = sketchIndex
    ? null
    : createNameIndex(pool.length <= 4000
        ? pool
        : pool.slice(0, 4000))
  const iconToCats = buildCategoryLookup(categories)
  const effectiveSketch = sketchIndex && sketchIndex.ids.length > 0
    ? sketchIndex
    : null
  const sketchFilterIds = effectiveSketch && pool.length < effectiveSketch.ids.length
    ? filterIds
    : undefined

  const searchHintSet = new Set(
    (searchHints ?? [])
      .filter(id => id !== rootId && filterIds.has(id))
      .slice(0, 12),
  )

  const nodeMap = new Map<string, IconGraphNode>()
  const edges: IconGraphEdge[] = []
  const seenEdges = new Set<string>()
  const crossLinkCount = new Map<string, number>()

  const rootNode: IconGraphNode = {
    id: rootId,
    depth: 0,
    parentId: null,
    score: 1,
    semanticScore: 1,
    visualScore: 1,
    kind: 'root',
    isSearchHint: searchHints?.[0] === rootId,
    worldX: 0,
    worldY: 0,
    angle: 0,
  }
  nodeMap.set(rootId, rootNode)

  function queryNeighbors(sourceId: string, limit: number, depth: number): RelatedIconDetail[] {
    const fetchLimit = depth >= 3
      ? Math.max(limit * 2, 10)
      : Math.max(limit * 3, 20)
    let results: RelatedIconDetail[]

    if (effectiveSketch && relationMode !== 'semantic') {
      results = findRelatedIconsDetailed(effectiveSketch, sourceId, {
        limit: fetchLimit,
        minVisualScore: relationMode === 'visual'
          ? 0.44
          : 0.60,
        minNameScore: depth === 0
          ? 0.42
          : 0.48,
        filterIds: sketchFilterIds,
        aliasIndex,
        relationMode,
      })

      // In `'all'` mode at the root, ensure visual-only shape matches appear alongside semantic ones
      if (relationMode === 'all' && depth === 0) {
        const visualCount = results.slice(0, limit).filter(r => r.kind === 'visual' || r.kind === 'both').length
        if (visualCount < 4) {
          const visualExtra = findRelatedIconsDetailed(effectiveSketch, sourceId, {
            limit: 10,
            minVisualScore: 0.50,
            filterIds: sketchFilterIds,
            aliasIndex,
            relationMode: 'visual',
          })
          const existing = new Set(results.map(r => r.id))
          const injected: RelatedIconDetail[] = []
          for (const v of visualExtra) {
            if (!existing.has(v.id)) {
              existing.add(v.id)
              injected.push(v)
              if (injected.length >= 4)
                break
            }
          }
          if (injected.length > 0) {
            const head = results.slice(0, Math.max(1, limit - injected.length))
            const tail = results.slice(Math.max(1, limit - injected.length))
            results = [
              ...head,
              ...injected,
              ...tail,
            ]
          }
        }
      }
    }
    else if (nameIndex) {
      results = matchRelatedByNameDetailed(nameIndex, sourceId, {
        limit: fetchLimit,
        minNameScore: depth === 0
          ? 0.40
          : 0.48,
        aliasIndex,
      })
    }
    else if (effectiveSketch) {
      results = findRelatedIconsDetailed(effectiveSketch, sourceId, {
        limit: fetchLimit,
        minNameScore: depth === 0
          ? 0.40
          : 0.48,
        filterIds: sketchFilterIds,
        aliasIndex,
        relationMode: 'semantic',
      })
    }
    else {
      results = []
    }

    // Blend top search matches into Level 1 when searching so search results lead the network
    if (depth === 0 && searchHintSet.size > 0) {
      const byId = new Map<string, RelatedIconDetail>()
      for (const r of results)
        byId.set(r.id, r)
      const hintList = Array.from(searchHintSet)
      for (let i = 0; i < Math.min(hintList.length, 9); i++) {
        const hintId = hintList[i]
        const boost = Math.max(0.55, 0.88 - i * 0.04)
        const existing = byId.get(hintId)
        if (existing) {
          existing.score = Math.max(existing.score, boost)
          existing.semanticScore = Math.max(existing.semanticScore, boost)
        }
        else {
          byId.set(hintId, {
            id: hintId,
            score: boost,
            semanticScore: boost,
            visualScore: 0,
            kind: 'semantic',
          })
        }
      }
      results = Array.from(byId.values()).sort((a, b) => b.score - a.score)
    }

    // Category / pool fallback when a node has sparse neighbors
    if (depth <= 1 && results.length < Math.min(4, limit) && categories && iconToCats) {
      const exclude = new Set<string>([
        sourceId,
        ...results.map(r => r.id),
      ])
      const siblings = getCategorySiblings(
        sourceId,
        categories,
        iconToCats,
        filterIds,
        exclude,
        limit - results.length,
      )
      results = [
        ...results,
        ...siblings,
      ]
    }

    // Last-resort local pool fallback only for the root if a set has no categories or visual index yet
    if (depth === 0 && results.length < Math.min(6, pool.length - 1)) {
      const exclude = new Set<string>([
        sourceId,
        ...results.map(r => r.id),
      ])
      const rootIdx = pool.indexOf(sourceId)
      for (let step = 1; step < pool.length && results.length < Math.min(8, limit); step++) {
        const candidates = rootIdx >= 0
          ? [pool[rootIdx + step], pool[rootIdx - step]]
          : [pool[step - 1]]
        for (const candidate of candidates) {
          if (!candidate || exclude.has(candidate))
            continue
          exclude.add(candidate)
          results.push({
            id: candidate,
            score: 0.25,
            semanticScore: 0.25,
            visualScore: 0,
            kind: 'semantic',
          })
          if (results.length >= Math.min(8, limit))
            break
        }
      }
    }

    return results
  }

  let frontier: IconGraphNode[] = [rootNode]

  for (let depth = 0; depth < maxDepth; depth++) {
    const nextFrontier: IconGraphNode[] = []
    const branchCap = LEVEL_BRANCH_CAPS[depth] ?? 2
    const levelTotalCap = Math.min(maxNodes, LEVEL_TOTAL_CAPS[depth + 1] ?? maxNodes)

    for (const parent of frontier) {
      if (nodeMap.size >= levelTotalCap && depth > 0)
        break

      const neighbors = queryNeighbors(parent.id, branchCap, depth)
      let addedForParent = 0

      for (const neighbor of neighbors) {
        if (neighbor.id === parent.id)
          continue

        const existing = nodeMap.get(neighbor.id)
        if (existing) {
          // Add selective cross-links between already-placed nodes at shallow levels
          const key = edgeKey(parent.id, existing.id)
          const parentLinks = crossLinkCount.get(parent.id) ?? 0
          const targetLinks = crossLinkCount.get(existing.id) ?? 0
          if (
            !seenEdges.has(key)
            && depth >= 1
            && existing.depth >= 1
            && Math.abs(existing.depth - parent.depth) <= 1
            && neighbor.score >= 0.58
            && parentLinks < 2
            && targetLinks < 2
          ) {
            seenEdges.add(key)
            crossLinkCount.set(parent.id, parentLinks + 1)
            crossLinkCount.set(existing.id, targetLinks + 1)
            edges.push({
              id: `${parent.id}->${existing.id}`,
              source: parent.id,
              target: existing.id,
              depth: Math.max(parent.depth, existing.depth),
              score: neighbor.score,
              semanticScore: neighbor.semanticScore,
              visualScore: neighbor.visualScore,
              kind: neighbor.kind,
              isCrossLink: true,
            })
          }
          continue
        }

        if (addedForParent >= branchCap || nodeMap.size >= levelTotalCap)
          continue

        const child: IconGraphNode = {
          id: neighbor.id,
          depth: depth + 1,
          parentId: parent.id,
          score: neighbor.score,
          semanticScore: neighbor.semanticScore,
          visualScore: neighbor.visualScore,
          kind: neighbor.kind,
          isSearchHint: searchHintSet.has(neighbor.id),
          worldX: 0,
          worldY: 0,
          angle: 0,
        }
        nodeMap.set(child.id, child)
        nextFrontier.push(child)
        addedForParent++

        const key = edgeKey(parent.id, child.id)
        seenEdges.add(key)
        edges.push({
          id: `${parent.id}->${child.id}`,
          source: parent.id,
          target: child.id,
          depth: depth + 1,
          score: neighbor.score,
          semanticScore: neighbor.semanticScore,
          visualScore: neighbor.visualScore,
          kind: neighbor.kind,
          isCrossLink: false,
        })
      }
    }

    frontier = nextFrontier
    if (!frontier.length || nodeMap.size >= maxNodes)
      break
  }

  const nodes = Array.from(nodeMap.values())
  layoutIconGraph(nodes, edges, maxDepth)

  let worldRadius = RING_RADII[Math.min(maxDepth, RING_RADII.length - 1)]
  for (const node of nodes) {
    const r = Math.hypot(node.worldX, node.worldY)
    if (r + 80 > worldRadius)
      worldRadius = r + 80
  }

  return {
    rootId,
    nodes,
    edges,
    maxDepth,
    worldRadius,
  }
}

/**
 * Incrementally expand an existing graph outward from frontier nodes that have
 * entered the viewport during drag/scroll navigation, keeping existing node
 * positions fixed so the canvas stays stable while new icons bloom outward.
 */
export function expandIconGraphFromNodes(options: ExpandIconGraphOptions): ExpandIconGraphResult | null {
  const {
    graph,
    frontierIds,
    expandedIds,
    pool,
    sketchIndex = null,
    categories,
    relationMode = 'all',
    aliasIndex,
    branchCap = 4,
    maxTotalNodes = 420,
  } = options

  if (!frontierIds.length || !graph.nodes.length || graph.nodes.length >= maxTotalNodes)
    return null

  const nodeMap = new Map<string, IconGraphNode>()
  for (const node of graph.nodes)
    nodeMap.set(node.id, node)

  const seenEdges = new Set<string>()
  const crossLinkCount = new Map<string, number>()
  for (const edge of graph.edges) {
    seenEdges.add(edgeKey(edge.source, edge.target))
    if (edge.isCrossLink) {
      crossLinkCount.set(edge.source, (crossLinkCount.get(edge.source) ?? 0) + 1)
      crossLinkCount.set(edge.target, (crossLinkCount.get(edge.target) ?? 0) + 1)
    }
  }

  const filterIds = new Set(pool)
  const effectiveSketch = sketchIndex && sketchIndex.ids.length > 0
    ? sketchIndex
    : null
  const sketchFilterIds = effectiveSketch && pool.length < effectiveSketch.ids.length
    ? filterIds
    : undefined
  const namePool = pool.length <= 4000
    ? pool
    : pool.slice(0, 4000)
  const iconToCats = buildCategoryLookup(categories)

  const addedNodes: IconGraphNode[] = []
  const addedEdges: IconGraphEdge[] = []
  let totalCount = graph.nodes.length

  for (const frontierId of frontierIds) {
    if (totalCount >= maxTotalNodes)
      break
    if (expandedIds.has(frontierId))
      continue
    const parent = nodeMap.get(frontierId)
    if (!parent)
      continue
    expandedIds.add(frontierId)

    const fetchLimit = Math.max(branchCap * 3, 14)
    let results: RelatedIconDetail[]
    if (effectiveSketch && relationMode !== 'semantic') {
      results = findRelatedIconsDetailed(effectiveSketch, frontierId, {
        limit: fetchLimit,
        minVisualScore: relationMode === 'visual'
          ? 0.44
          : 0.58,
        minNameScore: 0.46,
        filterIds: sketchFilterIds,
        aliasIndex,
        relationMode,
      })
    }
    else if (effectiveSketch) {
      results = findRelatedIconsDetailed(effectiveSketch, frontierId, {
        limit: fetchLimit,
        minNameScore: 0.46,
        filterIds: sketchFilterIds,
        aliasIndex,
        relationMode: 'semantic',
      })
    }
    else {
      results = matchRelatedByNameDetailed(namePool, frontierId, {
        limit: fetchLimit,
        minNameScore: 0.46,
        aliasIndex,
      })
    }

    if (results.length < branchCap && categories && iconToCats) {
      const exclude = new Set<string>([
        frontierId,
        ...results.map(r => r.id),
      ])
      const siblings = getCategorySiblings(
        frontierId,
        categories,
        iconToCats,
        filterIds,
        exclude,
        branchCap - results.length,
      )
      results = [
        ...results,
        ...siblings,
      ]
    }

    const newForParent: RelatedIconDetail[] = []
    for (const neighbor of results) {
      if (neighbor.id === frontierId)
        continue
      const existing = nodeMap.get(neighbor.id)
      if (existing) {
        const key = edgeKey(frontierId, existing.id)
        const pLinks = crossLinkCount.get(frontierId) ?? 0
        const tLinks = crossLinkCount.get(existing.id) ?? 0
        if (
          !seenEdges.has(key)
          && existing.depth >= 1
          && neighbor.score >= 0.62
          && pLinks < 2
          && tLinks < 2
        ) {
          seenEdges.add(key)
          crossLinkCount.set(frontierId, pLinks + 1)
          crossLinkCount.set(existing.id, tLinks + 1)
          addedEdges.push({
            id: `${frontierId}->${existing.id}`,
            source: frontierId,
            target: existing.id,
            depth: Math.max(parent.depth, existing.depth),
            score: neighbor.score,
            semanticScore: neighbor.semanticScore,
            visualScore: neighbor.visualScore,
            kind: neighbor.kind,
            isCrossLink: true,
          })
        }
        continue
      }

      if (newForParent.length >= branchCap || totalCount + newForParent.length >= maxTotalNodes)
        continue
      newForParent.push(neighbor)
    }

    if (!newForParent.length)
      continue

    const parentDist = Math.hypot(parent.worldX, parent.worldY)
    const outAngle = parentDist > 1
      ? Math.atan2(parent.worldY, parent.worldX)
      : parent.angle
    const count = newForParent.length
    const fanSpread = Math.min(1.15, (count - 1) * 0.34)

    for (let i = 0; i < count; i++) {
      const neighbor = newForParent[i]
      const offset = count === 1
        ? 0
        : -fanSpread * 0.5 + (i / (count - 1)) * fanSpread
      const angle = outAngle + offset
      const step = 128 + (1 - Math.min(1, neighbor.score)) * 20
      const child: IconGraphNode = {
        id: neighbor.id,
        depth: parent.depth + 1,
        parentId: parent.id,
        score: neighbor.score,
        semanticScore: neighbor.semanticScore,
        visualScore: neighbor.visualScore,
        kind: neighbor.kind,
        isSearchHint: false,
        worldX: parent.worldX + Math.cos(angle) * step,
        worldY: parent.worldY + Math.sin(angle) * step,
        angle,
      }
      nodeMap.set(child.id, child)
      addedNodes.push(child)
      totalCount++

      const key = edgeKey(parent.id, child.id)
      seenEdges.add(key)
      addedEdges.push({
        id: `${parent.id}->${child.id}`,
        source: parent.id,
        target: child.id,
        depth: child.depth,
        score: neighbor.score,
        semanticScore: neighbor.semanticScore,
        visualScore: neighbor.visualScore,
        kind: neighbor.kind,
        isCrossLink: false,
      })
    }
  }

  if (!addedNodes.length && !addedEdges.length)
    return null

  // Local collision relaxation ONLY on newly added nodes so existing nodes stay completely still
  if (addedNodes.length > 0) {
    const allNodes = [
      ...graph.nodes,
      ...addedNodes,
    ]
    const fx = new Float64Array(addedNodes.length)
    const fy = new Float64Array(addedNodes.length)

    for (let iter = 0; iter < 24; iter++) {
      fx.fill(0)
      fy.fill(0)
      const damping = 0.30 * (1 - iter / 30)

      for (let i = 0; i < addedNodes.length; i++) {
        const a = addedNodes[i]
        const parent = a.parentId
          ? nodeMap.get(a.parentId)
          : undefined

        // Repel from all existing + newly added nodes
        for (let j = 0; j < allNodes.length; j++) {
          const b = allNodes[j]
          if (b === a)
            continue
          let dx = a.worldX - b.worldX
          let dy = a.worldY - b.worldY
          let dist = Math.hypot(dx, dy)
          if (dist < 0.01) {
            dx = Math.cos(i + j) * 0.5
            dy = Math.sin(i + j) * 0.5
            dist = 0.5
          }
          const minDist = 74
          if (dist < minDist) {
            const push = ((minDist - dist) / dist) * 0.85
            fx[i] += dx * push
            fy[i] += dy * push
          }
        }

        // Spring back to parent + gentle outward radial bias
        if (parent) {
          const pdx = a.worldX - parent.worldX
          const pdy = a.worldY - parent.worldY
          const pdist = Math.hypot(pdx, pdy) || 1
          const spring = ((130 - pdist) / pdist) * 0.14
          fx[i] += pdx * spring
          fy[i] += pdy * spring

          const parentR = Math.hypot(parent.worldX, parent.worldY)
          const nodeR = Math.hypot(a.worldX, a.worldY) || 1
          const minOutR = parentR + 92
          if (nodeR < minOutR) {
            const outPush = (minOutR - nodeR) * 0.22
            fx[i] += (a.worldX / nodeR) * outPush
            fy[i] += (a.worldY / nodeR) * outPush
          }
        }
      }

      for (let i = 0; i < addedNodes.length; i++) {
        const n = addedNodes[i]
        n.worldX += fx[i] * damping
        n.worldY += fy[i] * damping
        n.angle = Math.atan2(n.worldY, n.worldX)
      }
    }
  }

  const nextNodes = [
    ...graph.nodes,
    ...addedNodes,
  ]
  const nextEdges = [
    ...graph.edges,
    ...addedEdges,
  ]

  let worldRadius = graph.worldRadius
  let maxDepth = graph.maxDepth
  for (const node of addedNodes) {
    const r = Math.hypot(node.worldX, node.worldY)
    if (r + 80 > worldRadius)
      worldRadius = r + 80
    if (node.depth > maxDepth)
      maxDepth = node.depth
  }

  return {
    graph: {
      rootId: graph.rootId,
      nodes: nextNodes,
      edges: nextEdges,
      maxDepth,
      worldRadius,
    },
    addedNodes,
    addedEdges,
  }
}

/**
 * Compute deterministic radial-sector + force-relaxed world coordinates for graph nodes.
 */
export function layoutIconGraph(
  nodes: IconGraphNode[],
  edges: IconGraphEdge[],
  _maxDepth: number,
): void {
  if (!nodes.length)
    return

  const byId = new Map<string, IconGraphNode>()
  const childrenMap = new Map<string, IconGraphNode[]>()
  for (const node of nodes) {
    byId.set(node.id, node)
    if (node.parentId) {
      let list = childrenMap.get(node.parentId)
      if (!list) {
        list = []
        childrenMap.set(node.parentId, list)
      }
      list.push(node)
    }
  }

  const root = nodes[0]
  root.worldX = 0
  root.worldY = 0
  root.angle = 0

  // Compute subtree weights so larger branches get proportionally wider angular sectors
  const subtreeWeight = new Map<string, number>()
  function computeWeight(id: string): number {
    const kids = childrenMap.get(id)
    if (!kids?.length) {
      subtreeWeight.set(id, 1)
      return 1
    }
    let sum = 0.35
    for (const k of kids)
      sum += computeWeight(k.id)
    subtreeWeight.set(id, sum)
    return sum
  }
  computeWeight(root.id)

  // Order level-1 children nicely by relation kind so semantic and visual branches group cleanly
  const kindOrder: Record<string, number> = {
    both: 0,
    semantic: 1,
    visual: 2,
    root: 0,
  }
  const l1 = childrenMap.get(root.id) ?? []
  l1.sort((a, b) => (kindOrder[a.kind] ?? 1) - (kindOrder[b.kind] ?? 1) || b.score - a.score)

  function placeSubtree(parent: IconGraphNode, startAngle: number, endAngle: number): void {
    const kids = childrenMap.get(parent.id)
    if (!kids?.length)
      return

    let totalWeight = 0
    for (const k of kids)
      totalWeight += subtreeWeight.get(k.id) ?? 1

    const span = endAngle - startAngle
    let cursor = startAngle

    for (const child of kids) {
      const w = subtreeWeight.get(child.id) ?? 1
      const share = (w / totalWeight) * span
      const mid = cursor + share / 2
      const baseRadius = RING_RADII[child.depth] ?? (142 * child.depth)
      // Slight organic radius modulation by relation strength (stronger = closer)
      const strengthPull = (1 - Math.min(1, child.score)) * 18
      const radius = baseRadius + strengthPull
      child.angle = mid
      child.worldX = Math.cos(mid) * radius
      child.worldY = Math.sin(mid) * radius

      // Give descendants a slightly padded wedge inside their parent's sector
      const childSpan = Math.min(share * 1.12, Math.PI * 0.72)
      placeSubtree(child, mid - childSpan / 2, mid + childSpan / 2)
      cursor += share
    }
  }

  // Start slightly rotated (-PI/2 - offset) so the top and sides feel visually balanced
  placeSubtree(root, -Math.PI * 0.62, Math.PI * 1.38)

  // Deterministic force relaxation to prevent overlaps and keep clean spacing
  const iterations = 36
  const fx = new Float64Array(nodes.length)
  const fy = new Float64Array(nodes.length)
  const indexById = new Map<string, number>()
  for (let i = 0; i < nodes.length; i++)
    indexById.set(nodes[i].id, i)

  for (let iter = 0; iter < iterations; iter++) {
    fx.fill(0)
    fy.fill(0)
    const damping = 0.28 * (1 - iter / (iterations * 1.3))

    // Pairwise repulsion
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i]
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j]
        let dx = b.worldX - a.worldX
        let dy = b.worldY - a.worldY
        let dist = Math.hypot(dx, dy)
        if (dist < 0.01) {
          dx = Math.cos(i + j) * 0.5
          dy = Math.sin(i + j) * 0.5
          dist = 0.5
        }
        const minDist = a.depth === 0 || b.depth === 0
          ? 112
          : (a.depth === 1 && b.depth === 1)
              ? 88
              : 74
        if (dist < minDist) {
          const push = ((minDist - dist) / dist) * 0.82
          const px = dx * push
          const py = dy * push
          fx[i] -= px
          fy[i] -= py
          fx[j] += px
          fy[j] += py
        }
      }
    }

    // Spring attraction along edges
    for (const edge of edges) {
      const si = indexById.get(edge.source)
      const ti = indexById.get(edge.target)
      if (si === undefined || ti === undefined)
        continue
      const a = nodes[si]
      const b = nodes[ti]
      const dx = b.worldX - a.worldX
      const dy = b.worldY - a.worldY
      const dist = Math.hypot(dx, dy) || 1
      const targetLen = edge.isCrossLink
        ? 124
        : 134
      const k = edge.isCrossLink
        ? 0.04
        : 0.075
      const force = ((dist - targetLen) / dist) * k
      fx[si] += dx * force
      fy[si] += dy * force
      fx[ti] -= dx * force
      fy[ti] -= dy * force
    }

    // Soft radial ring anchor to preserve concentric relation levels
    for (let i = 1; i < nodes.length; i++) {
      const n = nodes[i]
      const r = Math.hypot(n.worldX, n.worldY) || 1
      const targetR = RING_RADII[n.depth] ?? (142 * n.depth)
      const radialPull = (targetR - r) * 0.12
      fx[i] += (n.worldX / r) * radialPull
      fy[i] += (n.worldY / r) * radialPull

      n.worldX += fx[i] * damping
      n.worldY += fy[i] * damping
      n.angle = Math.atan2(n.worldY, n.worldX)
    }

    // Keep root pinned at exact origin
    root.worldX = 0
    root.worldY = 0
  }

  // Final hard overlap-separation pass so world-space neighbors keep clean minimal clearance
  for (let pass = 0; pass < 6; pass++) {
    let anyMoved = false
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i]
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j]
        let dx = b.worldX - a.worldX
        let dy = b.worldY - a.worldY
        let dist = Math.hypot(dx, dy)
        const minDist = a.depth === 0 || b.depth === 0
          ? 106
          : 72
        if (dist >= minDist)
          continue
        anyMoved = true
        if (dist < 0.01) {
          dx = Math.cos(i + j)
          dy = Math.sin(i + j)
          dist = 1
        }
        const overlap = (minDist - dist) + 0.5
        const ux = dx / dist
        const uy = dy / dist
        if (a.depth === 0) {
          b.worldX += ux * overlap
          b.worldY += uy * overlap
        }
        else if (b.depth === 0) {
          a.worldX -= ux * overlap
          a.worldY -= uy * overlap
        }
        else {
          a.worldX -= ux * overlap * 0.5
          a.worldY -= uy * overlap * 0.5
          b.worldX += ux * overlap * 0.5
          b.worldY += uy * overlap * 0.5
        }
      }
    }
    if (!anyMoved)
      break
  }
  for (let i = 1; i < nodes.length; i++)
    nodes[i].angle = Math.atan2(nodes[i].worldY, nodes[i].worldX)
}

/**
 * Project a world-space point into viewport screen coordinates using a gentle polar
 * fisheye lens spanning the full canvas.
 */
export function projectFisheye(
  worldX: number,
  worldY: number,
  camera: GraphCamera,
  viewport: GraphViewport,
  distortion: number,
): ProjectedPoint {
  const cx = viewport.width * 0.5
  const cy = viewport.height * 0.5
  const dx = (worldX - camera.x) * camera.zoom
  const dy = (worldY - camera.y) * camera.zoom

  const d = Math.max(0, distortion)
  const rx = Math.max(220, viewport.width * 0.56)
  const ry = Math.max(180, viewport.height * 0.56)

  if (d <= 0.01) {
    const x = cx + dx
    const y = cy + dy
    const margin = 96
    const visible = x > -margin && x < viewport.width + margin && y > -margin && y < viewport.height + margin
    return {
      x,
      y,
      scale: Math.max(0.45, Math.min(1.6, camera.zoom)),
      tiltX: 0,
      tiltY: 0,
      radialDist: Math.hypot(dx / rx, dy / ry),
      opacity: 1,
      visible,
    }
  }

  // Span the full canvas width and height with a gentle fisheye dome
  const domainX = rx * 1.08
  const domainY = ry * 1.08
  const nx = dx / domainX
  const ny = dy / domainY
  const u = Math.hypot(nx, ny)

  if (u < 1e-6) {
    return {
      x: cx,
      y: cy,
      scale: Math.min(1.45, (1 + d * 0.10) * camera.zoom ** 0.42),
      tiltX: 0,
      tiltY: 0,
      radialDist: 0,
      opacity: 1,
      visible: true,
    }
  }

  // Sarkar-Brown polar mapping calibrated for full-canvas spread and mild lens curvature
  const mappedU = ((d + 1) * u) / (d * u + 1)
  const ux = nx / u
  const uy = ny / u

  const x = cx + ux * mappedU * rx
  const y = cy + uy * mappedU * ry

  // Gentle scale tapering from center toward outer canvas edges
  const centerBoost = 1 + d * 0.10
  const lensCompression = (1 / (d * u * 0.62 + 1)) ** 0.62
  const scale = Math.max(0.42, Math.min(1.45, centerBoost * lensCompression * camera.zoom ** 0.42))

  // Subtle spherical tilt near the periphery while keeping central icons flat and crisp
  const tiltStart = Math.max(0, u - 0.24)
  const tiltMag = Math.min(18, tiltStart * d * 8.5)
  const tiltY = -ux * tiltMag
  const tiltX = uy * tiltMag

  // Smooth fade-out past the outer lens rim
  const opacity = u <= 1.55
    ? 1
    : Math.max(0, 1 - (u - 1.55) / 0.9)

  const margin = 72
  const visible = opacity > 0.03
    && x > -margin
    && x < viewport.width + margin
    && y > -margin
    && y < viewport.height + margin

  return {
    x,
    y,
    scale,
    tiltX,
    tiltY,
    radialDist: mappedU,
    opacity,
    visible,
  }
}

/**
 * Compute a smooth `[0, 1]` edge fade multiplier relative to the rectangular canvas bounds
 * so nodes and links dissolve softly near all four viewport borders.
 */
export function computeViewportEdgeFade(
  screenX: number,
  screenY: number,
  viewport: GraphViewport,
  topInset = 0,
  fadeMargin = 84,
): number {
  const leftDist = screenX
  const rightDist = viewport.width - screenX
  const topDist = screenY - topInset * 0.72
  const bottomDist = viewport.height - screenY
  const minDist = Math.min(leftDist, rightDist, topDist, bottomDist)
  if (minDist <= 0)
    return 0
  if (minDist >= fadeMargin)
    return 1
  const t = minDist / fadeMargin
  // Smoothstep for soft perceptual falloff
  return t * t * (3 - 2 * t)
}

/**
 * Resolve remaining screen-space bounding-box overlaps after fisheye projection so
 * icons (including wide non-1:1 aspect-ratio icons) keep a clean minimum visual gap.
 */
export function resolveScreenOverlaps(
  boxes: ScreenNodeBox[],
  minGap = 10,
  iterations = 4,
): void {
  const len = boxes.length
  if (len < 2)
    return

  for (let iter = 0; iter < iterations; iter++) {
    let anyMoved = false
    for (let i = 0; i < len; i++) {
      const a = boxes[i]
      for (let j = i + 1; j < len; j++) {
        const b = boxes[j]
        const dx = b.x - a.x
        const dy = b.y - a.y
        const reqX = a.halfW + b.halfW + minGap
        const reqY = a.halfH + b.halfH + minGap
        const overlapX = reqX - Math.abs(dx)
        const overlapY = reqY - Math.abs(dy)
        if (overlapX <= 0 || overlapY <= 0)
          continue

        anyMoved = true
        // Separate smoothly along the minimum-penetration vector
        let pushX = 0
        let pushY = 0
        if (overlapX < overlapY) {
          const sign = dx === 0
            ? (i % 2 === 0
                ? 1
                : -1)
            : (dx > 0
                ? 1
                : -1)
          pushX = sign * (overlapX + 0.4)
        }
        else {
          const sign = dy === 0
            ? (j % 2 === 0
                ? 1
                : -1)
            : (dy > 0
                ? 1
                : -1)
          pushY = sign * (overlapY + 0.4)
        }

        if (a.pinned && !b.pinned) {
          b.x += pushX
          b.y += pushY
        }
        else if (b.pinned && !a.pinned) {
          a.x -= pushX
          a.y -= pushY
        }
        else if (!a.pinned && !b.pinned) {
          a.x -= pushX * 0.5
          a.y -= pushY * 0.5
          b.x += pushX * 0.5
          b.y += pushY * 0.5
        }
      }
    }
    if (!anyMoved)
      break
  }
}

/**
 * Sample an edge in world space and project each sample through the fisheye lens,
 * returning a smooth geodesic SVG path and arrowhead tip geometry.
 */
export function sampleFisheyeEdgePath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  camera: GraphCamera,
  viewport: GraphViewport,
  distortion: number,
  samples = 7,
  targetRadiusPx = 28,
  offset?: EdgeEndpointOffset,
): ProjectedEdgeGeometry {
  const pts: ProjectedPoint[] = []
  let anyVisible = false
  let minOpacity = 1

  for (let i = 0; i <= samples; i++) {
    const t = i / samples
    const wx = x1 + (x2 - x1) * t
    const wy = y1 + (y2 - y1) * t
    const p = projectFisheye(wx, wy, camera, viewport, distortion)
    if (offset) {
      p.x += offset.startDx * (1 - t) + offset.endDx * t
      p.y += offset.startDy * (1 - t) + offset.endDy * t
    }
    pts.push(p)
    if (p.visible)
      anyVisible = true
    if (p.opacity < minOpacity)
      minOpacity = p.opacity
  }

  if (!anyVisible || pts.length < 2) {
    return {
      path: '',
      tipX: 0,
      tipY: 0,
      tipAngle: 0,
      opacity: 0,
      visible: false,
    }
  }

  // Smooth midpoint quadratic spline through the projected geodesic points
  let path = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`
  for (let i = 1; i < pts.length - 1; i++) {
    const midX = (pts[i].x + pts[i + 1].x) * 0.5
    const midY = (pts[i].y + pts[i + 1].y) * 0.5
    path += ` Q ${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`
  }
  const last = pts[pts.length - 1]
  const prev = pts[pts.length - 2]
  path += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`

  // Position directional arrowhead just outside the target node's scaled rim
  const segDx = last.x - prev.x
  const segDy = last.y - prev.y
  const segLen = Math.hypot(segDx, segDy) || 1
  const pullBack = Math.min(segLen * 0.7, targetRadiusPx * last.scale)
  const tipX = last.x - (segDx / segLen) * pullBack
  const tipY = last.y - (segDy / segLen) * pullBack
  const tipAngle = (Math.atan2(segDy, segDx) * 180) / Math.PI

  return {
    path,
    tipX,
    tipY,
    tipAngle,
    opacity: minOpacity,
    visible: true,
  }
}

export interface FisheyeDomeGrid {
  rings: string[]
  meridians: string[]
}

/**
 * Generate subtle concentric latitude rings and meridian arcs in screen space
 * that bend with the active fisheye lens and shift smoothly as the camera pans.
 */
export function buildFisheyeDomeGrid(
  camera: GraphCamera,
  viewport: GraphViewport,
  distortion: number,
): FisheyeDomeGrid {
  const rings: string[] = []
  const meridians: string[] = []

  const ringRadii = [142, 278, 414, 550, 686]
  const segments = 48

  for (const r of ringRadii) {
    let d = ''
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2
      const p = projectFisheye(Math.cos(a) * r, Math.sin(a) * r, camera, viewport, distortion)
      d += i === 0
        ? `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}`
        : ` L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`
    }
    rings.push(`${d} Z`)
  }

  const meridianCount = 8
  const maxR = 720
  const radialSteps = 12
  for (let m = 0; m < meridianCount; m++) {
    const a = (m / meridianCount) * Math.PI
    let d = ''
    for (let s = -radialSteps; s <= radialSteps; s++) {
      const r = (s / radialSteps) * maxR
      const p = projectFisheye(Math.cos(a) * r, Math.sin(a) * r, camera, viewport, distortion)
      d += s === -radialSteps
        ? `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}`
        : ` L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`
    }
    meridians.push(d)
  }

  return { rings, meridians }
}
