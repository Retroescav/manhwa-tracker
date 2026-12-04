import { useState } from 'react'

const sourceColumns = ['Linha', 'Nome', 'Capitulo', 'LinkLeitura', 'TermoBusca', 'BuscaMangaUpdates', 'LinkMangaUpdatesConfirmado', 'MangaUpdatesID', 'Revisao'] as const
const columns = [...sourceColumns, 'Validado', 'SemRastreamento', 'LinkOficial'] as const
type Row = Record<(typeof columns)[number], string>
const reviewPrefix = 'manhwa-review-'
const lastReviewKey = 'manhwa-last-review'

function restoreReview(): { key: string; rows: Row[] } {
  try {
    const previousKeys = Object.keys(localStorage).filter(key => key.startsWith(reviewPrefix))
    const key = localStorage.getItem(lastReviewKey) || previousKeys.at(-1) || ''
    const saved = localStorage.getItem(key)
    if (saved) return { key, rows: JSON.parse(saved) as Row[] }
  } catch {
    // File selection remains available when browser storage cannot be read.
  }
  return { key: '', rows: [] }
}

function sourceKey(row: Row) {
  return JSON.stringify([row.Linha, row.Nome, row.Capitulo, row.LinkLeitura])
}

function parseCsv(source: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < source.length; i++) {
    const char = source[i]
    if (char === '"') {
      if (quoted && source[i + 1] === '"') {
        field += char
        i++
      } else {
        quoted = !quoted
      }
    } else if (!quoted && (char === ',' || char === ';' || char === '\n' || char === '\r')) {
      row.push(field)
      field = ''
      if (char === '\n' || char === '\r') {
        if (char === '\r' && source[i + 1] === '\n') i++
        rows.push(row)
        row = []
      }
    } else {
      field += char
    }
  }
  if (quoted) throw new Error('O CSV contém uma célula com aspas abertas.')
  if (row.length || field) rows.push([...row, field])
  return rows
}

function mangaUpdatesLink(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' &&
      ['mangaupdates.com', 'www.mangaupdates.com'].includes(url.hostname) &&
      /^\/(series\/[a-z0-9]+(?:\/[^/]+)?|series\.html)\/?$/i.test(url.pathname)
  } catch {
    return false
  }
}

