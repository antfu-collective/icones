import type { SketchIndex, SketchMatch, Stroke } from 'sketch-svg-match'
import type { SearchGroupId } from './search-groups'
import type { SketchSearchResult } from './sketch-groups'
import type { SketchIndexSource } from './sketch-search'
import { match } from 'sketch-svg-match'
import { matchSketchByGroups } from './sketch-groups'

export interface SketchMatchResult {
  ids: string[]
  elapsedMs: number
}

export interface SketchGroupedMatchOptions {
  filterIds?: ReadonlySet<string>
  includeBelowMinScore?: boolean
}

export interface SketchGroupedMatchResult extends SketchSearchResult {
  elapsedMs: number
}

export interface SyncIndexesMessage {
  type: 'sync'
  keepIds: number[]
  added: { id: number, index: SketchIndex }[]
}

export interface ClearIndexesMessage {
  type: 'clear'
}

export interface MatchRequestMessage {
  type: 'match'
  requestId: number
  indexIds: number[]
  strokes: Stroke[]
  limit: number
}

export interface MatchGroupedRequestMessage {
  type: 'match-grouped'
  requestId: number
  indexIds: number[]
  strokes: Stroke[]
  filterIds?: string[]
  includeBelowMinScore?: boolean
}

export type SketchMatchWorkerRequest
  = | SyncIndexesMessage
    | ClearIndexesMessage
    | MatchRequestMessage
    | MatchGroupedRequestMessage

export interface SketchMatchWorkerResponse {
  type: 'match-result' | 'match-grouped-result'
  requestId: number
  ids?: string[]
  matches?: SketchMatch[]
  groupTotals?: Partial<Record<SearchGroupId, number>>
  elapsedMs?: number
  error?: string
}

export interface SketchMatchWorkerScopeLike {
  addEventListener: (type: 'message', listener: (event: { data: SketchMatchWorkerRequest }) => void) => void
  postMessage: (message: SketchMatchWorkerResponse) => void
}

export interface SketchMatchWorkerLike {
  addEventListener: ((type: 'message', listener: (event: { data: SketchMatchWorkerResponse }) => void) => void)
    & ((type: 'error', listener: (event: { message?: string }) => void) => void)
  postMessage: (message: SketchMatchWorkerRequest) => void
  terminate: () => void
}

export interface WorkerSketchMatcher {
  match: (source: SketchIndexSource, strokes: Stroke[], limit: number) => Promise<SketchMatchResult>
  matchGrouped: (source: SketchIndexSource, strokes: Stroke[], options?: SketchGroupedMatchOptions) => Promise<SketchGroupedMatchResult>
  clear: () => void
  dispose: () => void
}

function isWorkerScope(value: unknown): value is SketchMatchWorkerScopeLike {
  return typeof value === 'object'
    && value !== null
    && 'addEventListener' in value
    && typeof value.addEventListener === 'function'
    && 'postMessage' in value
    && typeof value.postMessage === 'function'
}

function getDefaultWorkerScope(): SketchMatchWorkerScopeLike | null {
  const candidate: unknown = globalThis
  return isWorkerScope(candidate)
    ? candidate
    : null
}

/**
 * Attach the sketch matching handler to a Web Worker global scope.
 * Caches active-scope `SketchIndex` chunks by numeric ID so each match request
 * only transfers lightweight stroke coordinates.
 */
