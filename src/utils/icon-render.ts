import type { IconifyIcon } from 'iconify-icon'
import { buildIcon, getIcon, loadIcons } from 'iconify-icon'
import { LRUCache } from 'lru-cache'

export interface CompiledIcon {
  ratio: number
  svgHtml: string
}

const compiledCache = new LRUCache<string, CompiledIcon>({
  max: 15_000,
})

const nodePool = new LRUCache<string, SVGSVGElement>({
  max: 800,
})

const mountedNodes = new WeakSet<SVGSVGElement>()
const ratioCache = new Map<string, number>()

let prepackedResolver: ((prefix: string) => void) | undefined

export function setPrepackedResolver(resolver: (prefix: string) => void) {
  prepackedResolver = resolver
}

function resolveIconData(name: string): IconifyIcon | null {
  let data = getIcon(name)
  if (!data && prepackedResolver) {
    const colon = name.indexOf(':')
    if (colon > 0) {
      prepackedResolver(name.slice(0, colon))
      data = getIcon(name)
    }
  }
  return data ?? null
}

type IconCallback = (compiled: CompiledIcon) => void

const subscribers = new Map<string, Set<IconCallback>>()
const pendingBatch = new Set<string>()
let batchScheduled = false
let ratioDirtyTimer: number | undefined
const ratioListeners = new Set<() => void>()

let parseContainer: HTMLDivElement | undefined

function getParseContainer(): HTMLDivElement {
  if (!parseContainer)
    parseContainer = document.createElement('div')
  return parseContainer
}

function notifyRatioListeners() {
  if (ratioDirtyTimer !== undefined)
    return
  ratioDirtyTimer = requestAnimationFrame(() => {
    ratioDirtyTimer = undefined
    for (const listener of ratioListeners)
      listener()
  })
}

export function onIconRatioChange(listener: () => void): () => void {
  ratioListeners.add(listener)
  return () => {
    ratioListeners.delete(listener)
  }
}

export function compileIcon(name: string, data: IconifyIcon): CompiledIcon {
  const width = data.width ?? 16
  const height = data.height ?? 16
  const ratio = width === height
    ? 1
    : Math.round((width / height) * 10000) / 10000
  const built = buildIcon(data)
  const viewBox = built.attributes.viewBox
  const xlink = built.body.includes('xlink:')
    ? ' xmlns:xlink="http://www.w3.org/1999/xlink"'
    : ''
  const wAttr = ratio === 1
    ? '1em'
    : `${ratio}em`
  const ratioStyle = ratio === 1
    ? ''
    : ` style="--icon-ratio:${ratio}"`
  const svgHtml = `<svg xmlns="http://www.w3.org/2000/svg"${xlink} aria-hidden="true" class="ic-svg" width="${wAttr}" height="1em"${ratioStyle} viewBox="${viewBox}">${built.body}</svg>`

  const compiled: CompiledIcon = {
    ratio,
    svgHtml,
  }
  compiledCache.set(name, compiled)
  const prevRatio = ratioCache.get(name)
  ratioCache.set(name, ratio)
  if (ratio !== 1 && prevRatio !== ratio && ratioListeners.size > 0)
    notifyRatioListeners()
  return compiled
}

/**
 * Synchronously resolves a compiled icon if its data is already present in Iconify's store.
 */
export function getCompiledIcon(name: string): CompiledIcon | null {
  const cached = compiledCache.get(name)
  if (cached)
    return cached
  const data = resolveIconData(name)
  if (!data)
    return null
  return compileIcon(name, data)
}

/**
 * Acquires a ready-to-append `<svg>` node for `name`, reusing an unmounted pooled node
 * or cloning a cached one to avoid HTML re-parsing.
 */
export function acquireIconSvg(name: string, compiled?: CompiledIcon): SVGSVGElement | null {
  const pooled = nodePool.get(name)
  if (pooled) {
    if (!mountedNodes.has(pooled)) {
      mountedNodes.add(pooled)
      return pooled
    }
    return pooled.cloneNode(true) as SVGSVGElement
  }
  const entry = compiled ?? getCompiledIcon(name)
  if (!entry)
    return null
  const container = getParseContainer()
  container.innerHTML = entry.svgHtml
  const svg = container.firstElementChild as SVGSVGElement | null
  if (!svg)
    return null
  nodePool.set(name, svg)
  mountedNodes.add(svg)
  return svg
}

/**
 * Batch-acquires `<svg>` nodes for multiple icons in a single HTML parse pass for uncached icons.
 */
