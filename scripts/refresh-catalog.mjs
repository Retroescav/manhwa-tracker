import { createClient } from '@supabase/supabase-js'
import console from 'node:console'
import process from 'node:process'
import { setTimeout as wait } from 'node:timers/promises'

const { SUPABASE_URL, SUPABASE_CATALOG_SECRET } = process.env
if (!SUPABASE_URL?.startsWith('https://') || !SUPABASE_CATALOG_SECRET?.startsWith('sb_secret_')) {
  console.error('Set VITE_SUPABASE_URL and the SUPABASE_CATALOG_SECRET Actions secret before running this workflow.')
  process.exit(1)
}

const client = createClient(SUPABASE_URL, SUPABASE_CATALOG_SECRET, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const bucket = client.storage.from('mangaupdates-catalog')
const owners = new Map()
const series = new Set()
const pageSize = 500

for (let offset = 0; ; offset += pageSize) {
  const { data, error } = await client.from('reading_tracker')
    .select('user_id,mangaupdates_id')
    .not('mangaupdates_id', 'is', null)
    .order('id')
    .range(offset, offset + pageSize - 1)
  if (error) throw new Error('Could not read tracked series from Supabase', { cause: error })
  for (const { user_id: owner, mangaupdates_id: id } of data) {
    if (!/^[1-9]\d*$/.test(id)) throw new Error('Unexpected MangaUpdates ID')
    if (!owners.has(owner)) owners.set(owner, new Set())
    owners.get(owner).add(id)
    series.add(id)
  }
  if (data.length < pageSize) break
}

const refreshed = new Map()
let stopped = false
let consecutiveFailures = 0

for (const id of series) {
  try {
    const response = await globalThis.fetch('https://api.mangaupdates.com/v1/series/' + id, {
      signal: globalThis.AbortSignal.timeout(12_000),
    })
    if ([401, 403, 429].includes(response.status)) {
      console.error('MangaUpdates stopped accepting requests (HTTP ' + response.status + ').')
      stopped = true
      break
    }
    if (!response.ok) throw new Error('HTTP ' + response.status)

    const record = await response.json()
    if (!Number.isSafeInteger(record.series_id) || String(record.series_id) !== id || typeof record.title !== 'string') {
      throw new Error('Unexpected response')
    }
    const cover = record.image?.url?.original
    const updated = record.last_updated?.as_rfc3339
    refreshed.set(id, {
      id,
      title: record.title,
      cover: typeof cover === 'string' && cover.startsWith('https://cdn.mangaupdates.com/') ? cover : null,
      latest: Number.isFinite(record.latest_chapter) && record.latest_chapter >= 0 ? record.latest_chapter : null,
      updated: Number.isFinite(Date.parse(updated)) ? updated : null,
      fetched: Date.now(),
    })
    consecutiveFailures = 0
  } catch (error) {
    consecutiveFailures++
    console.warn('A catalog entry could not be refreshed: ' + error.message)
    if (consecutiveFailures >= 5) {
      stopped = true
      break
    }
  }
  await wait(1150)
}

if (stopped || (series.size && !refreshed.size)) {
  throw new Error('Refresh stopped. The previous catalog is still available.')
}

for (const [owner, ids] of owners) {
  const object = owner + '/catalog.json'
  const { data: files, error: listError } = await bucket.list(owner, { search: 'catalog.json' })
  if (listError) throw new Error('Could not list the private catalog', { cause: listError })
  const previous = new Map()
  if (files.some(file => file.name === 'catalog.json')) {
    const { data: existing, error } = await bucket.download(object)
    if (error) throw new Error('Could not read the previous private catalog', { cause: error })
    for (const entry of JSON.parse(await existing.text())) previous.set(entry.id, entry)
  }
  const records = [...ids].flatMap(id => {
    const record = refreshed.get(id) ?? previous.get(id)
    return record ? [record] : []
  })
  if (!records.length) continue
  const { error: uploadError } = await bucket.upload(object, JSON.stringify(records), {
    upsert: true,
    contentType: 'application/json',
    cacheControl: '0',
  })
  if (uploadError) throw new Error('Could not update the private catalog', { cause: uploadError })
}

console.log('Refreshed ' + refreshed.size + ' of ' + series.size + ' MangaUpdates titles.')
