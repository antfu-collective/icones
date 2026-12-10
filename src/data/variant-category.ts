export type VariantRule = [string, string | RegExp]

export interface VariantRuleCollection {
  id: string
  prefixes?: Record<string, string>
  suffixes?: Record<string, string>
}

const SKIN_TONE_RULES: VariantRule[] = [
  ['Medium Dark Skin Tone', '-medium-dark-skin-tone'],
  ['Medium Light Skin Tone', '-medium-light-skin-tone'],
  ['Dark Skin Tone', '-dark-skin-tone'],
  ['Light Skin Tone', '-light-skin-tone'],
  ['Medium Skin Tone', '-medium-skin-tone'],
]

const FLUENT_EMOJI_SKIN_TONE_RULES: VariantRule[] = [
  ['Medium Dark', '-medium-dark'],
  ['Medium Light', '-medium-light'],
  ['Dark', '-dark'],
  ['Light', '-light'],
  ['Medium', '-medium'],
]

const PEPICONS_RULES: VariantRule[] = [
  ['Circle Filled', '-circle-filled'],
  ['Circle Off', '-circle-off'],
  ['Circle', '-circle'],
  ['Filled', '-filled'],
  ['Off', '-off'],
]

// @keep-sorted
export const variantCategories: Record<string, VariantRule[]> = {
  'academicons': [
    ['Square', '-square'],
  ],
  'akar-icons': [
    ['Fill', '-fill'],
  ],
  'ant-design': [
    ['Outlined', '-outlined'],
    ['Filled', '-filled'],
    ['Twotone', '-twotone'],
  ],
  'basil': [
    ['Outline', '-outline'],
    ['Solid', '-solid'],
  ],
  'bi': [
    ['Fill', '-fill'],
  ],
  'carbon': [
    ['Filled', '-filled'],
  ],
  'clarity': [
    ['Line', '-line'],
    ['Solid', '-solid'],
    ['Outline Badged', '-outline-badged'],
    ['Solid Badged', '-solid-badged'],
    ['Outline Alerted', '-outline-alerted'],
    ['Solid Alerted', '-solid-alerted'],
  ],
  'devicon-plain': [
    ['Wordmark', '-wordmark'],
  ],
  'devicon': [
    ['Wordmark', '-wordmark'],
  ],
  'dinkie-icons': [
    ['Small Filled', '-small-filled'],
    ['Filled', '-filled'],
    ['Small', '-small'],
  ],
  'emojione': SKIN_TONE_RULES,
  'eos-icons': [
    ['Outlined', '-outlined'],
  ],
  'ep': [
    ['Filled', '-filled'],
  ],
  'f7': [
    ['Fill', '-fill'],
  ],
  'fa': [
    ['Outline', '-o'],
  ],
  'fluent-emoji-flat': FLUENT_EMOJI_SKIN_TONE_RULES,
  'fluent-emoji': FLUENT_EMOJI_SKIN_TONE_RULES,
  'fluent': [
    ['Filled 20', '-20-filled'],
    ['Regular 20', '-20-regular'],
    ['Filled 24', '-24-filled'],
    ['Regular 24', '-24-regular'],
    ['Light 24', '-24-light'],
    ['Filled 16', '-16-filled'],
    ['Regular 16', '-16-regular'],
    ['Filled 48', '-48-filled'],
    ['Regular 48', '-48-regular'],
    ['Light 48', '-48-light'],
    ['Filled 28', '-28-filled'],
    ['Regular 28', '-28-regular'],
    ['Light 28', '-28-light'],
    ['Filled 32', '-32-filled'],
    ['Regular 32', '-32-regular'],
    ['Light 32', '-32-light'],
    ['Filled 12', '-12-filled'],
    ['Regular 12', '-12-regular'],
    ['Filled 10', '-10-filled'],
    ['Regular 10', '-10-regular'],
  ],
  'gis': [
    ['Outline', '-o'],
  ],
  'gravity-ui': [
    ['Fill', '-fill'],
  ],
  'heroicons': [
    ['20 Solid', '-20-solid'],
    ['16 Solid', '-16-solid'],
    ['Solid', '-solid'],
  ],
  'ic': [
    ['Outline', /^outline-/],
    ['Round', /^round-/],
    ['Sharp', /^sharp-/],
    ['Twotone', /^twotone-/],
    ['Baseline', /^baseline-/],
  ],
  'iconamoon': [
    ['Bold', '-bold'],
    ['Duotone', '-duotone'],
    ['Fill', '-fill'],
    ['Light', '-light'],
    ['Thin', '-thin'],
  ],
  'iconoir': [
    ['Solid', '-solid'],
  ],
  'ion': [
    ['Outline', '-outline'],
    ['Sharp', '-sharp'],
    ['Regular', ''],
  ],
  'ix': [
    ['Filled', '-filled'],
  ],
  'jam': [
    ['Filled', '-f'],
  ],
  'la': [
    ['Solid', '-solid'],
  ],
  'lets-icons': [
    ['Duotone Line', '-duotone-line'],
    ['Duotone', '-duotone'],
    ['Fill', '-fill'],
    ['Light', '-light'],
  ],
  'line-md': [
    ['Twotone Transition', '-twotone-transition'],
    ['Twotone', '-twotone'],
    ['Loop', '-loop'],
    ['Filled', '-filled'],
  ],
  'mage': [
    ['Fill', '-fill'],
  ],
  'majesticons': [
    ['Line', '-line'],
  ],
  'maki': [
    ['11px', '-11'],
  ],
  'material-symbols-light': [
    ['Outline Rounded', '-outline-rounded'],
    ['Outline Sharp', '-outline-sharp'],
    ['Outline', '-outline'],
    ['Rounded', '-rounded'],
    ['Sharp', '-sharp'],
  ],
  'material-symbols': [
    ['Outline Rounded', '-outline-rounded'],
    ['Outline Sharp', '-outline-sharp'],
    ['Outline', '-outline'],
    ['Rounded', '-rounded'],
    ['Sharp', '-sharp'],
  ],
  'mdi': [
    ['Outline', '-outline'],
  ],
  'memory': [
    ['Fill', '-fill'],
  ],
  'mingcute': [
    ['Fill', '-fill'],
    ['Line', '-line'],
  ],
  'mynaui': [
    ['Solid', '-solid'],
  ],
  'noto-v1': SKIN_TONE_RULES,
  'noto': SKIN_TONE_RULES,
  'nrk': [
    ['Solid Expressive', '-solid-expressive'],
    ['Expressive', '-expressive'],
    ['Solid', '-solid'],
  ],
  'octicon': [
    ['12', '-12'],
    ['16', '-16'],
    ['24', '-24'],
    ['48', '-48'],
    ['96', '-96'],
  ],
  'openmoji': SKIN_TONE_RULES,
  'pepicons-pencil': PEPICONS_RULES,
  'pepicons-pop': PEPICONS_RULES,
  'pepicons-print': PEPICONS_RULES,
  'ph': [
    ['Bold', '-bold'],
    ['Duotone', '-duotone'],
    ['Fill', '-fill'],
    ['Light', '-light'],
    ['Thin', '-thin'],
  ],
  'pixel': [
    ['Solid', '-solid'],
  ],
  'pixelarticons': [
    ['Sharp', '-sharp'],
    ['Solid', '-solid'],
  ],
  'ri': [
    ['Fill', '-fill'],
    ['Line', '-line'],
  ],
  'rivet-icons': [
    ['Solid', '-solid'],
  ],
  'si': [
    ['Fill', '-fill'],
    ['Line', '-line'],
    ['Duotone', '-duotone'],
  ],
  'skill-icons': [
    ['Dark', '-dark'],
    ['Light', '-light'],
  ],
  'solar': [
    ['Bold Duotone', '-bold-duotone'],
    ['Line Duotone', '-line-duotone'],
    ['Bold', '-bold'],
    ['Broken', '-broken'],
    ['Outline', '-outline'],
    ['Linear', '-linear'],
  ],
  'stash': [
    ['Duotone', '-duotone'],
    ['Light', '-light'],
    ['Solid', '-solid'],
  ],
  'struq': [
    ['Animated', '-draw'],
  ],
  'tabler': [
    ['Filled', '-filled'],
    ['Lines', '-lines'],
  ],
  'tdesign': [
    ['Filled', '-filled'],
  ],
  'teenyicons': [
    ['Outline', '-outline'],
    ['Solid', '-solid'],
  ],
  'thesvg-color': [
    ['Dark', '-dark'],
    ['Light', '-light'],
  ],
  'twemoji': SKIN_TONE_RULES,
  'typcn': [
    ['Outline', '-outline'],
    ['Thick', '-thick'],
  ],
  'uiw': [
    ['Outline', '-o'],
  ],
  'vaadin': [
    ['Outline', '-o'],
  ],
  'xero-emoji': SKIN_TONE_RULES,
  'zondicons': [
    ['Outline', '-outline'],
    ['Solid', '-solid'],
  ],
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export interface ResolvedVariantRules {
  rules: VariantRule[]
  fallbackName: string
}

/**
 * Resolve variant rules for a collection, preferring Iconify's own `prefixes` / `suffixes`
 * theme metadata when available and falling back to curated `variantCategories`.
 * More specific (longer) prefixes and suffixes are ordered first.
 */
export function getVariantRules(collection: VariantRuleCollection): ResolvedVariantRules | undefined {
  const { prefixes, suffixes } = collection
  const hasPrefixes = Boolean(prefixes && Object.keys(prefixes).length > 0)
  const hasSuffixes = Boolean(suffixes && Object.keys(suffixes).length > 0)

  if (hasPrefixes || hasSuffixes) {
    const rules: VariantRule[] = []
    let fallbackName = 'Regular'

    if (prefixes) {
      const entries = Object.entries(prefixes)
        .sort(([a], [b]) => b.length - a.length)
      for (const [key, label] of entries) {
        if (key === '') {
          fallbackName = label
        }
        else {
          rules.push([
            label,
            new RegExp(`^${escapeRegExp(key)}-`),
          ])
        }
      }
    }

    if (suffixes) {
      const entries = Object.entries(suffixes)
        .sort(([a], [b]) => b.length - a.length)
      for (const [key, label] of entries) {
        if (key === '')
          fallbackName = label
        else
          rules.push([label, `-${key}`])
      }
    }

    if (rules.length > 0)
      return { rules, fallbackName }
  }

  const manual = variantCategories[collection.id]
  if (!manual)
    return undefined

  return {
    rules: manual,
    fallbackName: 'Regular',
  }
}

/**
 * Group the icons of a set by variant, for example `{ 'Solid': [...], '16 Solid': [...] }`.
 * Each icon goes to the first matching rule, so list more specific suffixes first.
 * Omits variants when fewer than 2 buckets are non-empty.
 */
export function getVariantCategories(collection: VariantRuleCollection & { icons: string[] }) {
  const resolved = getVariantRules(collection)
  if (!resolved)
    return

  const { rules, fallbackName } = resolved
  const variants: Record<string, string[]> = {}

  for (const icon of collection.icons) {
    const name = rules.find(i => typeof i[1] === 'string'
      ? icon.endsWith(i[1])
      : i[1].test(icon))?.[0] || fallbackName
    if (!variants[name])
      variants[name] = []
    variants[name].push(icon)
  }

  if (Object.keys(variants).length < 2)
    return

  return variants
}
