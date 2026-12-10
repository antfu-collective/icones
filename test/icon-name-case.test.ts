import { afterEach, describe, expect, it } from 'vitest'
import { clearIconNameFormat, customIconNameFormats, getTransformedId, iconNameFormats, preferredNameFormat, saveIconNameFormat, selectIconNameFormat, toggleIconNameFormatVisibility, visibleIconNameFormats } from '../src/store/icon-name-formats'
import { resetSettings } from '../src/store/localstorage'
import { defaultIconNameFormats, formatIconName, iconNameVariables, migrateIconNameFormats } from '../src/utils/case'

describe('icon name templates', () => {
  it('keeps the built-in formats and order', () => {
    expect(defaultIconNameFormats.map(format => formatIconName('mdi:home-outline', format.template))).toEqual([
      'mdi:home-outline',
      'home-outline',
      'HomeOutline',
      'mdi-home-outline',
      'mdi/home-outline',
      'mdi--home-outline',
      'mdiHomeOutline',
      'MdiHomeOutline',
      '<MdiHomeOutline/>',
      '<mdi-home-outline/>',
      'i-mdi:home-outline',
      'i-mdi-home-outline',
      'icon-[mdi--home-outline]',
    ])
  })

  it('combines placeholders with literal text', () => {
    expect(formatIconName('mdi:home', '{collection}/{{{name}}')).toBe('mdi/{home}')
    expect(formatIconName('mdi:home', '{unknown}/{constructor}')).toBe('{unknown}/{constructor}')
  })

  it('applies case modifiers independently to each field', () => {
    expect(iconNameVariables).toEqual(['collection', 'name'])
    expect(formatIconName('simple-icons:home-outline', '{collection|camel}{name|pascal}')).toBe('simpleIconsHomeOutline')
    expect(formatIconName('mdi:home-outline', '<Icon{collection|pascal}{name|pascal} />')).toBe('<IconMdiHomeOutline />')
    expect(formatIconName('mdi:home-outline', '{{{name|camel}}')).toBe('{homeOutline}')
  })

  it('leaves legacy placeholders and unknown modifiers as literal text', () => {
    const template = '{id} {dash} {slash} {doubleHyphen} {namePascal} {camel} {pascal} {name|kebab}'
    expect(formatIconName('mdi:home-outline', template)).toBe(template)
  })

  it('migrates saved prefixes into templates and preserves the active output', () => {
    const prefs = migrateIconNameFormats('component', 'i-\nAppIcon', 'AppIcon')
    expect(prefs.formats.map(format => formatIconName('mdi:home', format.template))).toEqual(['<IMdiHome/>', '<AppIconMdiHome/>'])
    expect(prefs.selectedId).toBe(prefs.formats[1].id)
    const camel = migrateIconNameFormats('camel', 'app-icon', null).formats[0]
    expect(formatIconName('mdi:home', camel.template)).toBe('appIconMdiHome')
    expect(migrateIconNameFormats('iconify', 'i-', '').selectedId).toBe('iconify')
    expect(migrateIconNameFormats('unocss', 'app-', null).selectedId).toBe('unocss')
  })
})

describe('icon name format preferences', () => {
  afterEach(resetSettings)

  it('edits and restores a built-in template without changing its selection', async () => {
    await selectIconNameFormat('component')
    const original = iconNameFormats.value.find(format => format.id === 'component')!
    await saveIconNameFormat(original, { template: '<Icon{collection|pascal}{name|pascal} />' })
    expect(getTransformedId('mdi:home')).toBe('<IconMdiHome />')
    await clearIconNameFormat('component')
    expect(preferredNameFormat.value).toBe('component')
    expect(getTransformedId('mdi:home')).toBe('<MdiHome/>')
  })

  it('adds and edits custom strategies and falls back when the active strategy is removed', async () => {
    await saveIconNameFormat(null, { name: 'Custom class', template: 'app-{collection}:{name}' })
    const custom = iconNameFormats.value.at(-1)!
    await selectIconNameFormat(custom.id)
    expect(getTransformedId('mdi:home')).toBe('app-mdi:home')
    await saveIconNameFormat(custom, { name: 'Custom class', template: 'app-{collection}-{name}' })
    expect(getTransformedId('mdi:home')).toBe('app-mdi-home')
    await clearIconNameFormat(custom.id)
    expect(getTransformedId('mdi:home')).toBe('mdi:home')
  })

  it('does not create an override when the saved content is unchanged', async () => {
    const original = iconNameFormats.value[0]
    await expect(saveIconNameFormat(original, { template: original.template })).resolves.toBe('unchanged')
    expect(customIconNameFormats.value).toEqual([])
  })

  it('detects an edit based on a snapshot that another save has replaced', async () => {
    const original = iconNameFormats.value[0]
    await expect(saveIconNameFormat(original, { template: 'first-{name}' })).resolves.toBe('saved')
    await expect(saveIconNameFormat(original, { template: 'second-{name}' })).resolves.toBe('conflict')
    expect(iconNameFormats.value[0].template).toBe('first-{name}')
  })

  it('hides strategies from the chooser and falls back when the selection is hidden', async () => {
    await selectIconNameFormat('component')
    await toggleIconNameFormatVisibility('component')
    expect(iconNameFormats.value.some(format => format.id === 'component')).toBe(true)
    expect(visibleIconNameFormats.value.some(format => format.id === 'component')).toBe(false)
    expect(preferredNameFormat.value).toBe('iconify')

    await toggleIconNameFormatVisibility('iconify')
    expect(getTransformedId('mdi:home')).toBe('home')

    await toggleIconNameFormatVisibility('component')
    expect(visibleIconNameFormats.value.some(format => format.id === 'component')).toBe(true)
    expect(preferredNameFormat.value).toBe('bare')
  })

  it('uses the original icon ID while every format is hidden', async () => {
    for (const format of iconNameFormats.value)
      await toggleIconNameFormatVisibility(format.id)
    expect(visibleIconNameFormats.value).toEqual([])
    expect(getTransformedId('mdi:home')).toBe('mdi:home')

    await toggleIconNameFormatVisibility('component')
    expect(preferredNameFormat.value).toBe('component')
    expect(getTransformedId('mdi:home')).toBe('<MdiHome/>')
  })
})
