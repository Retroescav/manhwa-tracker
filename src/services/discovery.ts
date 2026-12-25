import { webUrl } from '../utils/readingLink'

export type Candidate = { id: number, title: string, mu: string, cover: string | null, genres: string[], aliases: string[], links: string[] }
export const titleKey = (title: string) => title.normalize('NFKC').trim().toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []

export function alternateTitles(value: unknown): string[] {
  if (!value || typeof value !== 'object') return []
  return Object.values(value).flatMap(group => Array.isArray(group)
    ? group.flatMap(entry => typeof entry?.title === 'string' ? [entry.title] : [])
    : [])
}

export async function candidates(page: number, signal: AbortSignal, title?: string) {
  const params = new URLSearchParams({ type: 'manhwa', page: String(page) })
  if (title) params.set('q', title)
  const response = await fetch('https://api.mangabaka.org/v1/series/search?' + params, { signal })
  if (!response.ok) throw new Error('MangaBaka returned ' + response.status)
  const { data, pagination } = await response.json()
  if (!Array.isArray(data)) throw new Error('Invalid catalog')
  const items: Candidate[] = []
  for (const row of data) {
    if (row?.type !== 'manhwa' || typeof row.title !== 'string' || !Number.isSafeInteger(row.id)) continue
    const code = row.source?.manga_updates?.id
    // MangaUpdates public slugs encode the numeric API identifier in base 36.
    const mu = typeof code === 'string' && /^[0-9a-z]{1,7}$/i.test(code) ? String(parseInt(code, 36)) : ''
    items.push({ id: row.id, title: row.title, mu, cover: webUrl(row.cover?.x250?.x1 ?? row.cover?.raw?.url)?.href ?? null, genres: strings(row.genres), aliases: alternateTitles(row.secondary_titles), links: strings(row.links) })
  }
  return { items, more: Boolean(pagination?.next) }
}

export function readerHost(value: string | null) {
  return webUrl(value)?.hostname.toLowerCase().replace(/^www\./, '') ?? ''
}

export function readerSites(urls: (string | null)[]) {
  const counts = new Map<string, number>()
  for (const url of urls) {
    const host = readerHost(url)
    if (host) counts.set(host, (counts.get(host) ?? 0) + 1)
  }
  return [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)!)
}

