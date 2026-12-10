const DASH = 45 // '-'

/**
 * A list of query words, with a weight from 0 to 1.
 * The typed query has the weight 1, the predicted queries have less.
 */
export interface RankTerm {
  parts: string[]
  weight: number
  /** Present when this term came from a predicted synonym or spelling correction. */
  predictedFrom?: {
    from: string
    word: string
    kind: 'related' | 'correction' | 'completion'
  }
}

export interface RankedIconMatch {
  id: string
  score: number
  /** Normalized query words that produced the winning score for this icon. */
  matchedTerms: readonly string[]
  predictedFrom?: {
    from: string
    word: string
    kind: 'related' | 'correction' | 'completion'
  }
}

/**
 * Score how close an icon name is to the query words, from 0 to 1.
 * The name can have a `prefix:`, it is ignored. The query words must be lower case, without `-`.
 *
 * - A word equal to a query word is the best match, then a word that starts with it,
 *   then a word that contains it. A name that matches only fuzzily has a low score.
 * - Each name word that no query word matches lowers the score,
 *   so `search` comes before `text-search`, which comes before `clipboard-text-search-outline`.
 * - A match on the first word is a bit better, so `search-web` comes before `web-search`.
 */
export function scoreName(name: string, parts: string[]): number {
  const start = name.indexOf(':') + 1
  let words = 1
  for (let i = start; i < name.length; i++) {
    if (name.charCodeAt(i) === DASH)
      words++
  }

  let total = 0
  let first = false
  // The bits of the name words that a query word matches
  let matched = 0
  let count = 0
  for (const part of parts) {
    let best = 0
    let bestPosition = -1
    let position = name.indexOf(part, start)
    while (position >= 0) {
      const end = position + part.length
      const atStart = position === start || name.charCodeAt(position - 1) === DASH
      const atEnd = end === name.length || name.charCodeAt(end) === DASH
      const quality = atStart
        ? atEnd ? 1 : 0.7
        : 0.3
      if (quality > best) {
        best = quality
        bestPosition = position
        if (best === 1)
          break
      }
      position = name.indexOf(part, position + 1)
    }
    if (bestPosition < 0) {
      // The match is fuzzy
      total += 0.1
      continue
    }
    total += best
    if (bestPosition === start)
      first = true
    let word = 0
    for (let i = start; i < bestPosition; i++) {
      if (name.charCodeAt(i) === DASH)
        word++
    }
    const bit = 1 << (word % 31)
    if (!(matched & bit)) {
      matched |= bit
      count++
    }
  }

  const extra = words - count
  return total / parts.length / (1 + extra * 0.5) * (first ? 1 : 0.95)
}

/**
 * Sort the icons by their best score over the terms, highest first, preserving
 * per-icon score and winning term metadata.
 * `matches` holds, for each term, the icons that the term found.
 * The first term is the typed text, it can find many icons, the others should find fewer.
 * An icon that has the same score as another keeps its order.
 */
export function rankIconsDetailed(matches: [RankTerm, string[]][]): RankedIconMatch[] {
  if (!matches.length)
    return []

  const [[term, icons], ...others] = matches.map(([term, icons]): [RankTerm, string[]] => [
    {
      ...term,
      parts: term.parts.flatMap(part => part.split('-')).filter(Boolean),
    },
    icons,
  ])

  interface BestEntry {
    score: number
    matchedTerms: readonly string[]
    predictedFrom?: RankTerm['predictedFrom']
  }

  // Score the icons of the other terms first, to look them up quickly in a small map
  const otherScores = new Map<string, BestEntry>()
  for (const [other, found] of others) {
    if (!other.parts.length)
      continue
    for (const icon of found) {
      const score = other.weight * scoreName(icon, other.parts)
      const prev = otherScores.get(icon)
      if (!prev || score > prev.score) {
        otherScores.set(icon, {
          score,
          matchedTerms: other.parts,
          predictedFrom: other.predictedFrom,
        })
      }
    }
  }

  // The scores have few distinct values, group the icons by score instead of sorting them all
  const groups = new Map<number, RankedIconMatch[]>()
  function add(entry: RankedIconMatch) {
    const group = groups.get(entry.score)
    if (group)
      group.push(entry)
    else
      groups.set(entry.score, [entry])
  }
  for (const icon of icons) {
    let score = term.parts.length
      ? term.weight * scoreName(icon, term.parts)
      : term.weight
    let matchedTerms: readonly string[] = term.parts
    let predictedFrom = term.predictedFrom
    const other = otherScores.get(icon)
    if (other !== undefined) {
      if (other.score > score) {
        score = other.score
        matchedTerms = other.matchedTerms
        predictedFrom = other.predictedFrom
      }
      otherScores.delete(icon)
    }
    add({
      id: icon,
      score,
      matchedTerms,
      predictedFrom,
    })
  }
  for (const [icon, other] of otherScores) {
    add({
      id: icon,
      score: other.score,
      matchedTerms: other.matchedTerms,
      predictedFrom: other.predictedFrom,
    })
  }

  const scores = Array.from(groups.keys()).sort((a, b) => b - a)
  const result: RankedIconMatch[] = []
  for (let i = 0; i < scores.length; i++) {
    const bucket = groups.get(scores[i])!
    for (let j = 0; j < bucket.length; j++)
      result.push(bucket[j])
  }
  return result
}

/**
 * Score an icon name against an fzf extended-syntax query (e.g. `^mdi: arrow`, `'home`, `!outline`, `home | star`).
 * Strips syntax operators and ignores negated terms; pure prefix/negation filters score 1.
 */
export function scoreExtendedQuery(icon: string, query: string): { score: number, matchedTerms: string[] } {
  const alternatives = query
    .toLowerCase()
    .split('|')
    .map(alt => alt.trim())
    .filter(Boolean)

  if (!alternatives.length)
    return { score: 1, matchedTerms: [] }

  let bestScore = -1
  let bestTerms: string[] = []
  let hadFilterOnlyAlt = false

  for (const alt of alternatives) {
    const tokens = alt.split(/\s+/).filter(Boolean)
    const positiveParts: string[] = []
    let hasPrefixOrNegation = false

    for (const raw of tokens) {
      if (raw.startsWith('!')) {
        hasPrefixOrNegation = true
        continue
      }
      let cleaned = raw.replace(/^['^]+/, '').replace(/\$+$/, '')
      if (!cleaned)
        continue
      const colon = cleaned.indexOf(':')
      if (colon >= 0) {
        hasPrefixOrNegation = true
        cleaned = cleaned.slice(colon + 1)
      }
      if (!cleaned)
        continue
      for (const piece of cleaned.split('-')) {
        if (piece)
          positiveParts.push(piece)
      }
    }

    if (!positiveParts.length) {
      if (hasPrefixOrNegation)
        hadFilterOnlyAlt = true
      continue
    }

    const score = scoreName(icon, positiveParts)
    if (score > bestScore) {
      bestScore = score
      bestTerms = positiveParts
    }
  }

  if (bestScore >= 0)
    return { score: bestScore, matchedTerms: bestTerms }
  if (hadFilterOnlyAlt)
    return { score: 1, matchedTerms: [] }
  return { score: 0, matchedTerms: [] }
}

/**
 * Sort the icons by their best score over the terms, highest first.
 * `matches` holds, for each term, the icons that the term found.
 * The first term is the typed text, it can find many icons, the others should find fewer.
 * An icon that has the same score as another keeps its order.
 */
export function rankIcons(matches: [RankTerm, string[]][]): string[] {
  return rankIconsDetailed(matches).map(m => m.id)
}
