import { useEffect, useState } from 'react'
import { candidates, readerHost, titleKey } from '../services/discovery'
import type { Candidate } from '../services/discovery'
import { canonicalReader, readerDirectory } from '../services/readerDirectory'

function useReaders(sites: string[]) {
  const key = [...new Set(sites.map(canonicalReader))].join(',')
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

function matches(title: string, links: string[], readers: ReturnType<typeof useReaders>) {
  return readers?.flatMap(({ host, index }) => {
    const url = index?.get(titleKey(title)) ?? links.find(link => canonicalReader(readerHost(link)) === host)
    return url ? [{ host, url }] : []
  }) ?? []
}

function ReaderLinks({ results, readers, select }: {
  results: ReturnType<typeof matches>, readers: ReturnType<typeof useReaders>, select?: (url: string) => void
}) {
  if (!readers) return <p>Checking reader directories…</p>
  if (!readers.length) return <p>Add a reading URL to your library to discover links on that site.</p>
  const failed = readers.filter(row => row.failed).map(row => row.host)
  return <div className="reader-links">
    {results.map(({ host, url }) => <div key={host}><a href={url} target="_blank" rel="noreferrer">Read on {host} ↗</a>
      {select && <button type="button" onClick={() => select(url)}>Use link</button>}</div>)}
    {!results.length && <p>No matching reader link found.</p>}
    {!!failed.length && <small>Directory unavailable · {failed.join(', ')}</small>}
  </div>
}

export function Lookup({ title, mu, sites, select }: {
  title: string, mu: string, sites: string[], select: (url: string) => void
}) {
  const readers = useReaders(sites)
  const [links, setLinks] = useState<string[]>([])
  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const { items } = await candidates(1, controller.signal, title)
        const exact = items.filter(item => mu ? item.mu === mu : titleKey(item.title) === titleKey(title))
        if (!controller.signal.aborted && exact.length === 1) setLinks(exact[0].links)
      } catch { /* Directory matches work independently of MangaBaka. */ }
    }, 450)
    return () => { clearTimeout(timer); controller.abort() }
  }, [mu, title])
  return <ReaderLinks readers={readers} results={matches(title, links, readers)} select={select} />
}

const pageSize = 24

export function Recommendations({ library, sites, add }: {
  library: { title: string, mu: string | null }[], sites: string[], add: (series: Candidate, url: string) => void
}) {
  const [page, setPage] = useState(1)
  const [catalog, setCatalog] = useState({ next: 1, more: true, items: [] as Candidate[] })
  const [failed, setFailed] = useState(false)
  const readers = useReaders(sites)
  const ids = new Set(library.map(item => item.mu).filter(Boolean))
  const names = new Set(library.map(item => titleKey(item.title)))
  const owned = (item: Candidate) => ids.has(item.mu) || names.has(titleKey(item.title))
  const eligible = catalog.items.filter(item => !owned(item))
  const lastPage = Math.max(1, Math.ceil(eligible.length / pageSize))
  const current = catalog.more ? page : Math.min(page, lastPage)
  const end = current * pageSize
  // Keep one extra eligible result so Next never leads to an empty page.
  const needsMore = catalog.more && eligible.length <= end
  useEffect(() => {
    if (!needsMore || failed) return
    const controller = new AbortController()
    void candidates(catalog.next, controller.signal).then(batch => {
      if (controller.signal.aborted) return
      setCatalog(previous => {
        const ids = new Set(previous.items.map(item => item.id))
        const fresh = batch.items.filter(item => {
          if (ids.has(item.id)) return false
          ids.add(item.id)
          return true
        })
        return { next: previous.next + 1, more: batch.more, items: [...previous.items, ...fresh] }
      })
    }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [needsMore, catalog.next, failed])

  const knownGenres = new Set(catalog.items.filter(owned).flatMap(item => item.genres))
  const picks = eligible.slice(end - pageSize, end).map(item => ({
    item, shared: item.genres.filter(genre => knownGenres.has(genre)),
    results: matches(item.title, item.links, readers),
  })).sort((a, b) => b.shared.length - a.shared.length || Number(!!b.results.length) - Number(!!a.results.length))
  return <section><p>Manhwa from MangaBaka · Page {current}</p>
    {failed && <p role="alert">Could not finish loading recommendations. <button onClick={() => setFailed(false)}>Retry</button></p>}
    {needsMore && !failed && picks.length < pageSize ? <p role="status">Finding {pageSize} new titles…</p> : <div className="series-grid">
      {picks.map(({ item, shared, results }) => <article className="series-card" key={item.id}>
        <div className="cover"><div className="cover-initial" aria-hidden="true">{item.title.slice(0, 1)}</div>
          {item.cover && <img src={item.cover} alt="" loading="lazy" decoding="async" onError={event => { event.currentTarget.hidden = true }} />}
        </div><div className="series-body">
          <h2><a href={'https://mangabaka.org/' + item.id} target="_blank" rel="noreferrer">{item.title}</a></h2>
          <p>{shared.length ? 'Library genre match · ' + shared.join(', ') : item.genres.join(', ')}</p>
          <ReaderLinks readers={readers} results={results} />
          <button type="button" onClick={() => add(item, results[0]?.url ?? '')}>Add to library</button>
        </div></article>)}
    </div>}
    {!catalog.more && !picks.length && <p>No new titles remain in the catalog.</p>}
    <button disabled={current === 1} onClick={() => setPage(current - 1)}>Previous</button>
    <button disabled={eligible.length <= end} onClick={() => setPage(current + 1)}>Next</button>
  </section>
}
