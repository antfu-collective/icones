export interface IconNameFormatContent {
  template: string
  name?: string
}

export interface IconNameFormat extends IconNameFormatContent {
  id: string
}

export type IconNameFormatSaveResult = 'saved' | 'unchanged' | 'conflict' | 'failed'

export function sameIconNameFormatContent(current: IconNameFormatContent | null | undefined, expected: IconNameFormatContent) {
  return current?.name === expected.name && current?.template === expected.template
}

export const DEFAULT_NAME_FORMAT = 'iconify'
export const NAME_FORMAT_EXAMPLE = 'mdi:home-outline'

const iconIdTemplate = '{collection}:{name}'
const iconifyFormat = { id: DEFAULT_NAME_FORMAT, template: iconIdTemplate }
const dashTemplate = '{collection}-{name}'
const doubleHyphenTemplate = '{collection}--{name}'
const pascalTemplate = '{collection|pascal}{name|pascal}'

export const defaultIconNameFormats: readonly IconNameFormat[] = [
  iconifyFormat,
  { id: 'bare', template: '{name}' },
  { id: 'barePascal', template: '{name|pascal}' },
  { id: 'dash', template: dashTemplate },
  { id: 'slash', template: '{collection}/{name}' },
  { id: 'doubleHyphen', template: doubleHyphenTemplate },
  { id: 'camel', template: '{collection|camel}{name|pascal}' },
  { id: 'pascal', template: pascalTemplate },
  { id: 'component', template: `<${pascalTemplate}/>` },
  { id: 'componentKebab', template: `<${dashTemplate}/>` },
  { id: 'unocssColon', template: `i-${iconIdTemplate}` },
  { id: 'unocss', template: `i-${dashTemplate}` },
  { id: 'iconifyTailwind', template: `icon-[${doubleHyphenTemplate}]` },
]

function bareName(id: string) {
  return id.replace(/^.*:/, '')
}

function toPascal(id: string) {
  return id.replace(/(?:^|[-_:]+)(\w)/g, (_, c) => c.toUpperCase())
}

function toCamel(id: string) {
  return id.replace(/(?:^|[-_:]+)(\w)/g, (_, c: string, offset: number) => offset === 0
    ? c.toLowerCase()
    : c.toUpperCase())
}

const nameVariables = {
  collection: (icon: string) => icon.split(':')[0],
  name: bareName,
}

const caseModifiers = {
  camel: toCamel,
  pascal: toPascal,
}

export const iconNameVariables = Object.keys(nameVariables)

export function formatIconName(icon: string, template: string) {
  return template.replace(/\{\{|\{([a-z]\w*)(?:\|([a-z]\w*))?\}/gi, (match, key: keyof typeof nameVariables, modifier?: keyof typeof caseModifiers) => {
    if (match === '{{')
      return '{'
    if (!Object.hasOwn(nameVariables, key))
      return match
    const value = nameVariables[key](icon)
    if (!modifier)
      return value
    return Object.hasOwn(caseModifiers, modifier)
      ? caseModifiers[modifier](value)
      : match
  }) || icon
}

function previousPrefixTemplate(format: IconNameFormat, prefix: string) {
  const stem = prefix.replace(/[-_:]+$/, '')
  switch (format.id) {
    case 'barePascal':
    case 'pascal':
    case 'component':
      return format.template.replace('{', () => `${toPascal(stem).replace(/\{/g, '{{')}{`)
    case 'camel':
      return stem
        ? `${toCamel(stem).replace(/\{/g, '{{')}${pascalTemplate}`
        : format.template
    case 'componentKebab': {
      const kebab = stem.replace(/([a-z\d])([A-Z])/g, '$1-$2').replace(/[_:]+/g, '-').replace(/\{/g, '{{').toLowerCase()
      return kebab
        ? `<${kebab}-${dashTemplate}/>`
        : format.template
    }
    default:
      return `${prefix.replace(/\{/g, '{{')}${format.template}`
  }
}

export function migrateIconNameFormats(previousId: string, prefixText: string, selectedPrefix: string | null) {
  const previous = defaultIconNameFormats.find(format => format.id === previousId) ?? iconifyFormat
  const fixedFormat = ['unocssColon', 'unocss', 'iconifyTailwind'].includes(previous.id)
  const prefixes = Array.from(new Set(prefixText.split('\n').map(prefix => prefix.trim()).filter(Boolean)))
  const formats = prefixes.map((prefix, index) => ({
    id: `migrated-${index}`,
    name: prefix,
    template: previousPrefixTemplate(fixedFormat ? iconifyFormat : previous, prefix),
  }))
  const activeIndex = prefixes.indexOf(selectedPrefix ?? prefixes[0])
  return {
    formats,
    selectedId: fixedFormat
      ? previous.id
      : formats[activeIndex]?.id ?? previous.id,
  }
}
