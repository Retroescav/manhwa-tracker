import { useState } from 'react'
import type { ReactNode } from 'react'

export function ReadingAnchor({ href, privateView, label, className, children }: {
  href: string, privateView: boolean, label?: string, className?: string, children?: ReactNode
}) {
  const [showHint, setShowHint] = useState(false)
  const hint = 'For private reading, right-click or press and hold the link and choose Open in private window. If unavailable, copy the link into a private tab.'
  return <>
    <a href={href} className={className} target="_blank" rel="noopener noreferrer" aria-label={label}
      title={privateView ? hint : undefined}
      onClick={event => { if (privateView) { event.preventDefault(); setShowHint(true) } }}
      onAuxClick={event => { if (privateView && event.button === 1) { event.preventDefault(); setShowHint(true) } }}>
      {children}
    </a>
    {privateView && showHint && <small role="status">{hint}</small>}
  </>
}
