import type { IconifyJSONLike, SketchAlgorithm } from './types'
import { serializeIndex } from './binary'
import { buildIndexFromIconifyJSON } from './matcher'

export interface SketchWorkerRequest {
  requestId: number
  iconifyJson: IconifyJSONLike
  algorithm: SketchAlgorithm
  includePrefix: boolean
}

export interface SketchWorkerResponse {
  requestId: number
  buffer?: ArrayBuffer
  error?: string
}

/**
 * Attach the sketch-index build handler to a Web Worker global scope.
 * Transfers the resulting `SKM1` ArrayBuffer back zero-copy.
 */
export function registerSketchWorker(scope: typeof globalThis = globalThis): void {
  scope.addEventListener('message', (event: Event) => {
    const { requestId, iconifyJson, algorithm, includePrefix } = (event as MessageEvent<SketchWorkerRequest>).data
    try {
      const index = buildIndexFromIconifyJSON(iconifyJson, {
        algorithm,
        includePrefix,
      })
      const buffer = serializeIndex(index)
      const response: SketchWorkerResponse = { requestId, buffer }
      ;(scope as unknown as Worker).postMessage(response, [buffer])
    }
    catch (error) {
      const response: SketchWorkerResponse = {
        requestId,
        error: error instanceof Error
          ? error.message
          : String(error),
      }
      ;(scope as unknown as Worker).postMessage(response)
    }
  })
}

export interface WorkerIndexer {
  build: (iconifyJson: IconifyJSONLike, algorithm: SketchAlgorithm, includePrefix: boolean) => Promise<ArrayBuffer>
  dispose: () => void
}

/**
 * Create a lazy Web Worker RPC client for building serialized `SKM1` indexes off the main thread.
 * Gracefully falls back to synchronous main-thread building if Web Workers are unavailable.
 */
export function createWorkerIndexer(createWorker: () => Worker): WorkerIndexer {
  let workerInstance: Worker | null = null
  let nextRequestId = 1
  const pendingRequests = new Map<number, {
    resolve: (buffer: ArrayBuffer) => void
    reject: (err: Error) => void
  }>()

  function getWorker(): Worker | null {
    if (typeof Worker === 'undefined')
      return null
    if (!workerInstance) {
      try {
        workerInstance = createWorker()
        workerInstance.addEventListener('message', (event: MessageEvent<SketchWorkerResponse>) => {
          const { requestId, buffer, error } = event.data
          const pending = pendingRequests.get(requestId)
          if (!pending)
            return
          pendingRequests.delete(requestId)
          if (error || !buffer)
            pending.reject(new Error(error || 'Empty worker response'))
          else
            pending.resolve(buffer)
        })
        workerInstance.addEventListener('error', (err) => {
          for (const pending of pendingRequests.values())
            pending.reject(new Error(err.message || 'Sketch worker crashed'))
          pendingRequests.clear()
          workerInstance = null
        })
      }
      catch {
        return null
      }
    }
    return workerInstance
  }

  return {
    async build(iconifyJson, algorithm, includePrefix) {
      const worker = getWorker()
      if (!worker) {
        const index = buildIndexFromIconifyJSON(iconifyJson, { algorithm, includePrefix })
        return serializeIndex(index)
      }

      const requestId = nextRequestId++
      return await new Promise<ArrayBuffer>((resolve, reject) => {
        pendingRequests.set(requestId, { resolve, reject })
        const message: SketchWorkerRequest = {
          requestId,
          iconifyJson,
          algorithm,
          includePrefix,
        }
        worker.postMessage(message)
      })
    },
    dispose() {
      if (workerInstance) {
        workerInstance.terminate()
        workerInstance = null
      }
      for (const pending of pendingRequests.values())
        pending.reject(new Error('Sketch worker disposed'))
      pendingRequests.clear()
    },
  }
}
