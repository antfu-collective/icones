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
   * Icon names (without namespace) visually related to the currently hovered icon.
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
  (event: 'select', id: string): void
  (event: 'hover', id: string | null): void
}>()

const hasWrapSpacer = computed(() => Boolean(props.wrapSpacer && props.wrapSpacer.width > 0 && props.wrapSpacer.height > 0))
const selectedSet = computed(() => new Set(props.selected))
const relatedSet = computed(() => new Set(props.related))

// One shared tooltip for the whole list, instead of one popper per icon
const hovered = ref<{ name: string, x: number, y: number } | null>(null)

function getItem(e: Event) {
  return (e.target as HTMLElement).closest<HTMLElement>('[data-icon]')
}

function onClick(e: MouseEvent) {
  const item = getItem(e)
  if (item)
    emit('select', props.namespace + item.dataset.icon)
}

function onPointerOver(e: PointerEvent) {
  if (e.pointerType === 'touch')
    return
  const item = getItem(e)
  if (!item) {
    hovered.value = null
    emit('hover', null)
    return
  }
  const name = item.dataset.icon!
  emit('hover', name)
  if (!props.tooltip || props.display === 'list')
    return
  if (hovered.value?.name === name)
    return
  const rect = item.getBoundingClientRect()
  hovered.value = { name, x: rect.left + rect.width / 2, y: rect.bottom }
}

function hideTooltip() {
  hovered.value = null
  emit('hover', null)
}

useEventListener('scroll', hideTooltip, { capture: true, passive: true })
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
    @pointerleave="hideTooltip"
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
        relatedSet.has(icon) ? 'related' : '',
      ]"
      :data-icon="icon"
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
    <Teleport v-if="tooltip" to="body">
      <div
        v-if="hovered"
        class="icons-tooltip fixed z-100 pointer-events-none px-2 py-1.5 leading-none text-sm text-primary bg-base border border-base rounded shadow-lg"
        :style="{ left: `${hovered.x}px`, top: `${hovered.y + 8}px` }"
      >
        {{ hovered.name }}
      </div>
    </Teleport>
  </div>
</template>

<style>
.icons-item {
  transition: color 0.15s;
}

.icons-item:hover,
.icons-item.active {
  color: var(--k-accent);
}

.icons-item.related:not(:hover):not(.active) {
  color: color-mix(in oklch, var(--k-accent) 45%, var(--k-icon));
}

.icons-item.related:not(:hover):not(.active) .icon-border::after {
  content: '';
  position: absolute;
  inset: -4px;
  border: 1px solid color-mix(in oklch, var(--k-accent) 26%, transparent);
  border-radius: 4px;
  background: color-mix(in oklch, var(--k-accent) 10%, transparent);
  pointer-events: none;
}

.icons-tooltip {
  transform: translateX(-50%);
  animation: icons-tooltip-in 0.12s ease-out;
}

@keyframes icons-tooltip-in {
  from {
    opacity: 0;
  }
}

.icon-border {
  position: relative;
}

.icon-border.active::after {
  content: '';
  position: absolute;
  top: -3px;
  left: -3px;
  right: -3px;
  bottom: -3px;
  border-radius: 4px;
  background: var(--k-accent);
  opacity: 0.1;
}

.icon-border:hover::before {
  content: '';
  position: absolute;
  top: -4px;
  left: -4px;
  right: -4px;
  bottom: -4px;
  border-radius: 4px;
  border: 1px solid var(--k-accent);
  opacity: 0.4;
}
</style>
