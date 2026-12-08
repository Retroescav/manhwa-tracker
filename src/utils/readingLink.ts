export function webUrl(value: string | null) {
  if (!value) return null
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) ? url : null
  } catch {
    return null
  }
}

export function readingLinkDetails(value: string) {
  const url = webUrl(value.trim())
  const path = url?.pathname ?? ''
  if (/https?:\/\//i.test(path)) return { title: '', chapter: '' }
  // Chapter markers can be separate path segments or embedded in the reader slug.
  const chapterMarker = /(?:\/|-)(?:chapter|episode)[/-](\d+(?:\.\d+)?)(?=(?:-[a-z][\w-]*)?\/?$)/i
  const marker = path.match(chapterMarker)
  const series = path.match(/\/(comics?|manga|manhwa|series|title)\/([^/]+)/i)
  let slug = series?.[2] ?? ''
  if (series?.[1].toLowerCase() === 'title' && /(?:^|\.)comix\.to$/i.test(url?.hostname ?? '')) {
    slug = slug.replace(/^[a-z\d]+-/i, '')
  } else if (!series && marker) {
    slug = path.slice(0, marker.index).match(/\/reader\/(?:[a-z]{2}\/)?([^/]+)$/i)?.[1] ?? ''
  }
  let title = ''
  try {
    title = decodeURIComponent(slug).replace(/-[a-f0-9]{8}$/i, '').replace(/[-_]+/g, ' ').trim()
    if (!/\p{L}/u.test(title) || /^[a-f0-9]{8}(?: [a-f0-9]{4}){3} [a-f0-9]{12}$/i.test(title)) title = ''
  } catch {
    // An undecodable slug can still be saved with a manually entered title.
  }
  const number = marker?.[1] ?? path.match(/\/(?:chapter|episode)[/-](\d+(?:\.\d+)?)(?=\/|$)/i)?.[1]
    ?? url?.searchParams.get('chapter') ?? ''
  return { title, chapter: /^\d+(?:\.\d+)?$/.test(number) ? number : '' }
}

export function nextChapterUrl(value: string | null, chapter: number) {
  const url = webUrl(value)
  if (!url) return null
  const next = Number((chapter + 1).toFixed(10)).toString()
  const pattern = /(\/chapter[/-]|\/episode[/-])\d+(?:\.\d+)?(?=\/|$)/i
  if (pattern.test(url.pathname)) {
    url.pathname = url.pathname.replace(pattern, (_, prefix) => prefix + next)
  } else if (url.searchParams.has('chapter')) {
    url.searchParams.set('chapter', next)
  } else if (!url.hash) {
    url.hash = ':~:text=' + encodeURIComponent('Chapter ' + next)
  }
  return url.href
}