export function registerSketchMatchWorker(scope?: SketchMatchWorkerScopeLike): void {
  const target = scope ?? getDefaultWorkerScope()
  if (!target)
    throw new Error('Sketch match worker global scope is unavailable')

  const indexStore = new Map<number, SketchIndex>()

  target.addEventListener('message', (event) => {
    const data = event.data
    if (!data)
      return

    if (data.type === 'clear') {
      indexStore.clear()
      return
    }

    if (data.type === 'sync') {
      for (const entry of data.added)
        indexStore.set(entry.id, entry.index)
      const keep = new Set(data.keepIds)
      for (const id of indexStore.keys()) {
        if (!keep.has(id))
          indexStore.delete(id)
      }
      return
    }

    if (data.type === 'match') {
      const { requestId, indexIds, strokes, limit } = data
      try {
        const indexes: SketchIndex[] = []
        for (const id of indexIds) {
          const idx = indexStore.get(id)
          if (idx)
            indexes.push(idx)
        }
        const t0 = performance.now()
        const results = indexes.length
          ? match(indexes, strokes, { limit })
          : []
        const elapsedMs = performance.now() - t0
        target.postMessage({
          type: 'match-result',
          requestId,
          ids: results.map(r => r.id),
          elapsedMs,
        })
      }
      catch (error) {
        target.postMessage({
          type: 'match-result',
          requestId,
          error: error instanceof Error
            ? error.message
            : String(error),
        })
      }
    }
    if (data.type === 'match-grouped') {
      const { requestId, indexIds, strokes, filterIds, includeBelowMinScore } = data
      try {
        const indexes: SketchIndex[] = []
        for (const id of indexIds) {
          const idx = indexStore.get(id)
          if (idx)
            indexes.push(idx)
        }
        const t0 = performance.now()
        const result = indexes.length
          ? matchSketchByGroups(indexes, strokes, {
              filterIds: filterIds
                ? new Set(filterIds)
                : undefined,
              includeBelowMinScore,
            })
          : { matches: [] }
        const elapsedMs = performance.now() - t0
        target.postMessage({
          type: 'match-grouped-result',
          requestId,
          matches: result.matches,
          groupTotals: result.groupTotals,
          elapsedMs,
        })
      }
      catch (error) {
        target.postMessage({
          type: 'match-grouped-result',
          requestId,
          error: error instanceof Error
            ? error.message
            : String(error),
        })
      }
    }
  })
}

function normalizeIndexes(source: SketchIndexSource): readonly SketchIndex[] {
  return Array.isArray(source)
    ? source
    : [source as SketchIndex]
}

function matchSynchronously(source: SketchIndexSource, strokes: Stroke[], limit: number): SketchMatchResult {
  const t0 = performance.now()
  const results = match(source, strokes, { limit })
  return {
    ids: results.map(r => r.id),
    elapsedMs: performance.now() - t0,
  }
}

function matchGroupedSynchronously(
  source: SketchIndexSource,
  strokes: Stroke[],
  options?: SketchGroupedMatchOptions,
): SketchGroupedMatchResult {
  const t0 = performance.now()
  const result = matchSketchByGroups(source, strokes, options)
  return {
    ...result,
    elapsedMs: performance.now() - t0,
  }
}

/**
 * Create a lazy Web Worker RPC client for running `sketch-svg-match` queries off the main thread.
 * Syncs `SketchIndex` chunks incrementally and falls back to synchronous matching when Web Workers are unavailable.
 */
