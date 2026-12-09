export {
  deserializeIndex,
  isSketchIndexBuffer,
  serializeIndex,
  SKETCH_INDEX_MAGIC,
} from './binary'
export {
  ALGORITHM_DIMS,
  computeDescriptor,
  computeDHashDescriptor,
  computeDistanceGridDescriptor,
  computeHogDescriptor,
  computeHybridDescriptor,
  quantizeVector,
} from './descriptors'
export {
  applyBitmapTransforms,
  buildIndexFromIconifyJSON,
  buildIndexFromIcons,
  filterIndex,
  getIconIndex,
  matchBitmap,
  matchById,
  matchIcon,
  matchPrepared,
  matchStrokes,
  mergeIndexes,
  mergeMatches,
  prepareBitmapQuery,
  prepareIconQuery,
  prepareIdQuery,
  prepareStrokeQuery,
  resolveIconifyIcon,
} from './matcher'
export {
  extractContours,
  mirrorBitmapHorizontal,
  mirrorBitmapVertical,
  normalizeBitmap,
  rasterizeStrokes,
  rotateBitmap90CW,
} from './preprocess'
export {
  drawSegment,
  parseSvgString,
  rasterizeIconSvg,
  rasterizeSvgString,
} from './svg-rasterizer'
export type {
  BuildIndexOptions,
  IconifyAliasLike,
  IconifyJSONLike,
  IconSvgInput,
  MatchOptions,
  PreparedQuery,
  RasterBitmap,
  ResolvedIconifyIcon,
  SketchAlgorithm,
  SketchIndex,
  SketchMatch,
  Stroke,
  StrokePoint,
} from './types'
export {
  createWorkerIndexer,
  registerSketchWorker,
} from './worker'
export type {
  SketchWorkerRequest,
  SketchWorkerResponse,
  WorkerIndexer,
} from './worker'
