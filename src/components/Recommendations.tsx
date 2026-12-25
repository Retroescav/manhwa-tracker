import { ReadingAnchor } from './ReadingAnchor'
import { useEffect, useState } from 'react'
import { alternateTitles, candidates, readerHost, titleKey } from '../services/discovery'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { BakaSeries, Database } from '../types/database'
import { canonicalReader, defaultReaderSites, readerDirectory } from '../services/readerDirectory'

function useReaders(sites: string[]) {
  const key = [...new Set([...sites.map(canonicalReader), ...defaultReaderSites])].join(',')
  const [found, setFound] = useState<{ key: string, rows: Awaited<ReturnType<typeof readDirectories>> }>()
  useEffect(() => {
    let active = true
    void readDirectories(key).then(rows => { if (active) setFound({ key, rows }) })
    return () => { active = false }
  }, [key])
  return found?.key === key ? found.rows : undefined
}

async function readDirectories(key: string) {
  return Promise.all(key.split(',').filter(Boolean).map(async host => {
    try { return { host, index: await readerDirectory(host), failed: false } }
    catch { return { host, index: null, failed: true } }
  }))
}

function matches(title: string, aliases: string[], links: string[], readers: ReturnType<typeof useReaders>) {
  return readers?.flatMap(({ host, index }) => {
    const alternate = new Set(aliases.map(alias => index?.get(titleKey(alias))).filter(Boolean))
    const url = index?.get(titleKey(title)) ?? links.find(link => canonicalReader(readerHost(link)) === host)
      ?? (alternate.size === 1 ? [...alternate][0] : null)
    return url ? [{ host, url }] : []
  }) ?? []
}

function ReaderLinks({ results, readers, select, pending, privateView }: {
  privateView: boolean
  pending: boolean, results: ReturnType<typeof matches>, readers: ReturnType<typeof useReaders>, select?: (url: string) => void
}) {
  if (!readers) return <p>Checking reader directories…</p>
  if (!readers.length) return <p>Add a reading URL to your library to discover links on that site.</p>
  const failed = readers.filter(row => row.failed).map(row => row.host)
  return <div className="reader-links">
    {results.map(({ host, url }) => <div key={host}><ReadingAnchor href={url} privateView={privateView}>Read on {host} &nearr;</ReadingAnchor>
      {select && <button type="button" onClick={() => select(url)}>Use link</button>}</div>)}
    {!results.length && <p>{pending ? 'Checking alternate titles?' : 'No matching reader link found.'}</p>}
    {!!failed.length && <small>Directory unavailable · {failed.join(', ')}</small>}
  </div>
}

export function Lookup({ title, mu, sites, select, bakaId, privateView }: {
  privateView: boolean
  title: string, mu: string, sites: string[], select?: (url: string) => void, bakaId?: number | null
}) {
  const readers = useReaders(sites)
  const [metadata, setMetadata] = useState<{ aliases: string[], links: string[], key: string }>()
  const key = JSON.stringify([bakaId, mu, title])
  const current = metadata?.key === key ? metadata : undefined
  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      let aliases: string[] = []
      let links: string[] = []
      try {
        if (bakaId) {
          const response = await fetch('https://api.mangabaka.org/v1/series/' + bakaId, { signal: controller.signal })
          if (!response.ok) return
          const { data } = await response.json()
          if (!controller.signal.aborted && data?.id === bakaId ) {
            aliases = alternateTitles(data.secondary_titles)
            if (Array.isArray(data.links)) links = data.links.filter((url: unknown): url is string => typeof url === 'string')
          }
          return
        }
        const { items } = await candidates(1, controller.signal, title)
        const exact = items.filter(item => mu ? item.mu === mu : titleKey(item.title) === titleKey(title))
        if (!controller.signal.aborted && exact.length === 1) { aliases = exact[0].aliases; links = exact[0].links }
      } catch { /* Directory matches work independently of MangaBaka. */ } finally {
        if (!controller.signal.aborted) setMetadata({ aliases, links, key })
      }
    }, 450)
    return () => { clearTimeout(timer); controller.abort() }
  }, [bakaId, mu, title, key])
  return <ReaderLinks privateView={privateView} pending={!current} readers={readers} results={matches(title, current?.aliases ?? [], current?.links ?? [], readers)} select={select} />
}

const previewGenres = ['Fantasy', 'Romance', 'Action', 'Comedy', 'Drama', 'Adventure', 'Mystery', 'Horror', 'Sci-Fi', 'Slice of Life', 'Sports']

function TagPreview({ item, selected }: { item: BakaSeries, selected: string[] }) {
  const tags = [...new Set([...selected, ...previewGenres, ...item.tags])].filter(tag => item.tags.includes(tag)).slice(0, 2)
  return <div className="discovery-tags">{tags.map(tag => <span key={tag}>{tag}</span>)}</div>
}