export function acquireIconSvgsBatch(names: string[]): (SVGSVGElement | null)[] {
  const result = Array.from<SVGSVGElement | null>({ length: names.length }).fill(null)
  const toParseIndices: number[] = []
  const toParseHtml: string[] = []

  for (let i = 0; i < names.length; i++) {
    const name = names[i]
    const pooled = nodePool.get(name)
    if (pooled) {
      if (!mountedNodes.has(pooled)) {
        mountedNodes.add(pooled)
        result[i] = pooled
      }
      else {
        result[i] = pooled.cloneNode(true) as SVGSVGElement
      }
      continue
    }
    const entry = getCompiledIcon(name)
    if (entry) {
      toParseIndices.push(i)
      toParseHtml.push(entry.svgHtml)
    }
  }

  if (toParseHtml.length > 0) {
    const container = getParseContainer()
    container.innerHTML = toParseHtml.join('')
    for (let j = 0; j < toParseIndices.length; j++) {
      const idx = toParseIndices[j]
      const svg = container.firstElementChild as SVGSVGElement | null
      if (!svg)
        break
      // Detaching moves it out of `container`, so `container.firstElementChild` advances to next
      svg.remove()
      nodePool.set(names[idx], svg)
      mountedNodes.add(svg)
      result[idx] = svg
    }
  }

  return result
}

export function releaseIconSvg(name: string, svg: SVGSVGElement | null | undefined) {
  if (!svg)
    return
  mountedNodes.delete(svg)
  if (!nodePool.has(name))
    nodePool.set(name, svg)
}

/**
 * Synchronously returns the aspect ratio (width / height) for an icon if known, defaulting to 1.
 */
export function getIconRatio(name: string): number {
  const cachedRatio = ratioCache.get(name)
  if (cachedRatio !== undefined)
    return cachedRatio
  const compiled = compiledCache.get(name)
  if (compiled)
    return compiled.ratio
  const data = resolveIconData(name)
  if (!data)
    return 1
  const width = data.width ?? 16
  const height = data.height ?? 16
  const ratio = width === height
    ? 1
    : Math.round((width / height) * 10000) / 10000
  ratioCache.set(name, ratio)
  return ratio
}

function flushBatch() {
  batchScheduled = false
  if (pendingBatch.size === 0)
    return
  const names = Array.from(pendingBatch)
  pendingBatch.clear()

  loadIcons(names, (loaded) => {
    for (const item of loaded) {
      const fullId = `${item.prefix}:${item.name}`
      const cbs = subscribers.get(fullId)
      if (!cbs || cbs.size === 0)
        continue
      const compiled = getCompiledIcon(fullId)
      if (!compiled)
        continue
      subscribers.delete(fullId)
      for (const cb of cbs)
        cb(compiled)
    }
  })
}

/**
 * Requests an icon to be loaded via a microtask-batched `loadIcons()` call.
 * Returns a cancel function to unsubscribe if the element unmounts before load completes.
 */
export function requestIconLoad(name: string, cb: IconCallback): () => void {
  const sync = getCompiledIcon(name)
  if (sync) {
    cb(sync)
    return () => {}
  }

  let set = subscribers.get(name)
  if (!set) {
    set = new Set()
    subscribers.set(name, set)
  }
  set.add(cb)
  pendingBatch.add(name)

  if (!batchScheduled) {
    batchScheduled = true
    queueMicrotask(flushBatch)
  }

  return () => {
    const current = subscribers.get(name)
    if (!current)
      return
    current.delete(cb)
    if (current.size === 0) {
      subscribers.delete(name)
      pendingBatch.delete(name)
    }
  }
}

/**
 * Hydrates any pending subscribers whose icon data has become available locally
 * (for example after `addCollection()` finishes loading a cached/downloaded set).
 */
export function flushLoadedSubscribers() {
  if (subscribers.size === 0)
    return
  for (const [name, cbs] of Array.from(subscribers.entries())) {
    const compiled = getCompiledIcon(name)
    if (!compiled)
      continue
    subscribers.delete(name)
    pendingBatch.delete(name)
    for (const cb of cbs)
      cb(compiled)
  }
}

export function mountIconIntoSlot(slot: HTMLElement, name: string, svg: SVGSVGElement, ratio: number) {
  slot.classList.remove('ic-pending')
  if (ratio !== 1)
    slot.style.setProperty('--icon-ratio', String(ratio))
  else
    slot.style.removeProperty('--icon-ratio')
  const existing = slot.firstElementChild
  if (existing !== svg) {
    if (existing)
      existing.replaceWith(svg)
    else
      slot.appendChild(svg)
  }
}