export function Review() {
  const [restored] = useState(restoreReview)
  const [rows, setRows] = useState(restored.rows)
  const [storageKey, setStorageKey] = useState(restored.key)
  const [pendingOnly, setPendingOnly] = useState(false)
  const [message, setMessage] = useState('')
  const checked = rows.filter(row => row.Validado === 'Sim').length

  async function loadFile(file: File) {
    try {
      const source = await file.text()
      const [header, ...records] = parseCsv(source)
      if (!header || sourceColumns.some(column => !header.includes(column))) {
        throw new Error('Selecione o CSV da prévia da migração.')
      }
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source))
      const key = reviewPrefix + Array.from(new Uint8Array(digest)).join('.')
      const saved = localStorage.getItem(key)
      const imported = records.map(record => Object.fromEntries(
        columns.map(column => [column, record[header.indexOf(column)] ?? '']),
      ) as Row)
      const previous = saved ? JSON.parse(saved) as Row[] : rows
      const bySource = new Map(previous.map(row => [sourceKey(row), row]))
      const merged = imported.map(row => {
        const reviewed = bySource.get(sourceKey(row))
        if (!reviewed?.LinkMangaUpdatesConfirmado && !reviewed?.Validado && !reviewed?.SemRastreamento) return row
        return {
          ...row,
          LinkMangaUpdatesConfirmado: reviewed.LinkMangaUpdatesConfirmado,
          MangaUpdatesID: reviewed.MangaUpdatesID,
          Validado: reviewed.Validado,
          SemRastreamento: reviewed.SemRastreamento ?? '',
          LinkOficial: reviewed.LinkOficial ?? '',
        }
      })
      setRows(merged)
      setStorageKey(key)
      setMessage('')
      localStorage.setItem(key, JSON.stringify(merged))
      localStorage.setItem(lastReviewKey, key)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível abrir o CSV.')
    }
  }

  function update(index: number, changes: Partial<Row>) {
    const nextRows = rows.map((row, position) => position === index ? { ...row, ...changes } : row)
    setRows(nextRows)
    try {
      localStorage.setItem(storageKey, JSON.stringify(nextRows))
    } catch {
      setMessage('O navegador não conseguiu salvar as alterações. Baixe o CSV antes de fechar.')
    }
  }

  function download() {
    const csv = [columns, ...rows.map(row => {
      const entry = row.SemRastreamento === 'Sim'
        ? { ...row, LinkMangaUpdatesConfirmado: '', MangaUpdatesID: '' }
        : row
      return columns.map(column => entry[column] ?? '')
    })]
      .map(record => record.map(value => '"' + value.replaceAll('"', '""') + '"').join(','))
      .join('\r\n')
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'previa-migracao-revisada.local.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function copyLink(input: HTMLInputElement | null) {
    if (!input) return
    try {
      await navigator.clipboard.writeText(input.value.trim())
      setMessage('Link copiado. Cole na barra de endereço de uma nova aba.')
    } catch {
      input.focus()
      input.select()
      setMessage('O link está selecionado. Pressione Ctrl+C para copiar.')
    }
  }

  return (
    <main>
      <h1>Revisão da migração</h1>
      <label>Abra o CSV da prévia <input type="file" accept=".csv,text/csv" onChange={event => {
        const file = event.target.files?.[0]
        if (file) void loadFile(file)
      }} /></label>
      {message && <p role="alert">{message}</p>}
      {rows.length > 0 && <>
        <div className="toolbar">
          <strong>{checked} de {rows.length} validados</strong>
          <label><input type="checkbox" checked={pendingOnly} onChange={event => setPendingOnly(event.target.checked)} /> Só pendentes</label>
          <button type="button" onClick={download}>Baixar CSV atualizado</button>
        </div>
        {rows.map((row, index) => {
          if (pendingOnly && row.Validado === 'Sim') return null
          const title = row.Nome || row.TermoBusca || 'Série sem título'
          const validLink = mangaUpdatesLink(row.LinkMangaUpdatesConfirmado.trim())
          const untracked = row.SemRastreamento === 'Sim'
          return <article key={index}>
            <h2>{title}</h2>
            <p>Linha {row.Linha} · Capítulo {row.Capitulo || 'em branco'}{row.Revisao && ' · ' + row.Revisao}</p>
            {!untracked && <><div className="links">
              {validLink
                ? <a href={row.LinkMangaUpdatesConfirmado.trim()} target="_blank" rel="noreferrer">Abrir no MangaUpdates</a>
                : row.TermoBusca && <a href={'https://www.google.com/search?q=' + encodeURIComponent('site:mangaupdates.com/series ' + row.TermoBusca)} target="_blank" rel="noreferrer">Buscar no MangaUpdates</a>}
              {validLink && <button type="button" onClick={event => {
                void copyLink(event.currentTarget.closest('article')?.querySelector<HTMLInputElement>('input[type="url"]') ?? null)
              }}>Copiar link</button>}
            </div>
            <label className="link-field">Link confirmado no MangaUpdates
              <input type="url" value={row.LinkMangaUpdatesConfirmado} placeholder="https://www.mangaupdates.com/series/..."
                onChange={event => update(index, { LinkMangaUpdatesConfirmado: event.target.value, MangaUpdatesID: '', Validado: '' })} />
            </label></>}
            <p><label><input type="checkbox" checked={untracked}
              onChange={event => update(index, { SemRastreamento: event.target.checked ? 'Sim' : '', Validado: '' })} /> Sem rastreamento no MangaUpdates</label></p>
            {untracked && <label className="link-field">Link oficial da série (opcional)
              <input type="url" value={row.LinkOficial ?? ''} placeholder="https://www.webtoons.com/..."
                onChange={event => update(index, { LinkOficial: event.target.value, Validado: '' })} />
            </label>}
            <label><input type="checkbox" checked={row.Validado === 'Sim'} disabled={!untracked && !validLink}
              onChange={event => update(index, { Validado: event.target.checked ? 'Sim' : '' })} /> Validado</label>
          </article>
        })}
      </>}
    </main>
  )
}

