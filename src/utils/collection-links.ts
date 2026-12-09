export interface CollectionLinksInput {
  url?: string
  author?: { name?: string, url?: string }
  license?: { title?: string, url?: string }
}

export interface CollectionLinks {
  website?: string
  github?: string
}

const GITHUB_HOSTS = new Set(['github.com', 'www.github.com'])
const GITHUB_NON_REPO_ROOTS = new Set([
  'about',
  'explore',
  'features',
  'login',
  'marketplace',
  'notifications',
  'orgs',
  'search',
  'settings',
  'signup',
  'sponsors',
  'topics',
])

export function parseGithubRepo(raw?: string): { url: string, repoUrl: string } | null {
  if (!raw)
    return null
  let parsed: URL
  try {
    parsed = new URL(raw)
  }
  catch {
    return null
  }
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !GITHUB_HOSTS.has(parsed.hostname.toLowerCase()))
    return null
  const segments = parsed.pathname.split('/').filter(Boolean)
  if (segments.length < 2)
    return null
  const [owner, rawRepo] = segments
  if (GITHUB_NON_REPO_ROOTS.has(owner.toLowerCase()))
    return null
  const repo = rawRepo.replace(/\.git$/i, '')
  if (!repo)
    return null
  return {
    url: raw,
    repoUrl: `https://github.com/${owner}/${repo}`,
  }
}

export function resolveCollectionLinks(input: CollectionLinksInput): CollectionLinks {
  const urlRepo = parseGithubRepo(input.url)
  const authorRepo = parseGithubRepo(input.author?.url)
  const licenseRepo = parseGithubRepo(input.license?.url)

  const github = urlRepo?.url ?? authorRepo?.url ?? licenseRepo?.repoUrl
  const website = (input.url && !urlRepo)
    ? input.url
    : (input.author?.url && !authorRepo)
        ? input.author.url
        : undefined

  return { website, github }
}
