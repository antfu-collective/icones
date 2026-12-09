export interface CollectionLicense {
  title: string
  spdx?: string
  url?: string
}

export const UNKNOWN_LICENSE = 'unknown'

export function getCollectionLicenseId(license?: CollectionLicense) {
  return license?.spdx || license?.title || UNKNOWN_LICENSE
}

export function resolveLicenseUrl(license?: CollectionLicense) {
  const url = license?.url?.trim()
  if (url && /^https?:\/\//i.test(url) && URL.canParse(url))
    return url

  const spdx = license?.spdx
  if (spdx && /^[a-z0-9][a-z0-9.-]*$/i.test(spdx) && !spdx.startsWith('LicenseRef-'))
    return `https://spdx.org/licenses/${spdx}.html`
}
