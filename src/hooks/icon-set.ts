import type { ComputedRef, InjectionKey, Ref } from 'vue'
import type { CollectionListType } from '../sekiso/behavior/collection'
import type { SearchMatchDetail, SearchResultGroup } from '../utils/search-groups'
import type { SketchSearchResult } from '../utils/sketch-groups'

export interface SketchWrapSpacer {
  width: number
  height: number
}

/** What the outlets of the icon set's page read from the page. */
export interface IconSetContext {
  icons: Readonly<Ref<string[]>>
  /** Collection icons filtered by category/variant, before text search or sketch matching. */
  iconSource: Readonly<Ref<string[]>>
  /** Grouped search/drawing results by score tier (`>90%`, `>75%`, `>50%`, `>30%`), or `null` when browsing ungrouped. */
  searchGroups: Readonly<Ref<readonly SearchResultGroup[] | null>>
  /** Per-icon detailed score breakdown (text, drawing, matched terms) for active search/drawing. */
  searchScores: Readonly<Ref<ReadonlyMap<string, SearchMatchDetail> | null>>
  /** Optional allowlist of icon IDs for sketch matching when text/category/variant filters are active. */
  sketchFilterIds: Readonly<Ref<ReadonlySet<string> | undefined>>
  /** True when a non-empty text search query is active. */
  hasTextSearch: Readonly<Ref<boolean>>
  max: Ref<number>
  namespace: ComputedRef<string>
  search: Ref<string>
  current: Readonly<Ref<string>>
  collectionId: ComputedRef<string>
  collectionCategories: ComputedRef<Record<string, string[]> | undefined>
  viewMode: ComputedRef<CollectionListType>
  graphSearchOnly: Ref<boolean>
  detailDocked: ComputedRef<boolean>
  sketchMatches: Ref<SketchSearchResult | null>
  sketchQuery: Ref<string>
  sketchWrap: Ref<SketchWrapSpacer>
  canWrapIcons: ComputedRef<boolean>
  select: (icon: string, event?: MouseEvent) => void
  selectIcon: (icon: string) => void
  loadMore: (step?: number) => void
}

export const IconSetKey: InjectionKey<IconSetContext> = Symbol('icon-set')

/** What the outlet of the bag's icons reads from the bag. */
export const BagSelectKey: InjectionKey<(icon: string, event?: MouseEvent) => void> = Symbol('bag-select')

/** What the similar-icons outlet reads from the icon detail sheet. */
export const DetailSelectKey: InjectionKey<(icon: string) => void> = Symbol('detail-select')
