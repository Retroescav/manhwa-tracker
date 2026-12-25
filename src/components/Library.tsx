import { ReadingAnchor } from './ReadingAnchor'
import { readerSites } from '../services/discovery'
import { Lookup, Recommendations } from './Recommendations'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { cachedCatalog, cacheSeries, day, fetchSeries, localCatalog, privateCatalog, sourceCatalog } from '../services/mangaupdates'
import type { SeriesMetadata } from '../services/mangaupdates'
import type { Database, EditableReadingEntry, ReadingEntry } from '../types/database'
import { nextChapterUrl, readingLinkDetails, webUrl } from '../utils/readingLink'
import { BrandMark } from './BrandMark'

type Tab = 'All' | 'Last Read' | 'Continue Reading' | 'It’s Back!' | 'Recommendations' | 'Explore'
const tabs: Tab[] = ['All', 'Last Read', 'Continue Reading', 'It’s Back!', 'Recommendations', 'Explore']
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

function timestamp(value: string | null | undefined) {
  const parsed = value ? Date.parse(value) : NaN
  return Number.isFinite(parsed) ? parsed : 0
}

function chapterSetting(value: string) {
  const normalized = value.trim().replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(normalized)) return null
  const chapter = Number(normalized)
  return Number.isFinite(chapter) && chapter < Number.MAX_SAFE_INTEGER ? chapter : null
}

function oneMonthAgo(now: number) {
  const cutoff = new Date(now)
  const currentDay = cutoff.getDate()
  cutoff.setDate(0) // Last day of the previous month, at the same local time.
  cutoff.setDate(Math.min(currentDay, cutoff.getDate()))
  return cutoff.getTime()
}

function useCatalog(client: SupabaseClient<Database>, userId: string, seriesIds: string, refreshWindow: number) {
  const [catalog, setCatalog] = useState<Record<string, SeriesMetadata>>({})
  const [limited, setLimited] = useState(false)
  useEffect(() => {
    if (!seriesIds) return
    const controller = new AbortController()
    const ids = new Set(seriesIds.split(','))
    async function load() {
      const [stored, local, remote, snapshots, baka] = await Promise.all([
        cachedCatalog().catch(() => []),
        localCatalog(),
        privateCatalog(client, userId).catch(() => []),
        sourceCatalog(client, [...ids].filter(id => id.includes('-'))).catch(() => []),
        client.rpc('baka_library', {}).abortSignal(controller.signal),
      ])
      const merged: Record<string, SeriesMetadata> = {}
      for (const entry of [...stored, ...local, ...remote]) {
        if (ids.has(entry.id) && (!merged[entry.id] || merged[entry.id].fetched <= entry.fetched)) {
          merged[entry.id] = entry
        }
      }
      if (controller.signal.aborted) return
      for (const row of snapshots) merged[row.id] = row
      for (const row of baka.data ?? []) {
        const existing = merged[row.entry_id]
        merged[row.entry_id] = {
          ...existing, rating: row.rating, id: row.entry_id, title: row.title, cover: row.cover ?? existing?.cover ?? null,
          latest: row.chapters ?? existing?.latest ?? null,
          highestProvider: row.chapters != null ? 'MangaBaka' : existing?.highestProvider,
          updated: existing?.updated ?? null, fetched: Date.now(),
        }
      }
      setCatalog(merged)
      setLimited(false)
      void cacheSeries(Object.values(merged)).catch(() => {})
      for (const id of ids) {
        if (id.includes('-') || remote.some(row => row.id === id)) continue
        if (controller.signal.aborted) return
        if (Date.now() - (merged[id]?.fetched ?? 0) < day) continue
        try {
          const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)])
          const entry = await fetchSeries(id, signal)
          if (controller.signal.aborted) return
          setCatalog(previous => ({ ...previous, [id]: entry }))
          void cacheSeries([entry]).catch(() => {})
        } catch (error) {
          if (controller.signal.aborted) return
          if (!(error instanceof Error) || !error.message.endsWith('404')) {
            setLimited(true)
            break
          }
        }
        await new Promise(resolve => setTimeout(resolve, 850))
      }
    }
    void load()
    return () => controller.abort()
  }, [client, userId, seriesIds, refreshWindow])
  async function importCatalog(file: File) {
    const parsed: unknown = JSON.parse(await file.text())
    if (!Array.isArray(parsed)) throw new Error('Invalid catalog file')
    const allowed = new Set(seriesIds.split(','))
    const rows: SeriesMetadata[] = parsed.filter(entry =>
      entry != null && allowed.has(entry.id) && typeof entry.title === 'string' &&
      Number.isFinite(entry.fetched) &&
      (entry.updated === null || typeof entry.updated === 'string') &&
      (entry.latest === null || (Number.isFinite(entry.latest) && entry.latest >= 0)) &&
      (entry.cover === null || (typeof entry.cover === 'string' && webUrl(entry.cover)?.hostname === 'cdn.mangaupdates.com')),
    )
    if (!rows.length) throw new Error('No matching catalog entries')
    await cacheSeries(rows)
    setCatalog(previous => {
      const next = { ...previous }
      for (const row of rows) {
        if (!next[row.id] || next[row.id].fetched <= row.fetched) next[row.id] = row
      }
      return next
    })
  }
  return { catalog, limited, importCatalog }
}

