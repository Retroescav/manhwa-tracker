/* global fetch, AbortSignal */
import { URL } from 'node:url'
import process from 'node:process'
import console from 'node:console'
import { gunzipSync } from 'node:zlib'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'

const folder = new URL('../.reader-cache/', import.meta.url)
await mkdir(folder, { recursive: true })
async function locations(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30000) })
      if (!response.ok) throw new Error('HTTP ' + response.status)
      const xml = await response.text()
      const links = [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map(match => match[1].replaceAll('&amp;', '&'))
      if (!links.length) throw new Error('Empty sitemap')
      return links
    } catch (error) {
      if (attempt >= 3) throw error
      await delay(1000 * attempt)
    }
  }
}
async function seriesUrls(host, sitemap, pattern) {
  const root = await locations(sitemap)
  const urls = new Set(root.filter(url => pattern.test(url)))
  for (const sub of root.filter(url => /^https:\/\/comix\.to\/sitemap\/list-\d+\.xml$/.test(url))) {
    for (const url of await locations(sub)) if (pattern.test(url)) urls.add(url)
    await delay(100)
  }
  if (!urls.size) throw new Error('No series found for ' + host)
  return [...urls]
}

for (const [host, sitemap, pattern] of [
  ['asurascans.com', 'https://asurascans.com/sitemap-series.xml', /^https:\/\/asurascans\.com\/comics\/[^/?#]+\/?$/],
  ['mgeko.cc', 'https://www.mgeko.cc/sitemap_2.xml', /^https:\/\/www\.mgeko\.cc\/manga\/[^/?#]+\/?$/],
  ['comix.to', 'https://comix.to/sitemap/index.xml', /^https:\/\/comix\.to\/title\/[^/?#]+\/?$/],
]) {
  let urls
  try {
    urls = await seriesUrls(host, sitemap, pattern)
  } catch (error) {
    console.warn(host, error.message, 'Using the bundled public sitemap snapshot.')
    const snapshot = new URL('./reader-snapshots/' + host + '.json.gz', import.meta.url)
    urls = JSON.parse(gunzipSync(await readFile(snapshot)).toString('utf8'))
  }
  const output = new URL(host + '.json', folder)
  const temporary = new URL(host + '.' + process.pid + '.tmp', folder)
  await writeFile(temporary, JSON.stringify(urls))
  await rename(temporary, output)
  console.log(host, urls.length, 'series')
}


