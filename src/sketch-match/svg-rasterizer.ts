import type { IconSvgInput, RasterBitmap } from './types'

type Matrix2D = [number, number, number, number, number, number]

interface DrawStyle {
  fill: string
  stroke: string
  strokeWidth: number
  matrix: Matrix2D
}

interface Polyline {
  points: number[] // interleaved [x0, y0, x1, y1, ...]
  closed: boolean
}

const IDENTITY: Matrix2D = [1, 0, 0, 1, 0, 0]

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
  const re = /([a-z]+)\s*\(([^)]*)\)/gi
  for (const match of attr.matchAll(re)) {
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

function applyMatrix(m: Matrix2D, x: number, y: number): [number, number] {
  return [
    m[0] * x + m[2] * y + m[4],
    m[1] * x + m[3] * y + m[5],
  ]
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const re = /([a-z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi
  for (const match of raw.matchAll(re))
    attrs[match[1]] = match[2] ?? match[3] ?? ''
  return attrs
}

function parseStyleAttr(styleStr: string | undefined): Record<string, string> {
  const result: Record<string, string> = {}
  if (!styleStr)
    return result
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
      const mag = Math.hypot(ux, uy) * Math.hypot(vx, vy)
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
        if (Math.hypot(cx - sx, cy - sy) > 1e-4)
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
  const minX = Math.max(0, Math.floor(Math.min(x0, x1) - pad))
  const maxX = Math.min(size - 1, Math.ceil(Math.max(x0, x1) + pad))
  const minY = Math.max(0, Math.floor(Math.min(y0, y1) - pad))
  const maxY = Math.min(size - 1, Math.ceil(Math.max(y0, y1) + pad))

  const dx = x1 - x0
  const dy = y1 - y0
  const lenSq = dx * dx + dy * dy
  const invLenSq = lenSq > 1e-8
    ? 1 / lenSq
    : 0
  const outer = radius + 0.65
  const inner = Math.max(0, radius - 0.55)
  const span = Math.max(1e-4, outer - inner)

  for (let py = minY; py <= maxY; py++) {
    const cy = py + 0.5
    const rowOffset = py * size
    for (let px = minX; px <= maxX; px++) {
      const cx = px + 0.5
      let t = invLenSq > 0
        ? ((cx - x0) * dx + (cy - y0) * dy) * invLenSq
        : 0
      if (t < 0)
        t = 0
      else if (t > 1)
        t = 1
      const dist = Math.hypot(cx - (x0 + t * dx), cy - (y0 + t * dy))
      if (dist < outer) {
        const alpha = dist <= inner
          ? 1
          : (outer - dist) / span
        const idx = rowOffset + px
        if (alpha > data[idx])
          data[idx] = alpha
      }
    }
  }
}

/**
 * Even-odd scanline fill with 2x vertical supersampling for compound SVG polylines.
 */
function fillPolylines(data: Float32Array, size: number, polylines: Polyline[]): void {
  let minY = size
  let maxY = 0
  for (const poly of polylines) {
    const pts = poly.points
    if (pts.length < 6)
      continue
    for (let i = 1; i < pts.length; i += 2) {
      if (pts[i] < minY)
        minY = pts[i]
      if (pts[i] > maxY)
        maxY = pts[i]
    }
  }
  const yStart = Math.max(0, Math.floor(minY))
  const yEnd = Math.min(size - 1, Math.ceil(maxY))
  if (yStart > yEnd)
    return

  const intersections: number[] = []
  const subOffsets = [0.25, 0.75]

  for (let py = yStart; py <= yEnd; py++) {
    const rowOffset = py * size
    for (const sub of subOffsets) {
      const y = py + sub
      intersections.length = 0
      for (const poly of polylines) {
        const pts = poly.points
        const n = pts.length
        if (n < 6)
          continue
        for (let i = 0; i < n - 2; i += 2) {
          const x0 = pts[i]
          const y0 = pts[i + 1]
          const x1 = pts[i + 2]
          const y1 = pts[i + 3]
          if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y))
            intersections.push(x0 + ((y - y0) * (x1 - x0)) / (y1 - y0))
        }
        // Close implicit open path for fill
        const lx = pts[n - 2]
        const ly = pts[n - 1]
        const fx = pts[0]
        const fy = pts[1]
        if ((ly <= y && fy > y) || (fy <= y && ly > y))
          intersections.push(lx + ((y - ly) * (fx - lx)) / (fy - ly))
      }

      if (intersections.length < 2)
        continue
      intersections.sort((a, b) => a - b)

      for (let k = 0; k < intersections.length - 1; k += 2) {
        const xLeft = Math.max(0, intersections[k])
        const xRight = Math.min(size, intersections[k + 1])
        if (xRight <= xLeft)
          continue
        const pxStart = Math.floor(xLeft)
        const pxEnd = Math.min(size - 1, Math.floor(xRight))
        for (let px = pxStart; px <= pxEnd; px++) {
          const cov = Math.min(px + 1, xRight) - Math.max(px, xLeft)
          if (cov > 0)
            data[rowOffset + px] = Math.min(1, data[rowOffset + px] + cov * 0.5)
        }
      }
    }
  }
}

/**
 * Pure-TS, zero-dependency SVG rasterizer for Iconify icon bodies.
 * Renders an icon into a square `size x size` normalized Float32Array bitmap in [0, 1].
 */
export function rasterizeIconSvg(icon: IconSvgInput, size = 32): RasterBitmap {
  const data = new Float32Array(size * size)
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

  const stack: DrawStyle[] = [
    {
      fill: 'currentColor',
      stroke: 'none',
      strokeWidth: 1.5,
      matrix: IDENTITY,
    },
  ]

  let skipDepth = 0
  const tagRe = /<(\/?)([a-z0-9:-]+)(?:\s([^>]*))?(\/?)>/gi

  for (const match of icon.body.matchAll(tagRe)) {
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
    const inlineStyle = parseStyleAttr(attrs.style)

    const fill = attrs.fill ?? inlineStyle.fill ?? parent.fill
    const stroke = attrs.stroke ?? inlineStyle.stroke ?? parent.stroke
    const swAttr = attrs['stroke-width'] ?? inlineStyle['stroke-width']
    const strokeWidth = swAttr != null
      ? (Number.parseFloat(swAttr) || parent.strokeWidth)
      : parent.strokeWidth
    const localMatrix = attrs.transform
      ? multiplyMatrix(parent.matrix, parseTransform(attrs.transform))
      : parent.matrix

    if (tag === 'g') {
      if (!isSelfClosing) {
        stack.push({
          fill,
          stroke,
          strokeWidth,
          matrix: localMatrix,
        })
      }
      continue
    }

    const opacity = Number.parseFloat(attrs.opacity ?? inlineStyle.opacity ?? '1')
    if (opacity === 0)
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

    // Transform polylines into pixel coordinates
    const pixelPolys: Polyline[] = polylines.map((poly) => {
      const pts = poly.points
      const out = Array.from<number>({ length: pts.length })
      for (let k = 0; k < pts.length; k += 2) {
        const [tx, ty] = applyMatrix(localMatrix, pts[k], pts[k + 1])
        out[k] = tx * scale + offsetX
        out[k + 1] = ty * scale + offsetY
      }
      return { points: out, closed: poly.closed }
    })

    const hasFill = fill !== 'none' && fill !== 'transparent' && tag !== 'line' && tag !== 'polyline'
    const hasStroke = stroke !== 'none' && stroke !== 'transparent'

    if (hasFill)
      fillPolylines(data, size, pixelPolys)

    if (hasStroke || !hasFill) {
      // Normalize stroke radius so thin icons remain clearly visible at 32x32
      const radius = Math.max(0.75, Math.min(2.2, (strokeWidth * scale) * 0.5))
      for (const poly of pixelPolys) {
        const pts = poly.points
        if (pts.length === 2) {
          drawSegment(data, size, pts[0], pts[1], pts[0], pts[1], radius)
        }
        else {
          for (let k = 0; k < pts.length - 2; k += 2)
            drawSegment(data, size, pts[k], pts[k + 1], pts[k + 2], pts[k + 3], radius)
        }
      }
    }
  }

  return { width: size, height: size, data }
}
