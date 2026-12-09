export { deserializeIndex, serializeIndex } from './binary'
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
  buildIndexFromIconifyJSON,
  buildIndexFromIcons,
  matchBitmap,
  matchById,
  matchIcon,
  matchStrokes,
  mergeIndexes,
} from './matcher'
export {
  extractContours,
  mirrorBitmapHorizontal,
  normalizeBitmap,
  rasterizeStrokes,
  rotateBitmap90CW,
} from './preprocess'
export { drawSegment, rasterizeIconSvg } from './svg-rasterizer'
export type {
  BuildIndexOptions,
  IconifyJSONLike,
  IconSvgInput,
  MatchOptions,
  RasterBitmap,
  SketchAlgorithm,
  SketchIndex,
  SketchMatch,
  Stroke,
  StrokePoint,
} from './types'
