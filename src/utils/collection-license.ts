export interface CollectionLicense {
  title: string
  spdx?: string
  url?: string
}

export const UNKNOWN_LICENSE = 'unknown'

export const LICENSE_GROUPS = [
  'permissive',
  'attribution',
  'copyleft',
  'non-commercial',
  'other',
] as const

export type LicenseGroupId = (typeof LICENSE_GROUPS)[number]

export function getCollectionLicenseId(license?: CollectionLicense) {
  return license?.spdx || license?.title || UNKNOWN_LICENSE
}

export function getLicenseGroup(licenseId: string): LicenseGroupId {
  const id = licenseId.trim()
  if (!id || id === UNKNOWN_LICENSE)
    return 'other'

  const upper = id.toUpperCase()
  if (upper.includes('-NC') || upper.includes('NONCOMMERCIAL') || upper.includes('NON-COMMERCIAL'))
    return 'non-commercial'

  if (
    upper.startsWith('MIT')
    || upper.startsWith('APACHE')
    || upper.startsWith('BSD')
    || upper === 'ISC'
    || upper === '0BSD'
    || upper === 'UNLICENSE'
    || upper.startsWith('CC0')
    || upper === 'WTFPL'
    || upper === 'ZLIB'
    || upper === 'ARTISTIC-2.0'
  ) {
    return 'permissive'
  }

  if (
    upper.startsWith('CC-BY-SA')
    || upper.startsWith('GPL')
    || upper.startsWith('AGPL')
    || upper.startsWith('LGPL')
    || upper.startsWith('MPL')
    || upper.startsWith('EPL')
    || upper.startsWith('CDDL')
    || upper.startsWith('EUPL')
  ) {
    return 'copyleft'
  }

  if (
    upper.startsWith('CC-BY')
    || upper.startsWith('OFL')
  ) {
    return 'attribution'
  }

  return 'other'
}

export function resolveLicenseUrl(license?: CollectionLicense) {
  const url = license?.url?.trim()
  if (url && /^https?:\/\//i.test(url) && URL.canParse(url))
    return url

  const spdx = license?.spdx
  if (spdx && /^[a-z0-9][a-z0-9.-]*$/i.test(spdx) && !spdx.startsWith('LicenseRef-'))
    return `https://spdx.org/licenses/${spdx}.html`
}
