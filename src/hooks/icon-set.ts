import type { ComputedRef, InjectionKey, Ref } from 'vue'
import type { CollectionListType } from '../sekiso/behavior/collection'

export interface SketchWrapSpacer {
  width: number
  height: number
}

/** What the outlets of the icon set's page read from the page. */
export interface IconSetContext {
  icons: Readonly<Ref<string[]>>
  /** Collection icons filtered by category/variant, before text search or sketch matching. */
  iconSource: Readonly<Ref<string[]>>
  max: Ref<number>
  namespace: ComputedRef<string>
  search: Ref<string>
  current: Readonly<Ref<string>>
  collectionId: ComputedRef<string>
  collectionCategories: ComputedRef<Record<string, string[]> | undefined>
  viewMode: ComputedRef<CollectionListType>
  graphArmed: ComputedRef<boolean>
  graphFocus: Ref<string>
  graphSearchOnly: Ref<boolean>
  detailDocked: ComputedRef<boolean>
  sketchMatches: Ref<string[] | null>
  sketchQuery: Ref<string>
  sketchWrap: Ref<SketchWrapSpacer>
  canWrapIcons: ComputedRef<boolean>
  select: (icon: string, event?: MouseEvent) => void
  inspectIcon: (icon: string) => void
  focusGraphIcon: (icon: string, options?: { inspect?: boolean, transition?: boolean }) => void
  exitGraphFocus: (options?: { iconId?: string, disableMode?: boolean }) => void
  loadMore: (step?: number) => void
}

export const IconSetKey: InjectionKey<IconSetContext> = Symbol('icon-set')

/** What the outlet of the bag's icons reads from the bag. */
export const BagSelectKey: InjectionKey<(icon: string, event?: MouseEvent) => void> = Symbol('bag-select')

/** What the similar-icons outlet reads from the icon detail sheet. */
export const DetailSelectKey: InjectionKey<(icon: string) => void> = Symbol('detail-select')
