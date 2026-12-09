import type { IconifyJSONLike, SketchAlgorithm } from '../sketch-match'
import { buildIndexFromIconifyJSON, serializeIndex } from '../sketch-match'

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

globalThis.addEventListener('message', (event: MessageEvent<SketchWorkerRequest>) => {
  const { requestId, iconifyJson, algorithm, includePrefix } = event.data
  try {
    const index = buildIndexFromIconifyJSON(iconifyJson, {
      algorithm,
      includePrefix,
    })
    const buffer = serializeIndex(index)
    const response: SketchWorkerResponse = { requestId, buffer }
    ;(globalThis as unknown as Worker).postMessage(response, [buffer])
  }
  catch (error) {
    const response: SketchWorkerResponse = {
      requestId,
      error: error instanceof Error
        ? error.message
        : String(error),
    }
    ;(globalThis as unknown as Worker).postMessage(response)
  }
})