function fallbackTitle(entry: ReadingEntry) {
  if (entry.manual_title) return entry.manual_title
  const path = webUrl(entry.reading_url)?.pathname
  const slug = path?.match(/\/(?:comics?|manga|manhwa|series)\/([^/]+)/i)?.[1]
  if (slug) return slug.replace(/-[a-f0-9]{8,}$/i, '').replaceAll('-', ' ')
  return 'MangaUpdates #' + entry.mangaupdates_id
}

function SeriesCard({ entry, series, title, saveChapter, edit, busy, privateView }: {
  privateView: boolean
  entry: ReadingEntry
  series?: SeriesMetadata
  title: string
  saveChapter: (chapter: number) => Promise<boolean>
  edit: () => void
  busy: boolean
}) {
  const [draft, setDraft] = useState(String(entry.last_read_chapter))
  const [invalidChapter, setInvalidChapter] = useState(false)
  const [imageFailed, setImageFailed] = useState(false)
  const reading = nextChapterUrl(entry.reading_url, entry.last_read_chapter)
  const latest = entry.manual_latest_chapter ?? series?.latest
  const hasUnread = latest != null && latest > entry.last_read_chapter
  const cover = imageFailed ? null : webUrl(series?.cover ?? null)?.href
  return <article className="series-card">
    {reading && <ReadingAnchor privateView={privateView} className="card-link" label={'Open next chapter of ' + title} href={reading} />}
    <div className="cover">
      <div className="cover-initial" aria-hidden="true">{title.slice(0, 1)}</div>
      {cover && <img src={cover} alt="" loading="lazy" decoding="async" onError={() => setImageFailed(true)} />}
      <span className={hasUnread ? 'cover-status unread' : 'cover-status'}>
        {hasUnread ? (entry.manual_latest_chapter == null ? (series?.highestProvider ?? 'MangaUpdates') + ' · CH. ' : 'CH. ') + latest
          : latest != null ? 'CAUGHT UP' : entry.mangaupdates_id ? 'NO CHAPTER DATA' : 'MANUAL'}
      </span>
    </div>
    <div className="series-body">
      <h2 title={title}>{title}</h2>
      {series?.release && <small>Latest release: Ch. {series.release.chapter} · {series.release.provider} · {dateFormat.format(new Date(series.release.date))}</small>}
      {!reading && <button type="button" onClick={edit}>Find reading link</button>}
      <div className="series-meta">
        <span>{entry.last_read_at ? dateFormat.format(new Date(entry.last_read_at)) : 'No reading date'}</span>
        <button className="icon-btn edit" type="button" onClick={edit} aria-label={'Edit details for ' + title} title="Edit details">⋯</button>
      </div>
      <div className="chapter-control">
        <label>Last read
          <input aria-label={'Last read chapter for ' + title} inputMode="decimal" value={draft} disabled={busy}
            aria-invalid={invalidChapter}
            onChange={event => { setDraft(event.target.value); setInvalidChapter(false) }}
            onKeyDown={event => {
              if (event.key === 'Enter') event.currentTarget.blur()
              if (event.key === 'Escape') { setDraft(String(entry.last_read_chapter)); setInvalidChapter(false) }
            }}
            onBlur={async () => {
              const chapter = chapterSetting(draft)
              if (chapter === null) {
                setInvalidChapter(true)
              } else if (chapter === entry.last_read_chapter) {
                setDraft(String(entry.last_read_chapter))
              } else if (!await saveChapter(chapter)) {
                setDraft(String(entry.last_read_chapter))
              }
            }} />
        </label>
        <button type="button" className="increment" disabled={busy} aria-label={'Add one chapter to ' + title} onClick={() => {
          void saveChapter(Number((entry.last_read_chapter + 1).toFixed(10)))
        }}>+1</button>
      </div>
      {invalidChapter && <p className="error chapter-error" role="alert">Enter a non-negative chapter.</p>}
    </div>
  </article>
}

