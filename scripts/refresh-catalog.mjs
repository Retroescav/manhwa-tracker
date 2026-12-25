import { createClient } from '@supabase/supabase-js'
import console from 'node:console'
import process from 'node:process'
import { sources } from './catalog-sources.mjs'

const { SUPABASE_URL, SUPABASE_CATALOG_SECRET, ENTRY_ID } = process.env
const one = process.argv.includes('--one')
if (one && !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(ENTRY_ID ?? '')) throw new Error('Invalid entry UUID')
const db = createClient(SUPABASE_URL, SUPABASE_CATALOG_SECRET, { auth: { persistSession: false, autoRefreshToken: false } })
let cursor
do {
  let query = db.from('reading_tracker').select('id,mangabaka_id,mangaupdates_id,tracker_source_ids(provider,external_id)').order('id').limit(200)
  if (one) query = query.eq('id', ENTRY_ID)
  if (cursor) query = query.gt('id', cursor)
  const { data, error } = await query
  if (error) throw error
  for (const entry of data) {
    const ids = Object.fromEntries(entry.tracker_source_ids.map(link => [link.provider, link.external_id]))
    if (entry.mangabaka_id) ids.mangabaka = String(entry.mangabaka_id)
    if (entry.mangaupdates_id) ids.mangaupdates = entry.mangaupdates_id
    for (const [provider, fetchSnapshot] of Object.entries(sources)) {
      const id = ids[provider]
      if (!id) continue
      try {
        const snapshot = await fetchSnapshot(id)
        const { error } = await db.from('tracker_source_snapshots').upsert({
          entry_id: entry.id, provider, external_id: id, ...snapshot,
        }, { onConflict: 'entry_id,provider' })
        if (error) throw error
      } catch (error) {
        console.error(provider + ' refresh failed: ' + error.message)
        process.exitCode = 1
      }
    }
  }
  cursor = !one && data.length === 200 ? data.at(-1).id : null
} while (cursor)