export function createWorkerSketchMatcher(createWorker: () => SketchMatchWorkerLike): WorkerSketchMatcher {
  let workerInstance: SketchMatchWorkerLike | null = null
  let nextRequestId = 1
  let nextIndexId = 1
  const indexIds = new WeakMap<SketchIndex, number>()
  const syncedIds = new Set<number>()
  const pendingRequests = new Map<number, {
    resolve: (result: any) => void
    reject: (error: Error) => void
  }>()

  function getIndexId(index: SketchIndex): number {
    let id = indexIds.get(index)
    if (id === undefined) {
      id = nextIndexId++
      indexIds.set(index, id)
    }
    return id
  }

  function getWorker(): SketchMatchWorkerLike | null {
    if (!('Worker' in globalThis) || typeof globalThis.Worker === 'undefined')
      return null
    if (!workerInstance) {
      try {
        workerInstance = createWorker()
        workerInstance.addEventListener('message', (event) => {
          const { type, requestId, ids, matches, groupTotals, elapsedMs, error } = event.data
          const pending = pendingRequests.get(requestId)
          if (!pending)
            return
          pendingRequests.delete(requestId)
          if (error) {
            pending.reject(new Error(error))
            return
          }
          if (type === 'match-grouped-result') {
            if (!matches)
              pending.reject(new Error('Empty sketch match worker response'))
            else
              pending.resolve({ matches, groupTotals, elapsedMs: elapsedMs ?? 0 } satisfies SketchGroupedMatchResult)
            return
          }
          if (!ids)
            pending.reject(new Error('Empty sketch match worker response'))
          else
            pending.resolve({ ids, elapsedMs: elapsedMs ?? 0 } satisfies SketchMatchResult)
        })
        workerInstance.addEventListener('error', (err) => {
          const message = err.message || 'Sketch match worker crashed'
          for (const pending of pendingRequests.values())
            pending.reject(new Error(message))
          pendingRequests.clear()
          syncedIds.clear()
          workerInstance = null
        })
      }
      catch {
        return null
      }
    }
    return workerInstance
  }

  function syncIndexes(worker: SketchMatchWorkerLike, indexes: readonly SketchIndex[]): number[] {
    const keepIds: number[] = []
    const added: { id: number, index: SketchIndex }[] = []

    for (const idx of indexes) {
      const id = getIndexId(idx)
      keepIds.push(id)
      if (!syncedIds.has(id))
        added.push({ id, index: idx })
    }

    const keepSet = new Set(keepIds)
    let hasRemoved = false
    for (const id of syncedIds) {
      if (!keepSet.has(id)) {
        hasRemoved = true
        break
      }
    }

    if (added.length > 0 || hasRemoved) {
      worker.postMessage({
        type: 'sync',
        keepIds,
        added,
      })
      syncedIds.clear()
      for (const id of keepIds)
        syncedIds.add(id)
    }

    return keepIds
  }

  return {
    async match(source, strokes, limit) {
      const worker = getWorker()
      if (!worker)
        return matchSynchronously(source, strokes, limit)

      const indexes = normalizeIndexes(source)
      if (!indexes.length)
        return { ids: [], elapsedMs: 0 }

      const keepIds = syncIndexes(worker, indexes)
      const requestId = nextRequestId++

      return await new Promise<SketchMatchResult>((resolve, reject) => {
        pendingRequests.set(requestId, { resolve, reject })
        worker.postMessage({
          type: 'match',
          requestId,
          indexIds: keepIds,
          strokes,
          limit,
        })
      })
    },
    async matchGrouped(source, strokes, options) {
      const worker = getWorker()
      if (!worker)
        return matchGroupedSynchronously(source, strokes, options)

      const indexes = normalizeIndexes(source)
      if (!indexes.length)
        return { matches: [], elapsedMs: 0 }

      const keepIds = syncIndexes(worker, indexes)
      const requestId = nextRequestId++

      return await new Promise<SketchGroupedMatchResult>((resolve, reject) => {
        pendingRequests.set(requestId, { resolve, reject })
        worker.postMessage({
          type: 'match-grouped',
          requestId,
          indexIds: keepIds,
          strokes,
          filterIds: options?.filterIds
            ? Array.from(options.filterIds)
            : undefined,
          includeBelowMinScore: options?.includeBelowMinScore,
        })
      })
    },
    clear() {
      if (workerInstance && syncedIds.size > 0)
        workerInstance.postMessage({ type: 'clear' })
      syncedIds.clear()
    },
    dispose() {
      if (workerInstance) {
        workerInstance.terminate()
        workerInstance = null
      }
      syncedIds.clear()
      for (const pending of pendingRequests.values())
        pending.reject(new Error('Sketch match worker disposed'))
      pendingRequests.clear()
    },
  }
}

export interface LiveRefreshPolicy {
  mode: 'throttle' | 'debounce'
  delayMs: number
  /**
   * When true, defer committing DOM updates while the user is actively moving the pointer
   * so low-end devices keep continuous strokes smooth instead of freezing mid-stroke.
   */
  deferMidStrokeCommit: boolean
}

export interface AdaptiveSketchScheduler {
  recordMetrics: (sample: { matchMs?: number, commitMs?: number }) => void
  getPolicy: () => LiveRefreshPolicy
  reset: () => void
}