function EntryEditor({ entry, initialTitle, initialUrl, initialId, sites, close, save, privateView }: {
  privateView: boolean
  sites: string[]
  initialId: string
  initialTitle: string
  initialUrl: string
  entry: ReadingEntry | null
  close: () => void
  save: (changes: EditableReadingEntry) => Promise<boolean>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [linkValue, setLinkValue] = useState(entry?.reading_url ?? initialUrl)
  const [titleOverride, setTitleOverride] = useState<string | undefined>(entry ? entry.manual_title ?? '' : initialTitle || undefined)
  const [chapterOverride, setChapterOverride] = useState<string>()
  const lookupTitle = titleOverride || initialTitle

  const suggested = readingLinkDetails(linkValue)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { dialog.current?.showModal() }, [])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const read = (key: string) => String(values.get(key) ?? '').trim()
    const id = read('id')
    const title = read('title')
    const link = read('link')
    if (/https?:\/\//i.test(webUrl(link)?.pathname ?? '')) {
      setError('Paste one reading link at a time.')
      return
    }
    const latest = read('latest')
    const progress = read('progress')
    const lastRead = progress ? chapterSetting(progress) : null
    if (progress && lastRead === null) {
      setError('Enter a non-negative number for your last read chapter.')
      return
    }
    if (!id && !title) {
      setError('Enter the series title so the tracker can look it up.')
      return
    }
    const chapter = latest ? chapterSetting(latest) : null
    if ((id && !/^[1-9]\d*$/.test(id)) || (link && !webUrl(link)) || (latest && chapter === null)) {
      setError('Enter a title or numeric MangaUpdates ID, a valid reading URL, and a non-negative chapter.')
      return
    }
    setBusy(true)
    if (await save({
      ...(!entry && lastRead !== null ? { last_read_chapter: lastRead, last_read_at: new Date().toISOString() } : {}),
      mangaupdates_id: id || null,
      manual_title: title || null,
      reading_url: link || null,
      manual_latest_chapter: chapter,
      manual_latest_checked_at: chapter === null ? null : new Date().toISOString(),
    })) {
      close()
    } else {
      setError('Could not save the series. Check the connection or whether this ID already exists.')
      setBusy(false)
    }
  }
  return <dialog ref={dialog} onCancel={close} className="entry-editor">
    <form onSubmit={submit}>
      <h2>{entry ? 'Edit series' : 'Add series'}</h2>
      <label>Reading link<input name="link" type="url" value={linkValue} onChange={event => setLinkValue(event.target.value)} /></label>
      {!linkValue && lookupTitle && <Lookup privateView={privateView} bakaId={entry?.mangabaka_id} key={lookupTitle} title={lookupTitle} mu={entry?.mangaupdates_id ?? initialId} sites={sites} select={setLinkValue} />}
      <label>Series title<input name="title" value={titleOverride ?? suggested.title} onChange={event => setTitleOverride(event.target.value)} /></label>
      {!entry && <label>Last chapter read (optional)<input name="progress" inputMode="decimal" value={chapterOverride ?? suggested.chapter} onChange={event => setChapterOverride(event.target.value)} /></label>}
      <details open={entry ? true : undefined}>
        <summary>Optional details</summary>
        <label>MangaUpdates ID<input name="id" inputMode="numeric" defaultValue={entry?.mangaupdates_id ?? initialId} /></label>
        <label>Latest available chapter<input name="latest" inputMode="decimal" defaultValue={entry?.manual_latest_chapter ?? ''} /></label>
      </details>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="editor-actions"><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={busy}>Save</button></div>
    </form>
  </dialog>
}

