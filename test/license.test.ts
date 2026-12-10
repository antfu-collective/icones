import type { CollectionInfo } from '../src/data'
import { describe, expect, it } from 'vitest'
import { getCollectionLicenseId, getLicenseGroup, resolveLicenseUrl, UNKNOWN_LICENSE } from '../src/utils/collection-license'
import { getLicenseComment } from '../src/utils/svg/loader'

const collections = [
  {
    id: 'mdi',
    name: 'Material Design Icons',
    author: { name: 'Pictogrammers' },
    license: { title: 'Apache 2.0', url: 'https://example.com/LICENSE' },
  },
  {
    id: 'carbon',
    name: 'Carbon',
    author: { name: 'IBM' },
    license: { title: 'Apache 2.0' },
  },
  { id: 'bare', name: 'Bare' },
] as CollectionInfo[]

describe('getLicenseComment', () => {
  it('includes author and license url', async () => {
    expect(await getLicenseComment(collections, 'mdi:home'))
      .toBe('<!-- Icon from Material Design Icons by Pictogrammers - https://example.com/LICENSE -->')
  })

  it('falls back to the license title without a url', async () => {
    expect(await getLicenseComment(collections, 'carbon:apps'))
      .toBe('<!-- Icon from Carbon by IBM - Apache 2.0 -->')
  })

  it('leaves out missing author and license', async () => {
    expect(await getLicenseComment(collections, 'bare:x'))
      .toBe('<!-- Icon from Bare -->')
  })

  it('returns empty for an unknown collection', async () => {
    expect(await getLicenseComment(collections, 'nope:x')).toBe('')
  })
})

describe('collection licenses', () => {
  it('uses the collection-specific license URL when available', () => {
    expect(resolveLicenseUrl({ title: 'MIT', spdx: 'MIT', url: 'https://example.com/LICENSE' }))
      .toBe('https://example.com/LICENSE')
  })

  it('uses the SPDX license text when the URL is missing or invalid', () => {
    expect(resolveLicenseUrl({ title: 'Apache 2.0', spdx: 'Apache-2.0' }))
      .toBe('https://spdx.org/licenses/Apache-2.0.html')
    expect(resolveLicenseUrl({ title: 'MIT', spdx: 'MIT', url: '/LICENSE' }))
      .toBe('https://spdx.org/licenses/MIT.html')
    expect(resolveLicenseUrl({ title: 'Custom', url: '/LICENSE' })).toBeUndefined()
  })

  it('groups differently titled licenses by SPDX ID', () => {
    expect(getCollectionLicenseId({ title: 'CC0', spdx: 'CC0-1.0' }))
      .toBe(getCollectionLicenseId({ title: 'CC0 1.0', spdx: 'CC0-1.0' }))
  })

  it('classifies licenses by usage group', () => {
    expect(getLicenseGroup('MIT')).toBe('permissive')
    expect(getLicenseGroup('Apache-2.0')).toBe('permissive')
    expect(getLicenseGroup('ISC')).toBe('permissive')
    expect(getLicenseGroup('BSD-3-Clause')).toBe('permissive')
    expect(getLicenseGroup('CC0-1.0')).toBe('permissive')
    expect(getLicenseGroup('Unlicense')).toBe('permissive')

    expect(getLicenseGroup('CC-BY-4.0')).toBe('attribution')
    expect(getLicenseGroup('CC-BY-3.0')).toBe('attribution')
    expect(getLicenseGroup('OFL-1.1')).toBe('attribution')

    expect(getLicenseGroup('GPL-3.0-or-later')).toBe('copyleft')
    expect(getLicenseGroup('MPL-2.0')).toBe('copyleft')
    expect(getLicenseGroup('CC-BY-SA-4.0')).toBe('copyleft')

    expect(getLicenseGroup('CC-BY-NC-4.0')).toBe('non-commercial')
    expect(getLicenseGroup('CC-BY-NC-SA-4.0')).toBe('non-commercial')

    expect(getLicenseGroup(UNKNOWN_LICENSE)).toBe('other')
    expect(getLicenseGroup('Custom-License')).toBe('other')
  })
})
