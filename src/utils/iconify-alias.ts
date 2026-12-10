import type { IconifyJSONLike, IconSvgInput } from 'sketch-svg-match'

export interface ResolvedIconifyIcon {
  /** Resolved canonical icon name inside `set.icons`. */
  canonicalName: string
  /** Icon SVG input ready for rasterization/matching. */
  icon: IconSvgInput
  /** Whether any alias in the chain applied a flip or rotation transform. */
  hasTransform: boolean
  /** Horizontal flip from alias chain. */
  hFlip: boolean
  /** Vertical flip from alias chain. */
  vFlip: boolean
  /** Clockwise 90-degree rotation steps (0..3) from alias chain. */
  rotate: number
}

/**
 * Resolve an icon name (including alias chains and alias transforms) from an IconifyJSON icon set.
 */
export function resolveIconifyIcon(
  set: IconifyJSONLike,
  name: string,
  options: { includePrefix?: boolean } = {},
): ResolvedIconifyIcon | null {
  let resolvedName = name
  let hFlip = false
  let vFlip = false
  let rotate = 0
  const seen = new Set<string>()

  while (!set.icons[resolvedName] && set.aliases?.[resolvedName] && !seen.has(resolvedName)) {
    seen.add(resolvedName)
    const alias = set.aliases[resolvedName]
    if (alias.hFlip)
      hFlip = !hFlip
    if (alias.vFlip)
      vFlip = !vFlip
    if (alias.rotate)
      rotate = (rotate + alias.rotate) % 4
    resolvedName = alias.parent
  }

  const entry = set.icons[resolvedName]
  if (!entry)
    return null

  const defaultHeight = set.height ?? set.width ?? 16
  const defaultWidth = set.width ?? defaultHeight
  const normalizedRotate = ((rotate % 4) + 4) % 4
  const includePrefix = options.includePrefix ?? true
  return {
    canonicalName: resolvedName,
    icon: {
      id: includePrefix
        ? `${set.prefix}:${name}`
        : name,
      body: entry.body,
      width: entry.width ?? defaultWidth,
      height: entry.height ?? defaultHeight,
      left: entry.left ?? set.left ?? 0,
      top: entry.top ?? set.top ?? 0,
    },
    hasTransform: hFlip || vFlip || normalizedRotate !== 0,
    hFlip,
    vFlip,
    rotate: normalizedRotate,
  }
}
