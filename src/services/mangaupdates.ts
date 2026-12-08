import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, SourceSnapshot } from '../types/database'

export type SeriesMetadata = {
  id: string
  title: string
  cover: string | null
  latest: number | null
  updated: string | null
  fetched: number
  highestProvider?: string
  release?: { provider: string, chapter: number, date: string }
}

const providerNames: Record<string, string> = {
  mangaupdates: 'MangaUpdates', mangadex: 'MangaDex', mangabaka: 'MangaBaka',
}

export async function sourceCatalog(client: SupabaseClient<Database>, ids: string[]): Promise<SeriesMetadata[]> {
  const groups = new Map<string, SourceSnapshot[]>()
  for (let start = 0; start < ids.length; start += 60) {
    const { data, error } = await client.from('tracker_source_snapshots').select('*').in('entry_id', ids.slice(start, start + 60))
    if (error) throw error
    for (const row of data) {
      const group = groups.get(row.entry_id) ?? []
      group.push(row)
      groups.set(row.entry_id, group)
    }
  }
  return Array.from(groups, ([id, rows]) => {
    rows.sort((a, b) => (Date.parse(b.metadata_updated_at ?? '') || 0) - (Date.parse(a.metadata_updated_at ?? '') || 0)
      || a.provider.localeCompare(b.provider))
    const highest = rows.filter(row => row.highest_chapter !== null)
      .sort((a, b) => b.highest_chapter! - a.highest_chapter!)[0]
    const recent = rows.filter(row => row.release_chapter !== null && row.released_at)
      .sort((a, b) => Date.parse(b.released_at!) - Date.parse(a.released_at!) || b.release_chapter! - a.release_chapter!)[0]
    return {
      id, title: rows[0].title, cover: rows.find(row => row.cover)?.cover ?? null,
      latest: highest?.highest_chapter ?? null, highestProvider: highest && providerNames[highest.provider],
      updated: recent?.released_at ?? null, fetched: Math.max(...rows.map(row => Date.parse(row.fetched_at))),
      release: recent ? { provider: providerNames[recent.provider] ?? recent.provider, chapter: recent.release_chapter!, date: recent.released_at! } : undefined,
    }
  })
}

export const day = 86_400_000

function openCatalog(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('manhwa-catalog', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('series', { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function cachedCatalog(): Promise<SeriesMetadata[]> {
  const db = await openCatalog()
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('series').objectStore('series').getAll()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}

export async function cacheSeries(entries: SeriesMetadata[]) {
  const db = await openCatalog()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('series', 'readwrite')
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error)
      for (const entry of entries) transaction.objectStore('series').put(entry)
    })
  } finally {
    db.close()
  }
}

export async function localCatalog(): Promise<SeriesMetadata[]> {
  if (!import.meta.env.DEV) return []
  try {
    const response = await fetch(import.meta.env.BASE_URL + 'catalog.local.json', { cache: 'no-store' })
    if (!response.ok) return []
    const entries: SeriesMetadata[] = await response.json()
    return Array.isArray(entries) ? entries : []
  } catch {
    return []
  }
}

export async function privateCatalog(client: SupabaseClient<Database>, ownerId: string): Promise<SeriesMetadata[]> {
  const { data, error } = await client.storage.from('mangaupdates-catalog').download(ownerId + '/catalog.json')
  if (error || !data) return []
  const records: unknown = JSON.parse(await data.text())
  return Array.isArray(records) ? records : []
}

export async function fetchSeries(id: string, signal: AbortSignal): Promise<SeriesMetadata> {
  const response = await fetch('https://api.mangaupdates.com/v1/series/' + encodeURIComponent(id), { signal })
  if (!response.ok) throw new Error('MangaUpdates returned ' + response.status)
  const data = await response.json()
  if (!Number.isSafeInteger(data.series_id) || String(data.series_id) !== id || typeof data.title !== 'string') {
    throw new Error('MangaUpdates returned unexpected series data.')
  }
  return {
    id,
    title: data.title,
    cover: data.image?.url?.original ?? null,
    latest: Number.isFinite(data.latest_chapter) ? data.latest_chapter : null,
    updated: data.last_updated?.as_rfc3339 ?? null,
    fetched: Date.now(),
  }
}
