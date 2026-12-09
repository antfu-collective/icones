import type { ComputedRef, InjectionKey, Ref } from 'vue'
import type { SearchScope } from '../sekiso/behavior/collection'

export interface SketchWrapSpacer {
  width: number
  height: number
}

/** What the outlets of the icon set's page read from the page. */
export interface IconSetContext {
  icons: Readonly<Ref<string[]>>
  max: Ref<number>
  namespace: ComputedRef<string>
  search: Ref<string>
  categories: Ref<string[]>
  searchScope: Ref<SearchScope>
  current: Readonly<Ref<string>>
  collectionId: ComputedRef<string>
  sketchMatches: Ref<string[] | null>
  sketchQuery: Ref<string>
  sketchWrap: Ref<SketchWrapSpacer>
  canWrapIcons: ComputedRef<boolean>
  select: (icon: string, event?: MouseEvent) => void
  loadMore: (step?: number) => void
}

export const IconSetKey: InjectionKey<IconSetContext> = Symbol('icon-set')

/** What the outlet of the bag's icons reads from the bag. */
export const BagSelectKey: InjectionKey<(icon: string, event?: MouseEvent) => void> = Symbol('bag-select')

/** What the similar-icons outlet reads from the icon detail sheet. */
export const DetailSelectKey: InjectionKey<(icon: string) => void> = Symbol('detail-select')