export function Library({ client, userId }: { client: SupabaseClient<Database>; userId: string }) {
  const discoveryCache = useRef(new Map<string, { rows: import('../types/database').BakaSeries[], at: number }>())
  const [entries, setEntries] = useState<ReadingEntry[] | null>(null)
  const [tab, setTab] = useState<Tab>('All')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('name-asc')
  const [hideCaughtUp, setHideCaughtUp] = useState(false)
  const contentKey = 'tracker:sexual-only:' + userId
  const [sexualOnly, setSexualOnly] = useState(() => {
    try { return localStorage.getItem(contentKey) === 'true' } catch { return false }
  })
  function toggleContent() {
    setSexualOnly(!sexualOnly)
    try { localStorage.setItem(contentKey, String(!sexualOnly)) } catch { /* Keep the in-session selection. */ }
  }
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [catalogLoaded, setCatalogLoaded] = useState(false)
  const [editing, setEditing] = useState<ReadingEntry | null | undefined>(undefined)
  const [saving, setSaving] = useState<string[]>([])
  const locks = useRef(new Set<string>())
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    void (async () => {
      try {
        const result = await client.from('reading_tracker').select('*').eq('user_id', userId).abortSignal(controller.signal)
        if (controller.signal.aborted) return
        if (result.error) throw result.error
        setEntries(result.data)
      } catch {
        if (!controller.signal.aborted) setError('Could not load your library.')
      }
    })()
    return () => controller.abort()
  }, [client, userId, retry])
  const ids = (entries ?? []).flatMap(entry => entry.mangaupdates_id ? [entry.id, entry.mangaupdates_id] : [entry.id]).sort().join(',')
  const { catalog, limited, importCatalog } = useCatalog(client, userId, ids, Math.floor(now / (30 * 60_000)))
  const latestCatalogCheck = Math.max(0, ...Object.values(catalog).map(record => record.fetched))
  const library = (entries ?? []).map(entry => {
    const primary = catalog[entry.id]
    const fallback = entry.mangaupdates_id ? catalog[entry.mangaupdates_id] : undefined
    const series = primary ? { ...primary, cover: primary.cover ?? fallback?.cover ?? null,
      latest: primary.latest ?? fallback?.latest ?? null,
      highestProvider: primary.latest != null ? primary.highestProvider : 'MangaUpdates' } : fallback
    const title = entry.manual_title || series?.title || fallbackTitle(entry)
    return { entry, series, title }
  })
  const sites = readerSites(library.map(({ entry }) => entry.reading_url))
  const cutoff = oneMonthAgo(now)
  const visible = library.filter(({ entry, series, title }) => {
    const sexual = ['erotica', 'pornographic'].includes(series?.rating ?? '')
    if (sexual !== sexualOnly) return false
    const latest = entry.manual_latest_chapter ?? series?.latest
    if (hideCaughtUp && latest != null && latest <= entry.last_read_chapter) return false
    const read = Date.parse(entry.last_read_at ?? '')
    if (tab === 'Last Read') return read >= cutoff && read <= now
    if (tab === 'Continue Reading') return latest != null && latest > entry.last_read_chapter
    if (tab === 'It’s Back!') {
      const unread = latest == null ? null : latest - entry.last_read_chapter
      return read < cutoff && unread !== null && unread > 0 && unread < 10
    }
    return title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
  }).sort((a, b) => {
    if (tab === 'Last Read' || sort === 'read' && tab === 'All') return timestamp(b.entry.last_read_at) - timestamp(a.entry.last_read_at)
    if (tab === 'Continue Reading') return timestamp(b.entry.last_read_at) - timestamp(a.entry.last_read_at) || a.title.localeCompare(b.title)
    if (tab === 'It’s Back!') return timestamp(b.series?.updated) - timestamp(a.series?.updated)
    if (sort === 'chapter') return b.entry.last_read_chapter - a.entry.last_read_chapter
    return (sort === 'name-desc' ? -1 : 1) * a.title.localeCompare(b.title)
  })

  async function updateEntry(id: string, changes: EditableReadingEntry, expectedChapter?: number) {
    if (locks.current.has(id)) return false
    locks.current.add(id)
    setSaving(previous => [...previous, id])
    setError('')
    try {
      const update = client.from('reading_tracker').update(changes).eq('id', id).eq('user_id', userId)
      if (expectedChapter !== undefined) update.eq('last_read_chapter', expectedChapter)
      const result = await update.select().maybeSingle()
      if (result.error) throw result.error
      if (!result.data) {
        setError('This entry changed in another session. The library has been refreshed.')
        setRetry(value => value + 1)
        return false
      }
      const saved = result.data
      if (changes.last_read_at) setNow(Date.now())
      setEntries(previous => previous?.map(entry => entry.id === id ? saved : entry) ?? null)
      return true
    } catch {
      setError('Could not save the change. Try again.')
      return false
    } finally {
      locks.current.delete(id)
      setSaving(previous => previous.filter(value => value !== id))
    }
  }

  async function saveDetails(changes: EditableReadingEntry) {
    if (editing) return updateEntry(editing.id, changes)
    try {
      const identity = changes.mangaupdates_id
        ? { mangaupdates_id: changes.mangaupdates_id }
        : { manual_title: changes.manual_title ?? '' }
      const result = await client.from('reading_tracker').insert({ ...changes, ...identity, user_id: userId }).select().single()
      if (result.error) return false
      setEntries(previous => [...(previous ?? []), result.data])
      return true
    } catch {
      return false
    }
  }

  return <>
    <header className="topbar"><div className="frame">
      <div className="brand"><BrandMark /> Manhwa Tracker</div>
      <button type="button" className="quiet" onClick={async () => {
        if ((await client.auth.signOut()).error) setError('Could not sign out. Try again.')
      }}>Sign out</button>
    </div></header>
    <main className="frame library">
      <div className="library-heading">
        <h1>My library</h1>
        <button className="primary" type="button" disabled={!entries} onClick={() => { setEditing(null) }}>+ Add series</button>
      </div>
      <button type="button" className="content-mode" aria-label="Sexual content only" title="Sexual content only" aria-pressed={sexualOnly} onClick={toggleContent}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
          <rect x="5" y="10" width="14" height="11" rx="2" />
          <path d={sexualOnly ? 'M9 10V7a4 4 0 0 1 8 0' : 'M8 10V7a4 4 0 0 1 8 0v3'} />
          <path d="M12 15v2" />
        </svg>
      </button>
      <nav className="tabs" aria-label="Library views">
        {tabs.map(item => <button key={item} type="button" aria-current={tab === item ? 'page' : undefined}
          onClick={() => setTab(item)}>{item}</button>)}
      </nav>
      {tab !== 'Recommendations' && tab !== 'Explore' && <div className="filters">
        {tab === 'All' && <>
          <label className="search"><span aria-hidden="true">⌕</span><input type="search" aria-label="Search by title" placeholder="Search by title" value={search} onChange={event => setSearch(event.target.value)} /></label>
          <select aria-label="Sort library" value={sort} onChange={event => setSort(event.target.value)}>
            <option value="name-asc">Title A–Z</option><option value="name-desc">Title Z–A</option>
            <option value="read">Recently read</option><option value="chapter">Highest chapter</option>
          </select>
        </>}
        <label className="toggle"><input type="checkbox" checked={hideCaughtUp} onChange={event => setHideCaughtUp(event.target.checked)} /> Hide caught up</label>
        {entries && <span className="result-count">{visible.length} series</span>}
      </div>}
      {error && <div role="alert" className="notice error">{error} {!entries && <button onClick={() => { setError(''); setRetry(value => value + 1) }}>Retry</button>}</div>}
      {limited && <div className="notice catalog-notice">
        <p role="status">{catalogLoaded
          ? 'Metadata cache loaded. Live MangaUpdates requests are unavailable.'
          : 'MangaUpdates is unavailable in this browser. Load your metadata cache to show covers and chapter updates.'}</p>
        <label className="catalog-upload">Load metadata cache
          <input type="file" accept=".json,application/json" onChange={async event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (!file) return
            try {
              await importCatalog(file)
              setCatalogLoaded(true)
              setError('')
            } catch {
              setError('Could not read a metadata cache for this library.')
            }
          }} />
        </label>
      </div>}
      {!entries && !error && <p role="status" className="empty">Loading your library…</p>}
      {entries && (tab === 'Recommendations' || tab === 'Explore') && <Recommendations adult={sexualOnly} sites={sites} key={tab + sexualOnly} cache={discoveryCache.current} libraryKey={ids} client={client} userId={userId} recommend={tab === 'Recommendations'}
        add={(item, url) => saveDetails({ reading_url: url ?? null, manual_title: item.title, mangabaka_id: item.id, mangaupdates_id: item.mu })} />}
      {entries && tab !== 'Recommendations' && tab !== 'Explore' && !visible.length && <p className="empty">{{
        All: 'No series match your filters.',
        'Last Read': 'No matching series read in the past month.',
        'Continue Reading': 'No series with known unread chapters.',
        'It’s Back!': 'No matching series last read over a month ago with fewer than 10 unread chapters.',
      }[tab]}</p>}
      <div className="series-grid">
        {tab !== 'Recommendations' && tab !== 'Explore' && visible.map(({ entry, series, title }) => <SeriesCard privateView={sexualOnly}
          key={entry.id + ':' + entry.last_read_chapter + ':' + (series?.cover ?? '')}
          entry={entry} series={series} title={title} busy={saving.includes(entry.id)} edit={() => setEditing(entry)}
          saveChapter={chapter => {
            const read = new Date()
            const updated = timestamp(series?.updated)
            return updateEntry(entry.id, {
              last_read_chapter: chapter,
              last_read_at: read.toISOString(),
              last_updated_when_last_read: updated && updated <= read.getTime() ? new Date(updated).toISOString() : null,
            }, entry.last_read_chapter)
          }} />)}
      </div>
      <footer>
        <span>Series metadata from <a href="https://www.mangaupdates.com/" target="_blank" rel="noreferrer">MangaUpdates</a>, <a href="https://mangadex.org/">MangaDex</a>, and <a href="https://mangabaka.org/">MangaBaka</a></span>
        {!!latestCatalogCheck && <span>Last catalog update: {dateFormat.format(new Date(latestCatalogCheck))}</span>}
      </footer>
    </main>
    {editing !== undefined && <EntryEditor privateView={sexualOnly} sites={sites} initialId="" initialTitle={editing ? library.find(row => row.entry.id === editing.id)?.title ?? '' : ''} initialUrl="" entry={editing} close={() => setEditing(undefined)} save={saveDetails} />}
  </>
}




