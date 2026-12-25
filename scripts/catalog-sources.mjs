import { setTimeout as wait } from 'node:timers/promises'

const paused = new Set()
async function json(url, options) {
  const host = new globalThis.URL(url).host
  if (paused.has(host)) throw new Error(host + ' unavailable for this run')
  await wait(1100)
  const res = await globalThis.fetch(url, { ...options, signal: globalThis.AbortSignal.timeout(15000) })
  const isJson = res.headers.get('content-type')?.includes('json')
  if ([401, 403, 429].includes(res.status) || (res.ok && !isJson)) paused.add(host)
  if (!res.ok || !isJson) throw new Error(host + ' returned HTTP ' + res.status + ' ' + res.headers.get('content-type'))
  return res.json()
}

function chapter(value) {
  return value != null && /^\d+(\.\d+)?$/.test(String(value)) && Number.isFinite(Number(value)) ? Number(value) : null
}
function date(value) {
  return Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null
}
function releases(rows) {
  const numbered = rows.filter(row => row.chapter !== null)
  const recent = numbered.filter(row => row.date && Date.parse(row.date) <= Date.now())
    .sort((a, b) => b.date.localeCompare(a.date) || b.chapter - a.chapter)[0]
  return {
    highest_chapter: numbered.reduce((n, r) => Math.max(n ?? 0, r.chapter), null),
    release_chapter: recent?.chapter ?? null,
    released_at: recent?.date ?? null,
  }
}

export const sources = {
  async mangaupdates(id) {
    const base = 'https://api.mangaupdates.com/v1'
    const s = await json(base + '/series/' + encodeURIComponent(id))
    if (!Number.isSafeInteger(s.series_id) || String(s.series_id) !== id || !s.title) throw new Error('Invalid series detail')
    const result = await json(base + '/releases/search', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ search: id, search_type: 'series', perpage: 100, page: 1 }),
    })
    const release = releases(result.results.map(({ record }) => ({ chapter: chapter(record.chapter), date: date(record.release_date) })))
    const latest = chapter(s.latest_chapter)
    return { ...release, title: s.title, cover: s.image?.url?.original ?? null,
      highest_chapter: latest === null ? release.highest_chapter : Math.max(latest, release.highest_chapter ?? 0),
      metadata_updated_at: date(s.last_updated?.as_rfc3339) }
  },
  async mangabaka(id) {
    const { data } = await json('https://api.mangabaka.org/v1/series/' + encodeURIComponent(id))
    if (String(data.id) !== id || !data.title) throw new Error('Invalid series detail')
    return { title: data.title, cover: data.cover?.x250?.x1 ?? null, metadata_updated_at: date(data.last_updated_at),
      highest_chapter: chapter(data.total_chapters), release_chapter: null, released_at: null }
  },
  async mangadex(id) {
    const base = 'https://api.mangadex.org/manga/' + encodeURIComponent(id)
    const { data } = await json(base + '?includes[]=cover_art')
    if (data.id !== id || !data.attributes?.title) throw new Error('Invalid series detail')
    const feed = base + '/feed?translatedLanguage[]=en&includeExternalUrl=1&limit=100'
    const rows = []
    for (const sort of ['publishAt', 'chapter']) {
      for (let offset = 0; ; offset += 100) {
        const page = await json(feed + '&order[' + sort + ']=desc&offset=' + offset)
        const batch = page.data.map(({ attributes: a }) => ({ chapter: chapter(a.chapter), date: date(a.publishAt) }))
        rows.push(...batch)
        if (batch.some(r => r.chapter !== null && r.date && Date.parse(r.date) <= Date.now()) || offset + batch.length >= page.total) break
        if (!batch.length) throw new Error('Unexpected empty feed page')
      }
    }
    const file = data.relationships.find(item => item.type === 'cover_art')?.attributes?.fileName
    return { ...releases(rows), title: data.attributes.title.en ?? Object.values(data.attributes.title)[0],
      cover: file ? 'https://uploads.mangadex.org/covers/' + encodeURIComponent(id) + '/' + encodeURIComponent(file) + '.256.jpg' : null,
      metadata_updated_at: date(data.attributes.updatedAt) }
  },
}
