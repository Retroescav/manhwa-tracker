export function webUrl(value: string | null) {
  if (!value) return null
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) ? url : null
  } catch {
    return null
  }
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
