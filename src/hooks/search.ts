import type { Prediction } from 'gpu-icons-search'
import type { Ref } from 'vue'
import type { CollectionMeta } from '../data'
import type { RankTerm } from '../utils/rank'
import { asyncExtendedMatch, AsyncFzf } from 'fzf'
import { computed, markRaw, shallowRef, watch } from 'vue'
import { specialTabs } from '../data'
import { arrayIntersection, arrayUnion, filterCollectionIcons } from '../utils/filters'
import { predictWords } from '../utils/predict'
import { cleanupQuery, parseQueryList, serializeQueryList } from '../utils/query'
import { rankIcons } from '../utils/rank'

export { arrayIntersection, arrayUnion, filterCollectionIcons }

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

  const textIcons = shallowRef<string[]>([])
  const textIconSet = computed(() => new Set(textIcons.value))
  const sketchMatches = shallowRef<string[] | null>(null)
  let controller: AbortController | undefined

  const icons = computed(() => {
    const sketch = sketchMatches.value
    if (!sketch)
      return textIcons.value
    if (!search.value && !categories.value.length && !variants.value.length && collection.value?.id !== 'recent')
      return sketch
    const allowed = textIconSet.value
    return sketch.filter(id => allowed.has(id))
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
      textIcons.value = iconSource.value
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

      // The user writes fzf syntax, keep the query as typed
      if (/['^$!|]/.test(typed)) {
        textIcons.value = results
        return
      }

      const matches: [RankTerm, string[]][] = [
        [
          { parts, weight: 1 },
          results,
        ],
      ]
      textIcons.value = rankIcons(matches)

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
          },
          found,
        ])
      }
      if (predictions.length)
        textIcons.value = rankIcons(matches)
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
    if (!value) {
      cancelDebouncedSearch()
      controller?.abort()
      textIcons.value = iconSource.value
      return
    }

    // Show the plain matches at once, the predictions follow after the debounce
    if (isAll.value && !useExtendedMatch.value) {
      const parts = searchParts.value
      textIcons.value = rankIcons([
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
    sketchMatches,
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

// @unocss-include
export function getSearchHighlightHTML(
  text: string,
  search: string,
  baseClass = 'color-fade',
  activeClass = 'text-primary',
) {
  const start = text.indexOf(search || '')

  if (!search || start < 0)
    return `<span class="${baseClass}">${text}</span>`

  const end = start + search.length
  return `<span class="${baseClass}">${text.slice(0, start)}<b class="${activeClass}">${text.slice(start, end)}</b>${text.slice(end)}</span>`
}