const BASE_LIVE_INTERVAL = 60
const MODERATE_MIN_INTERVAL = 140
const MAX_THROTTLE_INTERVAL = 240
const PAUSE_DEBOUNCE_MS = 180

const MODERATE_COMMIT_MS = 18
const SLOW_COMMIT_MS = 28
const MODERATE_MATCH_MS = 20
const SLOW_MATCH_MS = 30

/**
 * Computes live sketch-refresh cadence from observed main-thread DOM/paint commit cost
 * and off-thread match duration.
 *
 * - Fast devices stay in low-latency throttled mode (~60-90 ms).
 * - Moderate devices widen the throttle interval so frames have breathing room.
 * - Low-end devices switch to pause-debounced updates during active strokes and defer
 *   mid-stroke DOM commits, preventing main-thread freezes while drawing continuously.
 */
export function computeLiveRefreshPolicy(avgCommitMs: number, avgMatchMs: number): LiveRefreshPolicy {
  if (avgCommitMs >= SLOW_COMMIT_MS || avgMatchMs >= SLOW_MATCH_MS) {
    return {
      mode: 'debounce',
      delayMs: PAUSE_DEBOUNCE_MS,
      deferMidStrokeCommit: true,
    }
  }

  if (avgCommitMs >= MODERATE_COMMIT_MS || avgMatchMs >= MODERATE_MATCH_MS) {
    const delayMs = Math.min(
      MAX_THROTTLE_INTERVAL,
      Math.round(Math.max(MODERATE_MIN_INTERVAL, avgCommitMs * 6, avgMatchMs * 4)),
    )
    return {
      mode: 'throttle',
      delayMs,
      deferMidStrokeCommit: false,
    }
  }

  const delayMs = Math.max(
    BASE_LIVE_INTERVAL,
    Math.round(avgCommitMs * 3 + avgMatchMs * 1.5),
  )
  return {
    mode: 'throttle',
    delayMs,
    deferMidStrokeCommit: false,
  }
}

export function createAdaptiveSketchScheduler(): AdaptiveSketchScheduler {
  let avgCommitMs = 0
  let avgMatchMs = 0
  let hasCommitSample = false
  let hasMatchSample = false

  return {
    recordMetrics({ matchMs, commitMs }) {
      if (matchMs !== undefined && Number.isFinite(matchMs) && matchMs >= 0) {
        avgMatchMs = hasMatchSample
          ? avgMatchMs * 0.6 + matchMs * 0.4
          : matchMs
        hasMatchSample = true
      }
      if (commitMs !== undefined && Number.isFinite(commitMs) && commitMs >= 0) {
        avgCommitMs = hasCommitSample
          ? avgCommitMs * 0.6 + commitMs * 0.4
          : commitMs
        hasCommitSample = true
      }
    },
    getPolicy() {
      return computeLiveRefreshPolicy(avgCommitMs, avgMatchMs)
    },
    reset() {
      avgCommitMs = 0
      avgMatchMs = 0
      hasCommitSample = false
      hasMatchSample = false
    },
  }
}

export function areStringArraysEqual(a: readonly string[] | null, b: readonly string[] | null): boolean {
  if (a === b)
    return true
  if (!a || !b || a.length !== b.length)
    return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i])
      return false
  }
  return true
}

export function areSketchSearchResultsEqual(
  a: SketchSearchResult | null,
  b: SketchSearchResult | null,
): boolean {
  if (a === b)
    return true
  if (!a || !b || a.matches.length !== b.matches.length)
    return false
  for (let i = 0; i < a.matches.length; i++) {
    if (a.matches[i].id !== b.matches[i].id || Math.abs(a.matches[i].score - b.matches[i].score) > 1e-6)
      return false
  }
  const ta = a.groupTotals
  const tb = b.groupTotals
  if (ta === tb)
    return true
  if (!ta || !tb)
    return false
  return ta['95'] === tb['95']
    && ta['90'] === tb['90']
    && ta['75'] === tb['75']
    && ta['50'] === tb['50']
    && ta['30'] === tb['30']
}
