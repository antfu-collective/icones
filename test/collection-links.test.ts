import { describe, expect, it } from 'vitest'
import { parseGithubRepo, resolveCollectionLinks } from '../src/utils/collection-links'

describe('parseGithubRepo', () => {
  it('parses standard GitHub repository URLs and subpaths', () => {
    expect(parseGithubRepo('https://github.com/lucide-icons/lucide')).toEqual({
      url: 'https://github.com/lucide-icons/lucide',
      repoUrl: 'https://github.com/lucide-icons/lucide',
    })
    expect(parseGithubRepo('https://github.com/carbon-design-system/carbon/tree/main/packages/icons')).toEqual({
      url: 'https://github.com/carbon-design-system/carbon/tree/main/packages/icons',
      repoUrl: 'https://github.com/carbon-design-system/carbon',
    })
    expect(parseGithubRepo('https://github.com/wisdesignsystem/lsicon/blob/main/LICENSE')).toEqual({
      url: 'https://github.com/wisdesignsystem/lsicon/blob/main/LICENSE',
      repoUrl: 'https://github.com/wisdesignsystem/lsicon',
    })
    expect(parseGithubRepo('https://github.com/foo/bar.git')).toEqual({
      url: 'https://github.com/foo/bar.git',
      repoUrl: 'https://github.com/foo/bar',
    })
  })

  it('ignores non-repo GitHub URLs and non-GitHub URLs', () => {
    expect(parseGithubRepo('https://github.com/unjs')).toBeNull()
    expect(parseGithubRepo('https://github.com/orgs/iconify')).toBeNull()
    expect(parseGithubRepo('https://gitlab.com/SUSE-UIUX/eos-icons')).toBeNull()
    expect(parseGithubRepo('https://www.lsicon.com/')).toBeNull()
    expect(parseGithubRepo('not-a-url')).toBeNull()
    expect(parseGithubRepo(undefined)).toBeNull()
  })
})

describe('resolveCollectionLinks', () => {
  it('uses a GitHub author URL as github without duplicating website', () => {
    expect(resolveCollectionLinks({
      author: { name: 'Lucide Contributors', url: 'https://github.com/lucide-icons/lucide' },
      license: { title: 'ISC', url: 'https://github.com/lucide-icons/lucide/blob/main/LICENSE' },
    })).toEqual({
      website: undefined,
      github: 'https://github.com/lucide-icons/lucide',
    })
  })

  it('preserves monorepo subpaths from author URL', () => {
    expect(resolveCollectionLinks({
      author: { name: 'IBM', url: 'https://github.com/carbon-design-system/carbon/tree/main/packages/icons' },
    })).toEqual({
      website: undefined,
      github: 'https://github.com/carbon-design-system/carbon/tree/main/packages/icons',
    })
  })

  it('shows both website and github when website is non-GitHub and license URL points to a GitHub repo', () => {
    expect(resolveCollectionLinks({
      author: { name: 'Wis Design', url: 'https://www.lsicon.com/' },
      license: { title: 'MIT', url: 'https://github.com/wisdesignsystem/lsicon/blob/main/LICENSE' },
    })).toEqual({
      website: 'https://www.lsicon.com/',
      github: 'https://github.com/wisdesignsystem/lsicon',
    })
  })

  it('shows both website and github when explicit url is a website and author url is a GitHub repo', () => {
    expect(resolveCollectionLinks({
      url: 'https://lucide.dev',
      author: { name: 'Lucide Contributors', url: 'https://github.com/lucide-icons/lucide' },
    })).toEqual({
      website: 'https://lucide.dev',
      github: 'https://github.com/lucide-icons/lucide',
    })
  })

  it('shows only website when no GitHub repo is present', () => {
    expect(resolveCollectionLinks({
      author: { name: '480 Design', url: 'https://www.figma.com/community/file/1166831539721848736' },
      license: { title: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
    })).toEqual({
      website: 'https://www.figma.com/community/file/1166831539721848736',
      github: undefined,
    })
  })

  it('keeps non-repo GitHub profile URLs as website and extracts repo from license when present', () => {
    expect(resolveCollectionLinks({
      author: { name: 'UnJS', url: 'https://github.com/unjs' },
    })).toEqual({
      website: 'https://github.com/unjs',
      github: undefined,
    })

    expect(resolveCollectionLinks({
      author: { name: 'Michael Amprimo', url: 'https://github.com/michaelampr' },
      license: { title: 'MIT', url: 'https://github.com/cyberalien/jam-backup/blob/main/LICENSE' },
    })).toEqual({
      website: 'https://github.com/michaelampr',
      github: 'https://github.com/cyberalien/jam-backup',
    })
  })

  it('returns empty links when no URLs exist', () => {
    expect(resolveCollectionLinks({
      author: { name: 'Marketeq' },
      license: { title: 'MIT' },
    })).toEqual({
      website: undefined,
      github: undefined,
    })
  })
})
