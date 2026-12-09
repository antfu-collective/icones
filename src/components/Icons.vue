<script setup lang="ts">
import type { PropType } from 'vue'
import { getSearchHighlightHTML } from '../hooks'

const props = defineProps({
  icons: {
    type: Array as PropType<string[]>,
    default: () => [],
  },
  selected: {
    type: Array as PropType<string[]>,
    default: () => [],
  },
  size: {
    type: String,
    default: '2xl',
  },
  spacing: {
    type: String,
    default: 'm-2',
  },
  search: {
    type: String,
    default: '',
  },
  display: {
    type: String,
    default: 'grid',
  },
  namespace: {
    type: String,
    default: '',
  },
  colorClass: {
    type: String,
    default: 'text-[var(--k-icon)]',
  },
  tooltip: {
    type: Boolean,
    default: true,
  },
  /**
   * Render the icons as buttons. Turn off for decorative previews.
   */
  interactive: {
    type: Boolean,
    default: true,
  },
  /**
   * Clicking an icon toggles it in `selected`. Exposes the state with `aria-pressed`.
   */
  toggle: {
    type: Boolean,
    default: false,
  },
  /**
   * Full icon id (`prefix:name`) currently selected in the icon detail dialog.
   */
  current: {
    type: String,
    default: '',
  },
  /**
   * Icon names (without namespace) visually related to the currently hovered or selected icon.
   */
  related: {
    type: Array as PropType<string[]>,
    default: () => [],
  },
  /**
   * Optional top-right float cutout so icons wrap around an expanded drawing canvas without overlapping.
   */
  wrapSpacer: {
    type: Object as PropType<{ width: number, height: number }>,
    default: undefined,
  },
})
const emit = defineEmits<{
  (event: 'select', id: string, mouseEvent: MouseEvent): void
  (event: 'hover', id: string | null): void
}>()

const hasWrapSpacer = computed(() => Boolean(props.wrapSpacer && props.wrapSpacer.width > 0 && props.wrapSpacer.height > 0))
const selectedSet = computed(() => new Set(props.selected))
const relatedSet = computed(() => new Set(props.related))

function getItem(e: Event) {
  return (e.target as HTMLElement).closest<HTMLElement>('[data-icon]')
}

function onClick(e: MouseEvent) {
  const item = getItem(e)
  if (item)
    emit('select', props.namespace + item.dataset.icon, e)
}

function onPointerOver(e: PointerEvent) {
  if (e.pointerType === 'touch')
    return
  const item = getItem(e)
  if (!item) {
    emit('hover', null)
    return
  }
  emit('hover', item.dataset.icon!)
}

function clearHover() {
  emit('hover', null)
}

useEventListener('scroll', clearHover, { capture: true, passive: true })
</script>

<template>
  <div
    :role="interactive ? 'group' : undefined"
    :aria-label="interactive ? 'Icons' : undefined"
    :aria-hidden="interactive ? undefined : 'true'"
    class="non-dragging select-none"
    :class="[
      hasWrapSpacer ? 'block text-center' : 'flex flex-wrap justify-center',
      `text-${size} ${colorClass}`,
    ]"
    @click="onClick"
    @pointerover="onPointerOver"
    @pointerleave="clearHover"
  >
    <div
      v-if="hasWrapSpacer"
      aria-hidden="true"
      class="float-right pointer-events-none"
      :style="{ width: `${wrapSpacer!.width}px`, height: `${wrapSpacer!.height}px` }"
    />
    <component
      :is="interactive ? 'button' : 'div'"
      v-for="icon of icons" :key="icon"
      :type="interactive ? 'button' : undefined"
      class="non-dragging icons-item relative"
      :class="[
        hasWrapSpacer ? 'inline-flex align-middle' : '',
        spacing,
        selectedSet.has(namespace + icon) ? 'active' : '',
        current !== '' && current === namespace + icon ? 'current' : '',
        relatedSet.has(icon) ? 'related' : '',
      ]"
      :data-icon="icon"
      :data-tooltip="tooltip && display !== 'list' ? icon : undefined"
      :aria-label="interactive ? namespace + icon : undefined"
      :aria-pressed="interactive && toggle ? selectedSet.has(namespace + icon) : undefined"
    >
      <div v-if="display === 'list'" class="icon-border flex gap-1">
        <Icon
          class="non-dragging leading-none"
          :icon="namespace + icon"
        />
        <span
          class="text-sm px-1 m-auto"
          v-html="getSearchHighlightHTML(icon, search)"
        />
      </div>
      <Icon
        v-else
        class="non-dragging leading-none icon-border h-1em"
        :icon="namespace + icon"
      />
    </component>
  </div>
</template>

<style>
.icons-item {
  transition: color 0.15s;
}

.icons-item:hover,
.icons-item.active,
.icons-item.current {
  color: var(--k-accent);
}

.icons-item.related:not(:hover):not(.active):not(.current) {
  color: color-mix(in oklch, var(--k-accent) 60%, var(--k-icon));
  color: oklch(from var(--k-accent) l calc(c * 0.78) calc(h + 48));
}

.icon-border {
  position: relative;
}

.icons-item.active .icon-border::after,
.icons-item.current .icon-border::after {
  content: '';
  position: absolute;
  inset: -3px;
  border-radius: 4px;
  background: var(--k-accent);
  opacity: 0.1;
}

.icons-item:hover .icon-border::before,
.icons-item.current .icon-border::before {
  content: '';
  position: absolute;
  inset: -4px;
  border-radius: 4px;
  border: 1px solid var(--k-accent);
  opacity: 0.4;
}

.icons-item.current .icon-border::before {
  opacity: 0.65;
}

.icons-item.related:not(:hover):not(.current) .icon-border::before {
  content: '';
  position: absolute;
  inset: -4px;
  border-radius: 4px;
  border: 1px dashed currentColor;
  opacity: 0.55;
}
</style>
