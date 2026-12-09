export function cleanupQuery(query: Record<string, string | undefined | null | (string | null)[]>) {
  for (const key of Object.keys(query)) {
    const value = query[key]
    if (!value || (Array.isArray(value) && value.length === 0))
      delete query[key]
  }
  return query
}

export function parseQueryList(value: string | null | undefined | (string | null)[]): string[] {
  if (!value)
    return []
  const raw = Array.isArray(value)
    ? value
    : [value]
  const seen = new Set<string>()
  const result: string[] = []
  for (const entry of raw) {
    if (!entry)
      continue
    for (const part of entry.split(',')) {
      const item = part.trim()
      if (item && !seen.has(item)) {
        seen.add(item)
        result.push(item)
      }
    }
  }
  return result
}

export function serializeQueryList(values: readonly string[]): string {
  const seen = new Set<string>()
  const result: string[] = []
  for (const value of values) {
    const item = value.trim()
    if (item && !seen.has(item)) {
      seen.add(item)
      result.push(item)
    }
  }
  return result.join(',')
}