export function Recommendations({ client, userId, recommend, add, cache, libraryKey, sites, adult }: {
  adult: boolean, cache: Map<string, { rows: BakaSeries[], at: number }>, libraryKey: string,
  client: SupabaseClient<Database>, userId: string, recommend: boolean, sites: string[], add: (series: BakaSeries, url?: string) => Promise<boolean>
}) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [tags, setTags] = useState<string[]>([])
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ key: string, rows: BakaSeries[], failed: boolean }>()
  const [lookupId, setLookupId] = useState<number>()
  const [readingLinks, setReadingLinks] = useState<Record<number, string>>({})
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const [undo, setUndo] = useState<BakaSeries>()
  const key = JSON.stringify([userId, libraryKey, recommend, query, selected, adult, page])
  useEffect(() => {
    const abort = new AbortController()
    void client.rpc('baka_tags', { adult }).abortSignal(abort.signal).then(({ data }) => {
      if (!abort.signal.aborted) setTags(data ?? [])
    })
    return () => abort.abort()
  }, [client, adult, revision])
  useEffect(() => {
    const abort = new AbortController()
    const cached = cache.get(key)
    if (cached && Date.now() - cached.at < 300_000) {
      setResult({ key, rows: cached.rows, failed: false })
      return
    }
    const timer = setTimeout(async () => {
      const { data, error } = await client.rpc('baka_discover', {
        search_text: query.trim(), selected_tags: selected, adult, recommend, page_number: page,
      }).abortSignal(abort.signal)
      if (abort.signal.aborted) return
      if (!error && !data?.length && page > 0) setPage(page - 1)
      else {
        if (!error) {
          if (cache.size >= 32) cache.clear()
          cache.set(key, { rows: data ?? [], at: Date.now() })
        }
        setResult({ key, rows: data ?? [], failed: !!error })
      }
    }, query ? 180 : 0)
    return () => { clearTimeout(timer); abort.abort() }
  }, [client, recommend, key, query, selected, adult, page, revision, cache])

  async function act(item: BakaSeries, action: 'add' | 'hide' | 'undo') {
    setPending(true)
    try {
      let ok: boolean
      if (action === 'add') ok = await add(item, readingLinks[item.id])
      else {
        const table = client.from('baka_dismissals')
        const response = action === 'hide'
          ? await table.insert({ user_id: userId, series_id: item.id })
          : await table.delete().eq('user_id', userId).eq('series_id', item.id)
        ok = !response.error || (action === 'hide' && response.error.code === '23505')
      }
      if (!ok) throw new Error()
      setNotice(action === 'add' ? 'Added to your library.' : action === 'hide' ? 'Recommendation hidden.' : 'Recommendation restored.')
      cache.clear()
      setUndo(action === 'hide' ? item : undefined)
      setRevision(n => n + 1)
    } catch { setNotice('Could not save this change. Please retry.') }
    finally { setPending(false) }
  }

  const current = result?.key === key ? result : null
  return <section>
    <div className="filters">
      <input type="search" aria-label="Search MangaBaka titles" placeholder="Search MangaBaka titles" value={query}
        onChange={event => { setQuery(event.target.value); setPage(0) }} />
      <select aria-label="Filter by tag" value="" onChange={event => { setSelected([...selected, event.target.value]); setPage(0) }}>
        <option value="" disabled>Add a tag filter</option>
        {tags.filter(tag => !selected.includes(tag)).map(tag => <option key={tag}>{tag}</option>)}
      </select>
      {selected.map(tag => <button key={tag} onClick={() => { setSelected(selected.filter(value => value !== tag)); setPage(0) }}>Remove {tag} ×</button>)}
    </div>
    <p role="status">{notice} {undo && <button disabled={pending} onClick={() => void act(undo, 'undo')}>Undo hide</button>}</p>
    {!current ? <p>Loading MangaBaka titles…</p> : current.failed ? <p role="alert">Catalog unavailable. <button onClick={() => setRevision(n => n + 1)}>Retry</button></p> :
      !current.rows.length ? <p>No matching titles in the imported catalog.</p> :
      <div className="series-grid">{current.rows.slice(0, 24).map(item => <article className="series-card" key={item.id}>
        <div className="cover"><div className="cover-initial">{item.title[0]}</div>{item.cover && <img alt="" loading="lazy" src={item.cover} />}
          <span className="cover-status">{item.kind}{adult && ' · ' + item.rating}</span>
        </div>
        <div className="series-body"><h2><a href={'https://mangabaka.org/' + item.id} target="_blank" rel="noreferrer">{item.title}</a></h2>
          <TagPreview item={item} selected={selected} />
          <button type="button" aria-expanded={lookupId === item.id} onClick={() => setLookupId(lookupId === item.id ? undefined : item.id)}>
            {lookupId === item.id ? 'Close link finder' : 'Find reading link'}
          </button>
          {lookupId === item.id && <Lookup privateView={adult} title={item.title} mu={item.mu ?? ''} sites={sites} bakaId={item.id}
            select={url => { setReadingLinks(previous => ({ ...previous, [item.id]: url })); setLookupId(undefined) }} />}
          {readingLinks[item.id] && <p>Selected: {readerHost(readingLinks[item.id])}</p>}
          <button disabled={pending} onClick={() => void act(item, 'add')}>Add to library</button>
          {recommend && <button disabled={pending} onClick={() => void act(item, 'hide')}>Not interested</button>}
        </div></article>)}</div>}
    <button disabled={!page} onClick={() => setPage(page - 1)}>Previous</button> Page {page + 1} <button
      disabled={!current || current.rows.length <= 24} onClick={() => setPage(page + 1)}>Next</button>
    <p><a href="https://mangabaka.org/about/data-license">Catalog: MangaBaka and its data providers · License</a></p>
  </section>
}
