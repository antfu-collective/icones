import type { IconSvgInput, RasterBitmap } from './types'

type Matrix2D = [number, number, number, number, number, number]

interface DrawStyle {
  fill: string
  stroke: string
  strokeWidth: number
  fillRule: 'nonzero' | 'evenodd'
  opacity: number
  fillOpacity: number
  strokeOpacity: number
  maskId: string | null
  matrix: Matrix2D
}

interface Polyline {
  points: number[] // interleaved [x0, y0, x1, y1, ...]
  closed: boolean
}

const IDENTITY: Matrix2D = [1, 0, 0, 1, 0, 0]
const TRANSFORM_RE = /([a-z]+)\s*\(([^)]*)\)/gi
const ATTR_RE = /([a-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi
const TAG_RE = /<(\/?)([a-z0-9:-]+)(?:\s([^>]*))?(\/?)>/gi
const SVG_ROOT_RE = /<svg\b([^>]*)>([\s\S]*?)<\/svg>/i
const MASK_BLOCK_RE = /<mask\b([^>]*)>([\s\S]*?)<\/mask>/gi
const URL_REF_RE = /url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/i
const RGB_RE = /rgba?\(\s*([\d.]+%?)(?:\s|\s*,)\s*([\d.]+%?)(?:\s|\s*,)\s*([\d.]+%?)/i
const SUB_OFFSETS = [0.25, 0.75] as const
const EMPTY_STYLE: Record<string, string> = {}

function parseOpacity(val: string | undefined, fallback: number): number {
  if (val === undefined)
    return fallback
  const n = Number.parseFloat(val)
  if (!Number.isFinite(n))
    return fallback
  return n < 0
    ? 0
    : (n > 1
        ? 1
        : n)
}

function parseColorLuminance(color: string): number {
  const c = color.trim().toLowerCase()
  if (!c || c === 'none' || c === 'transparent')
    return -1
  if (c === 'currentcolor' || c === 'white' || c === '#fff' || c === '#ffffff')
    return 1
  if (c === 'black' || c === '#000' || c === '#000000')
    return 0
  if (c.startsWith('#')) {
    if (c.length === 4 || c.length === 5) {
      const r = Number.parseInt(c[1], 16) / 15
      const g = Number.parseInt(c[2], 16) / 15
      const b = Number.parseInt(c[3], 16) / 15
      if (!Number.isNaN(r + g + b))
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    else if (c.length === 7 || c.length === 9) {
      const r = Number.parseInt(c.slice(1, 3), 16) / 255
      const g = Number.parseInt(c.slice(3, 5), 16) / 255
      const b = Number.parseInt(c.slice(5, 7), 16) / 255
      if (!Number.isNaN(r + g + b))
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
  }
  const rgb = RGB_RE.exec(c)
  if (rgb) {
    const parseCh = (s: string) => s.endsWith('%')
      ? Number.parseFloat(s) / 100
      : Number.parseFloat(s) / 255
    const r = parseCh(rgb[1])
    const g = parseCh(rgb[2])
    const b = parseCh(rgb[3])
    if (Number.isFinite(r + g + b))
      return Math.max(0, Math.min(1, 0.2126 * r + 0.7152 * g + 0.0722 * b))
  }
  if (c === 'gray' || c === 'grey')
    return 0.5
  if (c === 'silver')
    return 0.75
  return 1
}

function extractMaskId(val: string | undefined): string | null {
  if (!val)
    return null
  const m = URL_REF_RE.exec(val)
  return m ? m[1] : null
}

function isIdentity(m: Matrix2D): boolean {
  return m === IDENTITY || (m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0)
}

function multiplyMatrix(a: Matrix2D, b: Matrix2D): Matrix2D {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ]
}

function parseTransform(attr: string | undefined): Matrix2D {
  if (!attr)
    return IDENTITY
  let m: Matrix2D = IDENTITY
  TRANSFORM_RE.lastIndex = 0
  let match: RegExpExecArray | null
  // eslint-disable-next-line no-cond-assign
  while ((match = TRANSFORM_RE.exec(attr)) !== null) {
    const fn = match[1].toLowerCase()
    const nums = match[2].trim().split(/[\s,]+/).filter(Boolean).map(Number)
    let next: Matrix2D = IDENTITY
    if (fn === 'translate' && nums.length >= 1) {
      next = [1, 0, 0, 1, nums[0] || 0, nums[1] || 0]
    }
    else if (fn === 'scale' && nums.length >= 1) {
      const sx = nums[0] ?? 1
      const sy = nums.length >= 2
        ? nums[1]
        : sx
      next = [sx, 0, 0, sy, 0, 0]
    }
    else if (fn === 'rotate' && nums.length >= 1) {
      const rad = (nums[0] * Math.PI) / 180
      const cos = Math.cos(rad)
      const sin = Math.sin(rad)
      if (nums.length >= 3) {
        const cx = nums[1]
        const cy = nums[2]
        next = multiplyMatrix(
          multiplyMatrix([1, 0, 0, 1, cx, cy], [cos, sin, -sin, cos, 0, 0]),
          [1, 0, 0, 1, -cx, -cy],
        )
      }
      else {
        next = [cos, sin, -sin, cos, 0, 0]
      }
    }
    else if (fn === 'matrix' && nums.length >= 6) {
      next = [
        nums[0],
        nums[1],
        nums[2],
        nums[3],
        nums[4],
        nums[5],
      ]
    }
    m = multiplyMatrix(m, next)
  }
  return m
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  if (!raw)
    return attrs
  ATTR_RE.lastIndex = 0
  let match: RegExpExecArray | null
  // eslint-disable-next-line no-cond-assign
  while ((match = ATTR_RE.exec(raw)) !== null)
    attrs[match[1]] = match[2] ?? match[3] ?? ''
  return attrs
}

function parseStyleAttr(styleStr: string | undefined): Record<string, string> {
  if (!styleStr)
    return EMPTY_STYLE
  const result: Record<string, string> = {}
  for (const part of styleStr.split(';')) {
    const idx = part.indexOf(':')
    if (idx > 0) {
      const k = part.slice(0, idx).trim()
      const v = part.slice(idx + 1).trim()
      if (k && v)
        result[k] = v
    }
  }
  return result
}

function parsePath(d: string): Polyline[] {
  const polylines: Polyline[] = []
  let current: Polyline | null = null
  const len = d.length
  let i = 0

  let cx = 0
  let cy = 0
  let sx = 0
  let sy = 0
  let lastCmd = ''
  let lastCpX = 0
  let lastCpY = 0

  function skipSeparators() {
    while (i < len) {
      const ch = d.charCodeAt(i)
      if (ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 44)
        i++
      else
        break
    }
  }

  function hasNumber(): boolean {
    skipSeparators()
    if (i >= len)
      return false
    const ch = d.charCodeAt(i)
    return (ch >= 48 && ch <= 57) || ch === 45 || ch === 43 || ch === 46
  }

  function readNumber(): number {
    skipSeparators()
    const start = i
    if (i < len && (d.charCodeAt(i) === 45 || d.charCodeAt(i) === 43))
      i++
    let hasDot = false
    while (i < len) {
      const ch = d.charCodeAt(i)
      if (ch >= 48 && ch <= 57) {
        i++
      }
      else if (ch === 46 && !hasDot) {
        hasDot = true
        i++
      }
      else {
        break
      }
    }
    if (i < len && (d.charCodeAt(i) === 101 || d.charCodeAt(i) === 69)) {
      const expStart = i
      i++
      if (i < len && (d.charCodeAt(i) === 45 || d.charCodeAt(i) === 43))
        i++
      const digitStart = i
      while (i < len && d.charCodeAt(i) >= 48 && d.charCodeAt(i) <= 57)
        i++
      if (i === digitStart)
        i = expStart
    }
    if (i === start)
      return Number.NaN
    return Number.parseFloat(d.slice(start, i))
  }

  function readFlag(): number {
    skipSeparators()
    if (i < len && (d[i] === '0' || d[i] === '1')) {
      return d[i++] === '1'
        ? 1
        : 0
    }
    return 0
  }

  function pushPoint(x: number, y: number) {
    if (!current) {
      current = {
        points: [cx, cy],
        closed: false,
      }
      polylines.push(current)
    }
    current.points.push(x, y)
  }

  function addCubic(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) {
    const steps = 6
    for (let s = 1; s <= steps; s++) {
      const t = s / steps
      const mt = 1 - t
      const mt2 = mt * mt
      const t2 = t * t
      const x = mt2 * mt * x0 + 3 * mt2 * t * x1 + 3 * mt * t2 * x2 + t2 * t * x3
      const y = mt2 * mt * y0 + 3 * mt2 * t * y1 + 3 * mt * t2 * y2 + t2 * t * y3
      pushPoint(x, y)
    }
  }

  function addQuad(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number) {
    const steps = 6
    for (let s = 1; s <= steps; s++) {
      const t = s / steps
      const mt = 1 - t
      const x = mt * mt * x0 + 2 * mt * t * x1 + t * t * x2
      const y = mt * mt * y0 + 2 * mt * t * y1 + t * t * y2
      pushPoint(x, y)
    }
  }

  function addArc(x1: number, y1: number, rxIn: number, ryIn: number, phiDeg: number, largeArc: number, sweep: number, x2: number, y2: number) {
    let rx = Math.abs(rxIn)
    let ry = Math.abs(ryIn)
    if (rx < 1e-6 || ry < 1e-6 || (Math.abs(x1 - x2) < 1e-6 && Math.abs(y1 - y2) < 1e-6)) {
      pushPoint(x2, y2)
      return
    }
    const phi = (phiDeg * Math.PI) / 180
    const cosPhi = Math.cos(phi)
    const sinPhi = Math.sin(phi)
    const dx2 = (x1 - x2) / 2
    const dy2 = (y1 - y2) / 2
    const x1p = cosPhi * dx2 + sinPhi * dy2
    const y1p = -sinPhi * dx2 + cosPhi * dy2

    let rx2 = rx * rx
    let ry2 = ry * ry
    const x1p2 = x1p * x1p
    const y1p2 = y1p * y1p
    const lambda = x1p2 / rx2 + y1p2 / ry2
    if (lambda > 1) {
      const s = Math.sqrt(lambda)
      rx *= s
      ry *= s
      rx2 = rx * rx
      ry2 = ry * ry
    }

    const num = Math.max(0, rx2 * ry2 - rx2 * y1p2 - ry2 * x1p2)
    const den = rx2 * y1p2 + ry2 * x1p2
    const coef = (largeArc === sweep
      ? -1
      : 1) * Math.sqrt(den > 1e-12
      ? num / den
      : 0)
    const cxp = coef * ((rx * y1p) / ry)
    const cyp = coef * (-(ry * x1p) / rx)

    const acx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2
    const acy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2

    const vecAngle = (ux: number, uy: number, vx: number, vy: number) => {
      const dot = ux * vx + uy * vy
      const mag = Math.sqrt((ux * ux + uy * uy) * (vx * vx + vy * vy))
      const cosA = Math.max(-1, Math.min(1, mag > 1e-12
        ? dot / mag
        : 1))
      return (ux * vy - uy * vx < 0
        ? -1
        : 1) * Math.acos(cosA)
    }

    const ux = (x1p - cxp) / rx
    const uy = (y1p - cyp) / ry
    const vx = (-x1p - cxp) / rx
    const vy = (-y1p - cyp) / ry

    const theta1 = vecAngle(1, 0, ux, uy)
    let dTheta = vecAngle(ux, uy, vx, vy)
    if (!sweep && dTheta > 0)
      dTheta -= 2 * Math.PI
    else if (sweep && dTheta < 0)
      dTheta += 2 * Math.PI

    const steps = Math.max(4, Math.min(16, Math.ceil((Math.abs(dTheta) / (Math.PI / 2)) * 4)))
    for (let s = 1; s <= steps; s++) {
      const angle = theta1 + (dTheta * s) / steps
      const cosA = Math.cos(angle)
      const sinA = Math.sin(angle)
      const px = cosPhi * rx * cosA - sinPhi * ry * sinA + acx
      const py = sinPhi * rx * cosA + cosPhi * ry * sinA + acy
      pushPoint(px, py)
    }
  }

  let cmd = ''
  while (i < len) {
    skipSeparators()
    if (i >= len)
      break
    const ch = d.charCodeAt(i)
    if ((ch >= 65 && ch <= 90) || (ch >= 97 && ch <= 122)) {
      cmd = d[i++]
    }
    else if (!cmd) {
      i++
      continue
    }

    const isRel = cmd >= 'a' && cmd <= 'z'
    const upper = cmd.toUpperCase()

    if (upper === 'Z') {
      if (current) {
        current.closed = true
        const dx = cx - sx
        const dy = cy - sy
        if (dx * dx + dy * dy > 1e-8)
          current.points.push(sx, sy)
      }
      cx = sx
      cy = sy
      lastCmd = upper
      cmd = ''
      continue
    }

    if (!hasNumber()) {
      cmd = ''
      continue
    }

    switch (upper) {
      case 'M': {
        const x = readNumber()
        const y = readNumber()
        if (Number.isNaN(x) || Number.isNaN(y))
          break
        cx = isRel
          ? cx + x
          : x
        cy = isRel
          ? cy + y
          : y
        sx = cx
        sy = cy
        current = {
          points: [cx, cy],
          closed: false,
        }
        polylines.push(current)
        lastCmd = upper
        cmd = isRel ? 'l' : 'L'
        break
      }
      case 'L': {
        const x = readNumber()
        const y = readNumber()
        if (Number.isNaN(x) || Number.isNaN(y))
          break
        cx = isRel
          ? cx + x
          : x
        cy = isRel
          ? cy + y
          : y
        pushPoint(cx, cy)
        lastCmd = upper
        break
      }
      case 'H': {
        const x = readNumber()
        if (Number.isNaN(x))
          break
        cx = isRel
          ? cx + x
          : x
        pushPoint(cx, cy)
        lastCmd = upper
        break
      }
      case 'V': {
        const y = readNumber()
        if (Number.isNaN(y))
          break
        cy = isRel
          ? cy + y
          : y
        pushPoint(cx, cy)
        lastCmd = upper
        break
      }
      case 'C': {
        const x1 = readNumber()
        const y1 = readNumber()
        const x2 = readNumber()
        const y2 = readNumber()
        const x = readNumber()
        const y = readNumber()
        if (Number.isNaN(y))
          break
        const ax1 = isRel
          ? cx + x1
          : x1
        const ay1 = isRel
          ? cy + y1
          : y1
        const ax2 = isRel
          ? cx + x2
          : x2
        const ay2 = isRel
          ? cy + y2
          : y2
        const ax = isRel
          ? cx + x
          : x
        const ay = isRel
          ? cy + y
          : y
        addCubic(cx, cy, ax1, ay1, ax2, ay2, ax, ay)
        lastCpX = ax2
        lastCpY = ay2
        cx = ax
        cy = ay
        lastCmd = upper
        break
      }
      case 'S': {
        const x2 = readNumber()
        const y2 = readNumber()
        const x = readNumber()
        const y = readNumber()
        if (Number.isNaN(y))
          break
        const ax1 = (lastCmd === 'C' || lastCmd === 'S')
          ? 2 * cx - lastCpX
          : cx
        const ay1 = (lastCmd === 'C' || lastCmd === 'S')
          ? 2 * cy - lastCpY
          : cy
        const ax2 = isRel
          ? cx + x2
          : x2
        const ay2 = isRel
          ? cy + y2
          : y2
        const ax = isRel
          ? cx + x
          : x
        const ay = isRel
          ? cy + y
          : y
        addCubic(cx, cy, ax1, ay1, ax2, ay2, ax, ay)
        lastCpX = ax2
        lastCpY = ay2
        cx = ax
        cy = ay
        lastCmd = upper
        break
      }
      case 'Q': {
        const x1 = readNumber()
        const y1 = readNumber()
        const x = readNumber()
        const y = readNumber()
        if (Number.isNaN(y))
          break
        const ax1 = isRel
          ? cx + x1
          : x1
        const ay1 = isRel
          ? cy + y1
          : y1
        const ax = isRel
          ? cx + x
          : x
        const ay = isRel
          ? cy + y
          : y
        addQuad(cx, cy, ax1, ay1, ax, ay)
        lastCpX = ax1
        lastCpY = ay1
        cx = ax
        cy = ay
        lastCmd = upper
        break
      }
      case 'T': {
        const x = readNumber()
        const y = readNumber()
        if (Number.isNaN(y))
          break
        const ax1 = (lastCmd === 'Q' || lastCmd === 'T')
          ? 2 * cx - lastCpX
          : cx
        const ay1 = (lastCmd === 'Q' || lastCmd === 'T')
          ? 2 * cy - lastCpY
          : cy
        const ax = isRel
          ? cx + x
          : x
        const ay = isRel
          ? cy + y
          : y
        addQuad(cx, cy, ax1, ay1, ax, ay)
        lastCpX = ax1
        lastCpY = ay1
        cx = ax
        cy = ay
        lastCmd = upper
        break
      }
      case 'A': {
        const rx = readNumber()
        const ry = readNumber()
        const rot = readNumber()
        const large = readFlag()
        const sweep = readFlag()
        const x = readNumber()
        const y = readNumber()
        if (Number.isNaN(y))
          break
        const ax = isRel
          ? cx + x
          : x
        const ay = isRel
          ? cy + y
          : y
        addArc(cx, cy, rx, ry, rot, large, sweep, ax, ay)
        cx = ax
        cy = ay
        lastCmd = upper
        break
      }
      default: {
        cmd = ''
        break
      }
    }
  }

  return polylines
}

function makeEllipsePolyline(cx: number, cy: number, rx: number, ry: number, steps = 24): Polyline {
  const points: number[] = []
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2
    points.push(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry)
  }
  return { points, closed: true }
}

function makeRectPolyline(x: number, y: number, w: number, h: number, rxIn: number, ryIn: number): Polyline {
  const rx = Math.min(w / 2, Math.max(0, rxIn))
  const ry = Math.min(h / 2, Math.max(0, ryIn))
  if (rx <= 1e-4 && ry <= 1e-4) {
    return {
      points: [
        x,
        y,
        x + w,
        y,
        x + w,
        y + h,
        x,
        y + h,
        x,
        y,
      ],
      closed: true,
    }
  }
  const points: number[] = []
  const corner = (cx: number, cy: number, startAngle: number, endAngle: number) => {
    const steps = 4
    for (let s = 0; s <= steps; s++) {
      const a = startAngle + ((endAngle - startAngle) * s) / steps
      points.push(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry)
    }
  }
  corner(x + w - rx, y + ry, -Math.PI / 2, 0)
  corner(x + w - rx, y + h - ry, 0, Math.PI / 2)
  corner(x + rx, y + h - ry, Math.PI / 2, Math.PI)
  corner(x + rx, y + ry, Math.PI, Math.PI * 1.5)
  points.push(points[0], points[1])
  return { points, closed: true }
}

function parsePointsAttr(str: string | undefined, closed: boolean): Polyline | null {
  if (!str)
    return null
  const nums = str.trim().split(/[\s,]+/).filter(Boolean).map(Number)
  if (nums.length < 4)
    return null
  const count = nums.length - (nums.length % 2)
  const points = nums.slice(0, count)
  if (closed && points.length >= 4)
    points.push(points[0], points[1])
  return { points, closed }
}

/**
 * Draw an anti-aliased capsule segment onto a row-major Float32Array bitmap.
 */
export function drawSegment(
  data: Float32Array,
  size: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  radius: number,
): void {
  const pad = Math.ceil(radius + 1)
  const minX = Math.max(0, Math.floor((x0 < x1
    ? x0
    : x1) - pad))
  const maxX = Math.min(size - 1, Math.ceil((x0 > x1
    ? x0
    : x1) + pad))
  const minY = Math.max(0, Math.floor((y0 < y1
    ? y0
    : y1) - pad))
  const maxY = Math.min(size - 1, Math.ceil((y0 > y1
    ? y0
    : y1) + pad))

  const dx = x1 - x0
  const dy = y1 - y0
  const lenSq = dx * dx + dy * dy
  const invLenSq = lenSq > 1e-8
    ? 1 / lenSq
    : 0
  const outer = radius + 0.65
  const inner = radius > 0.55
    ? radius - 0.55
    : 0
  const outerSq = outer * outer
  const innerSq = inner * inner
  const invSpan = 1 / Math.max(1e-4, outer - inner)

  for (let py = minY; py <= maxY; py++) {
    const cy = py + 0.5
    const cy0 = cy - y0
    const rowOffset = py * size
    for (let px = minX; px <= maxX; px++) {
      const cx = px + 0.5
      const cx0 = cx - x0
      let t = invLenSq > 0
        ? (cx0 * dx + cy0 * dy) * invLenSq
        : 0
      if (t < 0)
        t = 0
      else if (t > 1)
        t = 1
      const rx = cx0 - t * dx
      const ry = cy0 - t * dy
      const distSq = rx * rx + ry * ry
      if (distSq < outerSq) {
        const alpha = distSq <= innerSq
          ? 1
          : (outer - Math.sqrt(distSq)) * invSpan
        const idx = rowOffset + px
        if (alpha > data[idx])
          data[idx] = alpha
      }
    }
  }
}

const fillIntersections: number[] = []
const fillDirs: number[] = []
let scratchLayer = new Float32Array(1024)

function getScratchLayer(len: number): Float32Array<ArrayBuffer> {
  if (scratchLayer.length < len)
    scratchLayer = new Float32Array(len)
  const view = scratchLayer.length === len
    ? scratchLayer
    : scratchLayer.subarray(0, len)
  view.fill(0)
  return view
}

/**
 * Scanline fill with 2x vertical supersampling supporting both SVG `nonzero` (default)
 * and `evenodd` fill rules for compound polylines.
 */
function fillPolylines(
  data: Float32Array,
  size: number,
  polylines: Polyline[],
  fillRule: 'nonzero' | 'evenodd' = 'nonzero',
): void {
  const polyCount = polylines.length
  let minY = size
  let maxY = 0
  const polyMinY = Array.from<number>({ length: polyCount })
  const polyMaxY = Array.from<number>({ length: polyCount })

  for (let p = 0; p < polyCount; p++) {
    const pts = polylines[p].points
    let pMin = size
    let pMax = 0
    if (pts.length >= 6) {
      for (let i = 1; i < pts.length; i += 2) {
        const y = pts[i]
        if (y < pMin)
          pMin = y
        if (y > pMax)
          pMax = y
      }
      if (pMin < minY)
        minY = pMin
      if (pMax > maxY)
        maxY = pMax
    }
    polyMinY[p] = pMin
    polyMaxY[p] = pMax
  }

  const yStart = Math.max(0, Math.floor(minY))
  const yEnd = Math.min(size - 1, Math.ceil(maxY))
  if (yStart > yEnd)
    return

  const isNonZero = fillRule === 'nonzero'

  for (let py = yStart; py <= yEnd; py++) {
    const rowOffset = py * size
    for (let s = 0; s < 2; s++) {
      const y = py + SUB_OFFSETS[s]
      fillIntersections.length = 0
      if (isNonZero)
        fillDirs.length = 0

      for (let p = 0; p < polyCount; p++) {
        if (y < polyMinY[p] || y > polyMaxY[p])
          continue
        const pts = polylines[p].points
        const n = pts.length
        if (n < 6)
          continue
        for (let i = 0; i < n - 2; i += 2) {
          const y0 = pts[i + 1]
          const y1 = pts[i + 3]
          if (y0 <= y && y1 > y) {
            const x0 = pts[i]
            const x1 = pts[i + 2]
            fillIntersections.push(x0 + ((y - y0) * (x1 - x0)) / (y1 - y0))
            if (isNonZero)
              fillDirs.push(1)
          }
          else if (y1 <= y && y0 > y) {
            const x0 = pts[i]
            const x1 = pts[i + 2]
            fillIntersections.push(x0 + ((y - y0) * (x1 - x0)) / (y1 - y0))
            if (isNonZero)
              fillDirs.push(-1)
          }
        }
        // Close implicit open path for fill
        const ly = pts[n - 1]
        const fy = pts[1]
        if (ly <= y && fy > y) {
          const lx = pts[n - 2]
          const fx = pts[0]
          fillIntersections.push(lx + ((y - ly) * (fx - lx)) / (fy - ly))
          if (isNonZero)
            fillDirs.push(1)
        }
        else if (fy <= y && ly > y) {
          const lx = pts[n - 2]
          const fx = pts[0]
          fillIntersections.push(lx + ((y - ly) * (fx - lx)) / (fy - ly))
          if (isNonZero)
            fillDirs.push(-1)
        }
      }

      const len = fillIntersections.length
      if (len < 2)
        continue

      if (isNonZero) {
        if (len === 2) {
          if (fillIntersections[0] > fillIntersections[1]) {
            const tx = fillIntersections[0]
            fillIntersections[0] = fillIntersections[1]
            fillIntersections[1] = tx
            const td = fillDirs[0]
            fillDirs[0] = fillDirs[1]
            fillDirs[1] = td
          }
        }
        else {
          for (let a = 1; a < len; a++) {
            const vx = fillIntersections[a]
            const vd = fillDirs[a]
            let b = a - 1
            while (b >= 0 && fillIntersections[b] > vx) {
              fillIntersections[b + 1] = fillIntersections[b]
              fillDirs[b + 1] = fillDirs[b]
              b--
            }
            fillIntersections[b + 1] = vx
            fillDirs[b + 1] = vd
          }
        }

        let winding = 0
        for (let k = 0; k < len - 1; k++) {
          winding += fillDirs[k]
          if (winding === 0)
            continue
          const xLeft = fillIntersections[k] > 0
            ? fillIntersections[k]
            : 0
          const xRight = fillIntersections[k + 1] < size
            ? fillIntersections[k + 1]
            : size
          if (xRight <= xLeft)
            continue
          const pxStart = Math.floor(xLeft)
          const pxEnd = Math.min(size - 1, Math.floor(xRight))
          for (let px = pxStart; px <= pxEnd; px++) {
            const rightBound = px + 1 < xRight
              ? px + 1
              : xRight
            const leftBound = px > xLeft
              ? px
              : xLeft
            const cov = rightBound - leftBound
            if (cov > 0) {
              const next = data[rowOffset + px] + cov * 0.5
              data[rowOffset + px] = next > 1
                ? 1
                : next
            }
          }
        }
        continue
      }

      if (len === 2) {
        if (fillIntersections[0] > fillIntersections[1]) {
          const tmp = fillIntersections[0]
          fillIntersections[0] = fillIntersections[1]
          fillIntersections[1] = tmp
        }
      }
      else if (len <= 16) {
        for (let a = 1; a < len; a++) {
          const val = fillIntersections[a]
          let b = a - 1
          while (b >= 0 && fillIntersections[b] > val) {
            fillIntersections[b + 1] = fillIntersections[b]
            b--
          }
          fillIntersections[b + 1] = val
        }
      }
      else {
        fillIntersections.sort((a, b) => a - b)
      }

      for (let k = 0; k < len - 1; k += 2) {
        const xLeft = fillIntersections[k] > 0
          ? fillIntersections[k]
          : 0
        const xRight = fillIntersections[k + 1] < size
          ? fillIntersections[k + 1]
          : size
        if (xRight <= xLeft)
          continue
        const pxStart = Math.floor(xLeft)
        const pxEnd = Math.min(size - 1, Math.floor(xRight))
        for (let px = pxStart; px <= pxEnd; px++) {
          const rightBound = px + 1 < xRight
            ? px + 1
            : xRight
          const leftBound = px > xLeft
            ? px
            : xLeft
          const cov = rightBound - leftBound
          if (cov > 0) {
            const next = data[rowOffset + px] + cov * 0.5
            data[rowOffset + px] = next > 1
              ? 1
              : next
          }
        }
      }
    }
  }
}

function compositeLayer(
  dst: Float32Array,
  layer: Float32Array,
  alpha: number,
  luminance: number,
  mask: Float32Array | null,
): void {
  const n = dst.length
  if (mask) {
    for (let i = 0; i < n; i++) {
      const cov = layer[i]
      if (cov <= 0)
        continue
      const a = cov * alpha * mask[i]
      if (a > 0)
        dst[i] = luminance * a + dst[i] * (1 - a)
    }
    return
  }
  for (let i = 0; i < n; i++) {
    const cov = layer[i]
    if (cov <= 0)
      continue
    const a = cov * alpha
    dst[i] = luminance * a + dst[i] * (1 - a)
  }
}

/**
 * Parse a standalone `<svg ...>...</svg>` string into an `IconSvgInput`.
 * Also accepts bare SVG inner markup (falls back to 24x24 viewBox).
 */
export function parseSvgString(svg: string, id = 'svg'): IconSvgInput {
  const rootMatch = SVG_ROOT_RE.exec(svg)
  if (!rootMatch) {
    return {
      id,
      body: svg,
      width: 24,
      height: 24,
      left: 0,
      top: 0,
    }
  }

  const attrs = parseAttributes(rootMatch[1])
  let left = 0
  let top = 0
  let width = 0
  let height = 0

  if (attrs.viewBox) {
    const parts = attrs.viewBox.trim().split(/[\s,]+/).map(Number)
    if (parts.length === 4 && parts.every(Number.isFinite)) {
      left = parts[0]
      top = parts[1]
      width = parts[2]
      height = parts[3]
    }
  }

  if (width <= 0 && attrs.width) {
    const parsed = Number.parseFloat(attrs.width)
    if (Number.isFinite(parsed) && parsed > 0)
      width = parsed
  }
  if (height <= 0 && attrs.height) {
    const parsed = Number.parseFloat(attrs.height)
    if (Number.isFinite(parsed) && parsed > 0)
      height = parsed
  }

  return {
    id,
    body: rootMatch[2],
    left,
    top,
    width: width > 0
      ? width
      : 24,
    height: height > 0
      ? height
      : 24,
  }
}

function rasterizeBody(
  body: string,
  data: Float32Array,
  size: number,
  scale: number,
  offsetX: number,
  offsetY: number,
  maskMode: boolean,
  maskCache: Map<string, Float32Array> | null,
  maskBodies: Map<string, string> | null,
): void {
  const stack: DrawStyle[] = [
    {
      fill: 'currentColor',
      stroke: 'none',
      strokeWidth: 1.5,
      fillRule: 'nonzero',
      opacity: 1,
      fillOpacity: 1,
      strokeOpacity: 1,
      maskId: null,
      matrix: IDENTITY,
    },
  ]

  let skipDepth = 0
  TAG_RE.lastIndex = 0
  let match: RegExpExecArray | null

  // eslint-disable-next-line no-cond-assign
  while ((match = TAG_RE.exec(body)) !== null) {
    const isClose = match[1] === '/'
    const tag = match[2].toLowerCase()
    const rawSegment = match[3] ?? ''
    const trimmed = rawSegment.trimEnd()
    const isSelfClosing = match[4] === '/' || trimmed.endsWith('/')
    const rawAttrs = trimmed.endsWith('/')
      ? trimmed.slice(0, -1)
      : rawSegment

    if (tag === 'defs' || tag === 'clippath' || tag === 'mask' || tag === 'title' || tag === 'desc') {
      if (isClose)
        skipDepth = Math.max(0, skipDepth - 1)
      else if (!isSelfClosing)
        skipDepth++
      continue
    }
    if (skipDepth > 0)
      continue

    if (isClose) {
      if (tag === 'g' && stack.length > 1)
        stack.pop()
      continue
    }

    const parent = stack[stack.length - 1]
    const attrs = parseAttributes(rawAttrs)
    const inlineStyle = attrs.style
      ? parseStyleAttr(attrs.style)
      : EMPTY_STYLE

    const fill = attrs.fill ?? inlineStyle.fill ?? parent.fill
    const stroke = attrs.stroke ?? inlineStyle.stroke ?? parent.stroke
    const swAttr = attrs['stroke-width'] ?? inlineStyle['stroke-width']
    const strokeWidth = swAttr != null
      ? (Number.parseFloat(swAttr) || parent.strokeWidth)
      : parent.strokeWidth
    const fillRuleAttr = attrs['fill-rule'] ?? inlineStyle['fill-rule']
    const fillRule: 'nonzero' | 'evenodd' = fillRuleAttr === 'evenodd'
      ? 'evenodd'
      : fillRuleAttr === 'nonzero'
        ? 'nonzero'
        : parent.fillRule
    const opacity = parent.opacity * parseOpacity(attrs.opacity ?? inlineStyle.opacity, 1)
    const fillOpacity = parseOpacity(attrs['fill-opacity'] ?? inlineStyle['fill-opacity'], parent.fillOpacity)
    const strokeOpacity = parseOpacity(attrs['stroke-opacity'] ?? inlineStyle['stroke-opacity'], parent.strokeOpacity)
    const maskId = extractMaskId(attrs.mask ?? inlineStyle.mask) ?? parent.maskId
    const localMatrix = attrs.transform
      ? multiplyMatrix(parent.matrix, parseTransform(attrs.transform))
      : parent.matrix

    if (tag === 'g') {
      if (!isSelfClosing) {
        stack.push({
          fill,
          stroke,
          strokeWidth,
          fillRule,
          opacity,
          fillOpacity,
          strokeOpacity,
          maskId,
          matrix: localMatrix,
        })
      }
      continue
    }

    if (opacity <= 0)
      continue

    let polylines: Polyline[] = []
    switch (tag) {
      case 'path': {
        if (attrs.d)
          polylines = parsePath(attrs.d)
        break
      }
      case 'circle': {
        const r = Number.parseFloat(attrs.r || '0')
        if (r > 0) {
          polylines = [
            makeEllipsePolyline(Number.parseFloat(attrs.cx || '0'), Number.parseFloat(attrs.cy || '0'), r, r),
          ]
        }
        break
      }
      case 'ellipse': {
        const rx = Number.parseFloat(attrs.rx || '0')
        const ry = Number.parseFloat(attrs.ry || '0')
        if (rx > 0 && ry > 0) {
          polylines = [
            makeEllipsePolyline(Number.parseFloat(attrs.cx || '0'), Number.parseFloat(attrs.cy || '0'), rx, ry),
          ]
        }
        break
      }
      case 'rect': {
        const w = Number.parseFloat(attrs.width || '0')
        const h = Number.parseFloat(attrs.height || '0')
        if (w > 0 && h > 0) {
          const x = Number.parseFloat(attrs.x || '0')
          const y = Number.parseFloat(attrs.y || '0')
          const rx = Number.parseFloat(attrs.rx ?? attrs.ry ?? '0')
          const ry = Number.parseFloat(attrs.ry ?? attrs.rx ?? '0')
          polylines = [
            makeRectPolyline(x, y, w, h, rx, ry),
          ]
        }
        break
      }
      case 'line': {
        const x1 = Number.parseFloat(attrs.x1 || '0')
        const y1 = Number.parseFloat(attrs.y1 || '0')
        const x2 = Number.parseFloat(attrs.x2 || '0')
        const y2 = Number.parseFloat(attrs.y2 || '0')
        polylines = [
          {
            points: [x1, y1, x2, y2],
            closed: false,
          },
        ]
        break
      }
      case 'polyline': {
        const poly = parsePointsAttr(attrs.points, false)
        if (poly)
          polylines = [poly]
        break
      }
      case 'polygon': {
        const poly = parsePointsAttr(attrs.points, true)
        if (poly)
          polylines = [poly]
        break
      }
      default:
        continue
    }

    if (!polylines.length)
      continue

    // Transform polylines in-place into pixel coordinates
    if (isIdentity(localMatrix)) {
      for (let p = 0; p < polylines.length; p++) {
        const pts = polylines[p].points
        for (let k = 0; k < pts.length; k += 2) {
          pts[k] = pts[k] * scale + offsetX
          pts[k + 1] = pts[k + 1] * scale + offsetY
        }
      }
    }
    else {
      const m0 = localMatrix[0]
      const m1 = localMatrix[1]
      const m2 = localMatrix[2]
      const m3 = localMatrix[3]
      const m4 = localMatrix[4]
      const m5 = localMatrix[5]
      for (let p = 0; p < polylines.length; p++) {
        const pts = polylines[p].points
        for (let k = 0; k < pts.length; k += 2) {
          const x = pts[k]
          const y = pts[k + 1]
          pts[k] = (m0 * x + m2 * y + m4) * scale + offsetX
          pts[k + 1] = (m1 * x + m3 * y + m5) * scale + offsetY
        }
      }
    }

    // Resolve optional SVG mask buffer once per referenced mask ID
    let resolvedMask: Float32Array | null = null
    if (!maskMode && maskId && maskBodies && maskCache) {
      resolvedMask = maskCache.get(maskId) ?? null
      if (!resolvedMask) {
        const maskMarkup = maskBodies.get(maskId)
        if (maskMarkup) {
          const savedLastIndex = TAG_RE.lastIndex
          resolvedMask = new Float32Array(size * size)
          rasterizeBody(maskMarkup, resolvedMask, size, scale, offsetX, offsetY, true, null, null)
          maskCache.set(maskId, resolvedMask)
          TAG_RE.lastIndex = savedLastIndex
        }
      }
    }

    const fillAlpha = opacity * fillOpacity
    const strokeAlpha = opacity * strokeOpacity
    const hasFill = fill !== 'none' && fill !== 'transparent' && fillAlpha > 0 && tag !== 'line' && tag !== 'polyline'
    const hasStroke = stroke !== 'none' && stroke !== 'transparent' && strokeAlpha > 0

    if (hasFill) {
      const lum = maskMode
        ? parseColorLuminance(fill)
        : 1
      if (lum >= 0) {
        if (!maskMode && fillAlpha >= 0.999 && !resolvedMask) {
          fillPolylines(data, size, polylines, fillRule)
        }
        else {
          const layer = getScratchLayer(size * size)
          fillPolylines(layer, size, polylines, fillRule)
          compositeLayer(data, layer, fillAlpha, lum, resolvedMask)
        }
      }
    }

    if (hasStroke || (!hasFill && !maskMode && fillAlpha > 0 && fill !== 'none' && fill !== 'transparent')) {
      const lum = maskMode
        ? parseColorLuminance(stroke)
        : 1
      const effAlpha = hasStroke ? strokeAlpha : fillAlpha
      if (lum >= 0 && effAlpha > 0) {
        // Normalize stroke radius so thin icons remain clearly visible at 32x32
        const radius = Math.max(0.75, Math.min(2.2, (strokeWidth * scale) * 0.5))
        const target = (!maskMode && effAlpha >= 0.999 && !resolvedMask)
          ? data
          : getScratchLayer(size * size)
        for (let p = 0; p < polylines.length; p++) {
          const pts = polylines[p].points
          if (pts.length === 2) {
            drawSegment(target, size, pts[0], pts[1], pts[0], pts[1], radius)
          }
          else {
            for (let k = 0; k < pts.length - 2; k += 2)
              drawSegment(target, size, pts[k], pts[k + 1], pts[k + 2], pts[k + 3], radius)
          }
        }
        if (target !== data)
          compositeLayer(data, target, effAlpha, lum, resolvedMask)
      }
    }
  }
}

/**
 * Pure-TS, zero-dependency SVG rasterizer for Iconify icon bodies.
 * Renders an icon into a square `size x size` normalized Float32Array bitmap in [0, 1],
 * preserving duotone opacities, `nonzero`/`evenodd` fill rules, and SVG luminance `<mask>` layers.
 */
export function rasterizeIconSvg(icon: IconSvgInput, size = 32, out?: Float32Array): RasterBitmap {
  const data = out && out.length === size * size
    ? out.fill(0)
    : new Float32Array(size * size)
  const vbLeft = icon.left ?? 0
  const vbTop = icon.top ?? 0
  const vbWidth = icon.width && icon.width > 0
    ? icon.width
    : 24
  const vbHeight = icon.height && icon.height > 0
    ? icon.height
    : 24

  // Map viewBox uniformly into [0, size] x [0, size] with 1px safety inset
  const targetSpan = size - 2
  const scale = targetSpan / Math.max(vbWidth, vbHeight)
  const offsetX = (size - vbWidth * scale) / 2 - vbLeft * scale
  const offsetY = (size - vbHeight * scale) / 2 - vbTop * scale

  let maskBodies: Map<string, string> | null = null
  let maskCache: Map<string, Float32Array> | null = null
  if (icon.body.includes('<mask')) {
    maskBodies = new Map()
    maskCache = new Map()
    MASK_BLOCK_RE.lastIndex = 0
    let m: RegExpExecArray | null
    // eslint-disable-next-line no-cond-assign
    while ((m = MASK_BLOCK_RE.exec(icon.body)) !== null) {
      const mAttrs = parseAttributes(m[1])
      if (mAttrs.id)
        maskBodies.set(mAttrs.id, m[2])
    }
  }

  rasterizeBody(icon.body, data, size, scale, offsetX, offsetY, false, maskCache, maskBodies)

  return { width: size, height: size, data }
}

/**
 * Convenience wrapper to rasterize a full `<svg>...</svg>` string directly.
 */
export function rasterizeSvgString(svg: string, size = 32): RasterBitmap {
  return rasterizeIconSvg(parseSvgString(svg), size)
}
