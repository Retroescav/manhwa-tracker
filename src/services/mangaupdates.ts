import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../types/database'

export type SeriesMetadata = {
  id: string
  title: string
  cover: string | null
  latest: number | null
  updated: string | null
  fetched: number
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
