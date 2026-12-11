import type { Prediction } from 'gpu-icons-search'
import type { Ref } from 'vue'
import type { CollectionMeta } from '../data'
import type { RankedIconMatch, RankTerm } from '../utils/rank'
import type { GroupedSearchResults, SearchMatchDetail, SearchResultGroup } from '../utils/search-groups'
import type { SketchSearchResult } from '../utils/sketch-groups'
import { asyncExtendedMatch, AsyncFzf } from 'fzf'
import { computed, markRaw, shallowRef, watch } from 'vue'
import { specialTabs } from '../data'
import { arrayIntersection, arrayUnion, filterCollectionIcons } from '../utils/filters'
import { predictWords } from '../utils/predict'
import { cleanupQuery, parseQueryList, serializeQueryList } from '../utils/query'
import { rankIconsDetailed, scoreExtendedQuery } from '../utils/rank'
import {
  combineSearchAndSketchScores,
  extractHighlightTerms,
  groupScoredMatches,
  splitHighlightSegments,
} from '../utils/search-groups'

export { arrayIntersection, arrayUnion, filterCollectionIcons }
export type { GroupedSearchResults, SearchMatchDetail, SearchResultGroup, SketchSearchResult }

export function useSearch(collection: Ref<CollectionMeta | null>) {
  const route = useRoute()
  const router = useRouter()

  const categories = computed({
    get() {
      return parseQueryList(route.query.category)
    },
    set(value: string[]) {
      router.replace({
        query: cleanupQuery({
          ...route.query,
          category: serializeQueryList(value),
        }),
      })
    },
  })
  const variants = computed({
    get() {
      return parseQueryList(route.query.variant)
    },
    set(value: string[]) {
      router.replace({
        query: cleanupQuery({
          ...route.query,
          variant: serializeQueryList(value),
        }),
      })
    },
  })
  const search = computed({
    get() {
      return route.query.s as string || ''
    },
    set(value: string) {
      router.replace({
        query: cleanupQuery({ ...route.query, s: value }),
      })
    },
  })

  const isAll = computed(() => collection.value && specialTabs.includes(collection.value.id))
  const searchParts = computed(() => search.value.trim().toLowerCase().split(' ').filter(Boolean))

  // Matching any character used in extended match
  // https://github.com/junegunn/fzf#search-syntax
  const useExtendedMatch = computed(() => /[ '^$!]/.test(search.value))

  const iconSource = computed(() => {
    if (!collection.value)
      return []

    return filterCollectionIcons(collection.value, categories.value, variants.value)
  })

  const fzf = computed(() => {
    return markRaw(new AsyncFzf(iconSource.value, {
      casing: 'case-insensitive',
      match: asyncExtendedMatch,
    }))
  })

  const fzfFast = computed(() => {
    return markRaw(new AsyncFzf(iconSource.value, {
      casing: 'case-insensitive',
      // v1 is faster
      // https://fzf.netlify.app/docs/latest#async-finder-considering-other-options-first
      fuzzy: 'v1',
    }))
  })

  const textResults = shallowRef<RankedIconMatch[] | null>(null)
  const sketchMatches = shallowRef<SketchSearchResult | null>(null)
  let controller: AbortController | undefined

  const hasFilterScope = computed(() => Boolean(
    categories.value.length
    || variants.value.length
    || collection.value?.id === 'recent',
  ))

  const iconSourceSet = computed(() => hasFilterScope.value
    ? new Set(iconSource.value)
    : null)

  const sketchFilterIds = computed<ReadonlySet<string> | undefined>(() => {
    if (textResults.value !== null)
      return new Set(textResults.value.map(m => m.id))
    return iconSourceSet.value ?? undefined
  })

  const groupedResults = computed<GroupedSearchResults | null>(() => {
    const text = textResults.value
    const sketch = sketchMatches.value
    if (!text && !sketch)
      return null

    if (text && !sketch) {
      return groupScoredMatches(
        text.map((m): [string, SearchMatchDetail] => [
          m.id,
          {
            score: m.score,
            textScore: m.score,
            matchedTerms: m.matchedTerms,
            predictedFrom: m.predictedFrom,
          },
        ]),
        { presorted: true },
      )
    }

    if (!text && sketch) {
      const allowed = iconSourceSet.value
      const filtered = allowed
        ? sketch.matches.filter(m => allowed.has(m.id))
        : sketch.matches
      return groupScoredMatches(
        filtered.map((m): [string, SearchMatchDetail] => [
          m.id,
          {
            score: m.score,
            sketchScore: m.score,
          },
        ]),
        {
          groupTotals: allowed ? undefined : sketch.groupTotals,
          presorted: true,
        },
      )
    }

    // Both text search and drawing search are active: intersect and combine scores
    const textById = new Map<string, RankedIconMatch>()
    for (let i = 0; i < text!.length; i++)
      textById.set(text![i].id, text![i])

    const combined: [string, SearchMatchDetail][] = []
    for (let i = 0; i < sketch!.matches.length; i++) {
      const s = sketch!.matches[i]
      const t = textById.get(s.id)
      if (!t)
        continue
      combined.push([
        s.id,
        {
          score: combineSearchAndSketchScores(t.score, s.score),
          textScore: t.score,
          sketchScore: s.score,
          matchedTerms: t.matchedTerms,
          predictedFrom: t.predictedFrom,
        },
      ])
    }

    return groupScoredMatches(combined, { presorted: false })
  })

  const searchGroups = computed<readonly SearchResultGroup[] | null>(() => groupedResults.value?.groups ?? null)
  const searchScores = computed<ReadonlyMap<string, SearchMatchDetail> | null>(() => groupedResults.value?.scores ?? null)

  const icons = computed(() => {
    if (groupedResults.value)
      return groupedResults.value.icons
    return iconSource.value
  })

  function filterAll(pattern: string) {
    const source = iconSource.value
    const result: string[] = []
    for (let i = 0; i < source.length; i++) {
      const item = source[i]
      if (item.includes(pattern))
        result.push(item)
    }
    return result
  }

  async function find(pattern: string, extended: boolean) {
    const finder = extended ? fzf : fzfFast
    const result = await finder.value.find(pattern)
    return result.map(i => i.item)
  }

  async function runSearch() {
    controller?.abort()
    controller = new AbortController()
    const signal = controller.signal

    const parts = searchParts.value
    if (!parts.length) {
      textResults.value = null
      return
    }

    const extended = useExtendedMatch.value
    const plain = isAll.value && !extended
    const typed = parts.join(' ')

    try {
      const results = plain
        ? filterAll(typed)
        : await find(typed, extended)
      if (signal.aborted)
        return

      // The user writes fzf syntax, keep the query as typed while scoring matches cleanly
      if (/['^$!|]/.test(typed)) {
        const scored: RankedIconMatch[] = results.map((id) => {
          const { score, matchedTerms } = scoreExtendedQuery(id, typed)
          return { id, score, matchedTerms }
        })
        scored.sort((a, b) => b.score - a.score)
        textResults.value = scored
        return
      }

      const matches: [RankTerm, string[]][] = [
        [
          { parts, weight: 1 },
          results,
        ],
      ]
      textResults.value = rankIconsDetailed(matches)

      // Rank the matches of the predicted words together with the matches of the typed text.
      // A close match of a predicted word comes before a loose match of the typed text.
      const predictions = await predictWords(typed, signal)
      for (const prediction of predictions) {
        const index = parts.indexOf(prediction.from)
        const predictedParts = index < 0
          ? [prediction.word]
          : parts.map((part, i) => i === index
              ? prediction.word
              : part)
        const pattern = plain
          ? predictedParts.join(' ')
          // The quote makes fzf match the word exactly
          : predictedParts.map(part => part === prediction.word
              ? `'${part}`
              : part).join(' ')
        const found = plain
          ? filterAll(pattern)
          : await find(pattern, true)
        if (signal.aborted)
          return
        matches.push([
          {
            parts: predictedParts,
            weight: predictionWeight(prediction),
            predictedFrom: {
              from: prediction.from,
              word: prediction.word,
              kind: prediction.kind,
            },
          },
          found,
        ])
      }
      if (predictions.length)
        textResults.value = rankIconsDetailed(matches)
    }
    catch {
      // The search is canceled
    }
  }

  let debounceTimer: ReturnType<typeof setTimeout> | undefined

  function cancelDebouncedSearch() {
    if (debounceTimer !== undefined) {
      clearTimeout(debounceTimer)
      debounceTimer = undefined
    }
  }

  function scheduleSearch() {
    cancelDebouncedSearch()
    debounceTimer = setTimeout(() => {
      debounceTimer = undefined
      void runSearch()
    }, 200)
  }

  watch([
    categories,
    variants,
    collection,
  ], () => {
    cancelDebouncedSearch()
    void runSearch()
  })

  watch(search, (value) => {
    if (!value || !searchParts.value.length) {
      cancelDebouncedSearch()
      controller?.abort()
      textResults.value = null
      return
    }

    // Show the plain matches at once, the predictions follow after the debounce
    if (isAll.value && !useExtendedMatch.value) {
      const parts = searchParts.value
      textResults.value = rankIconsDetailed([
        [
          { parts, weight: 1 },
          filterAll(parts.join(' ')),
        ],
      ])
    }

    scheduleSearch()
  }, { immediate: true })

  return {
    collection,
    search,
    categories,
    variants,
    iconSource,
    icons,
    searchGroups,
    searchScores,
    sketchMatches,
    sketchFilterIds,
    hasTextSearch: computed(() => searchParts.value.length > 0),
  }
}

/**
 * A predicted word weighs less than the typed text, and a related word less than a correction.
 */
function predictionWeight(prediction: Prediction) {
  return (prediction.kind === 'related'
    ? 0.6
    : 0.7) + prediction.score * 0.3
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

// @unocss-include
export function getSearchHighlightHTML(
  text: string,
  search: string,
  baseClass = 'color-fade',
  activeClass = 'text-primary',
  terms?: readonly string[],
) {
  const effectiveTerms = terms?.length
    ? terms
    : extractHighlightTerms(search)
  const segments = splitHighlightSegments(text, effectiveTerms)
  const inner = segments
    .map(seg => seg.match
      ? `<b class="${activeClass}">${escapeHtml(seg.text)}</b>`
      : escapeHtml(seg.text))
    .join('')
  return `<span class="${baseClass}">${inner}</span>`
}
