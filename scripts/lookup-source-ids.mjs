import { createClient } from '@supabase/supabase-js'
import console from 'node:console'
import process from 'node:process'
import { setTimeout as wait } from 'node:timers/promises'

const { SUPABASE_URL, SUPABASE_CATALOG_SECRET, ENTRY_ID } = process.env
const one = process.argv.includes('--one')
if (one && !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(ENTRY_ID ?? '')) {
  throw new Error('A valid entry UUID is required')
}
const db = createClient(SUPABASE_URL, SUPABASE_CATALOG_SECRET, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const mu = 'https://api.mangaupdates.com/v1/series'
const dex = 'https://api.mangadex.org/manga'
const baka = 'https://api.mangabaka.org/v1/series'
const unavailable = new Set()
async function request(url, options) {
  const host = new globalThis.URL(url).host
  if (unavailable.has(host)) throw new Error('Provider paused for this run')
  await wait(1100)
  const response = await globalThis.fetch(url, { ...options, signal: globalThis.AbortSignal.timeout(15000) })
  if ([401, 403, 429].includes(response.status)) unavailable.add(host)
  if (!response.ok) throw Object.assign(new Error('Provider HTTP ' + response.status), { status: response.status })
  return response.json()
}
const providers = {
  mangaupdates: {
    async title(id) { return (await request(mu + '/' + encodeURIComponent(id))).title },
    async search(title) {
      const result = await request(mu + '/search', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ search: title, page: 1, perpage: 100 }),
      })
      if (result.total_hits > result.results.length) return []
      return result.results.map(({ record }) => ({
        id: Number.isSafeInteger(record.series_id) || /^[1-9]\d*$/.test(typeof record.series_id === 'string' ? record.series_id : '')
          ? String(record.series_id) : null,
        titles: [record.title], novel: /novel/i.test(record.type),
      }))
    },
  },
  mangadex: {
    async title(id) { return Object.values((await request(dex + '/' + encodeURIComponent(id))).data.attributes.title)[0] },
    async search(title) {
      const result = await request(dex + '?limit=100&title=' + encodeURIComponent(title))
      if (result.total > result.data.length) return []
      return result.data.map(({ id, attributes }) => ({
        id, titles: [attributes.title, ...attributes.altTitles].flatMap(item => Object.values(item)),
      }))
    },
  },
  mangabaka: {
    async title(id) { return (await request(baka + '/' + encodeURIComponent(id))).data.title },
    async search(title) {
      const result = await request(baka + '/search?q=' + encodeURIComponent(title))
      if (result.pagination?.next) return []
      return result.data.map(item => ({
        id: String(item.id), titles: [item.title, item.english_title, item.romanized_title],
        novel: /novel/i.test(item.type),
      }))
    },
  },
}
function normalize(title) {
  return title?.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}
async function resolve(entry) {
  const { data: links, error } = await db.from('tracker_source_ids').select('provider,external_id').eq('entry_id', entry.id)
  if (error) throw error
  const ids = Object.fromEntries(links.map(link => [link.provider, link.external_id]))
  if (entry.mangabaka_id) ids.mangabaka = String(entry.mangabaka_id)
  if (entry.mangaupdates_id) ids.mangaupdates = entry.mangaupdates_id
  let title = entry.manual_title
  for (const [provider, adapter] of Object.entries(providers)) {
    try {
      let id = ids[provider]
      if (id) {
        try {
          const currentTitle = await adapter.title(id)
          title ||= currentTitle
        } catch (error) {
          if (error.status !== 404 || (provider === 'mangaupdates' && entry.mangaupdates_id)
            || (provider === 'mangabaka' && entry.mangabaka_id)) throw error
          id = null
        }
      }
      if (!id && title) {
        const candidates = (await adapter.search(title)).filter(candidate =>
          !candidate.novel && candidate.titles.some(value => normalize(value) === normalize(title)))
        if (candidates.length === 1) id = candidates[0].id
      }
      if (!id || links.some(link => link.provider === provider && link.external_id === id)) continue
      const { error: writeError } = await db.from('tracker_source_ids').upsert({
        entry_id: entry.id, provider, external_id: id,
      }, { onConflict: 'entry_id,provider' })
      if (writeError) throw writeError
    } catch (error) {
      console.error(provider + ' lookup failed: ' + error.message)
      process.exitCode = 1
    }
  }
}

let cursor
do {
  let query = db.from('reading_tracker').select('id,mangabaka_id,manual_title,mangaupdates_id').order('id').limit(200)
  if (one) query = query.eq('id', ENTRY_ID)
  if (cursor) query = query.gt('id', cursor)
  const { data, error } = await query
  if (error) throw error
  for (const entry of data) await resolve(entry)
  cursor = !one && data.length === 200 ? data.at(-1).id : null
} while (cursor)
