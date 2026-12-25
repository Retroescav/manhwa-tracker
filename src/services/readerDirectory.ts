import { readerHost, titleKey } from './discovery'

const snapshots = import.meta.glob<string>('../../.reader-cache/*.json', {
  eager: true, query: '?url', import: 'default',
})

const directories: Record<string, string> = {
  'asurascans.com': 'https://asurascans.com/sitemap-series.xml',
  'mgeko.cc': 'https://www.mgeko.cc/sitemap_2.xml',
  'comix.to': 'https://comix.to/sitemap/index.xml',
}
export const defaultReaderSites = Object.keys(directories)
const bundled = import.meta.glob<string>('../../scripts/reader-snapshots/*.json.gz', {
  eager: true, query: '?url', import: 'default',
})

export function canonicalReader(host: string) {
  if (['asuracomic.net', 'asuratoon.com', 'asurascans.net'].includes(host)) return 'asurascans.com'
  if (['mgeko.com', 'mangageko.com'].includes(host)) return 'mgeko.cc'
  return host
}

type Index = Map<string, string | null>
const loaded = new Map<string, Promise<Index>>()
async function load(host: string) {
  const snapshot = snapshots['../../.reader-cache/' + host + '.json']
  const archive = bundled['../../scripts/reader-snapshots/' + host + '.json.gz']
  const response = await fetch(snapshot ?? archive)
  if (!response.ok || !response.body) throw new Error('Reader directory unavailable')
  const urls: string[] = snapshot || response.headers.get('content-encoding')?.includes('gzip') ? await response.json()
    : await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json()
  const index: Index = new Map()
  for (const url of urls) {
    if (readerHost(url) !== host) continue
    const match = new URL(url).pathname.match(/^\/(?:title|comics|manga)\/([^/]+)\/?$/)
    if (!match) continue
    const slug = host === 'comix.to' ? match[1].replace(/^[a-z0-9]+-/, '')
      : host === 'mgeko.cc' ? match[1].replace(/^[a-z0-9]{4}-/, '') : match[1]
    const key = titleKey(slug)
    if (index.get(key) !== url) index.set(key, index.has(key) ? null : url)
  }
  return index
}

export async function readerDirectory(host: string) {
  if (!Object.hasOwn(directories, host)) return null
  let promise = loaded.get(host)
  if (!promise) {
    promise = load(host).catch(error => { loaded.delete(host); throw error })
    loaded.set(host, promise)
  }
  return promise
}
