import { Fragment, useEffect, useId, useRef, useState } from 'react'
import './App.css'
import Maple from './Maple'
import { seasons } from './lib/reading-tree/leaves.js'

import type { Paper, Feed, Bucket, Pool } from './lib/papers'
import { buckets } from './lib/ranking'
import { loadFeed, loadCandidatePool } from './lib/feed'
import { existingEdition } from './lib/history'
import { hydrateReadingSnapshot } from './lib/readingState'
import type { ReadingStore } from './lib/readingState'
import { importReadingBackup, serializeReadingBackup } from './lib/readingBackup'
import { useReadingState } from './useReadingState'

const emptyReading = hydrateReadingSnapshot({})

type Publication = { root: URL; feed: Feed; pool?: Pool | null }
const paperViews = ['Suggested', 'Saved', 'Read', 'Less like this'] as const

const labels = { scholar: 'Semantic Scholar', conference: 'Conferences', arxiv: 'arXiv' }

function PaperAuthors({ paper }: { paper: Paper }) {
  const id = useId()
  return (
    <p className="authors paper-authors">
      {paper.authors.slice(0, 5).map((author, index) => {
        const organizations = paper.authorAffiliations?.[index]
        const affiliationId = `${id}-${index}`
        return (
          <Fragment key={index}>
            {index > 0 && ', '}
            {organizations?.length ? (
              <span className="author-affiliation">
                <button type="button" aria-describedby={affiliationId}
                  onClick={event => event.currentTarget.focus()}
                  onKeyDown={event => { if (event.key === 'Escape') event.currentTarget.blur() }}>
                  {author}
                </button>
                <span className="affiliation-tooltip" id={affiliationId} role="tooltip">
                  {organizations.join(' · ')}
                </span>
              </span>
            ) : author}
          </Fragment>
        )
      })}
    </p>
  )
}

function FilterPicker<T extends string>({ label, options, selected, onChange, single = false }: {
  label: string
  options: { key: T; name: string; count?: number; color?: Bucket }[]
  selected: T[]
  onChange: (values: T[]) => void
  single?: boolean
}) {
  const groupId = useId()
  const currentOption = single ? options.find(option => option.key === selected[0]) : undefined
  return (
    <details className="filter-picker" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
    }} onKeyDown={event => {
      if (event.key === 'Escape' && event.currentTarget.open) {
        event.currentTarget.open = false
        event.currentTarget.querySelector('summary')?.focus()
      }
    }}>
      <summary aria-label={single
        ? `${label}: ${currentOption?.name ?? selected[0] ?? ''}`
        : selected.length > 0 ? `${label}: ${selected.length} selected` : label}>
        {single ? 'Sort' : label}
        {!single && (
          <span className="filter-count" aria-hidden="true" style={{
            width: `${1.25 + (Math.max(1, String(selected.length).length) - 1) * 0.45}rem`,
          }} data-visible={selected.length > 0}>{selected.length}</span>
        )}
      </summary>
      <div className="filter-options" role="group" aria-label={label}>
        {options.map(({ key, name, count, color }) => (
          <label key={key} onMouseDown={event => {
            // Keep focus in the picker until the label forwards its click to the checkbox.
            if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
          }}>
            <input type={single ? 'radio' : 'checkbox'} name={groupId} checked={selected.includes(key)}
              onChange={event => {
                if (single) onChange([key])
                else onChange(event.target.checked ? [...selected, key] : selected.filter(value => value !== key))
              }} />
            <span className={color ? 'source-chip' : undefined} data-source={color}>{name}</span>
            {count !== undefined && <span className="option-count">{count}</span>}
          </label>
        ))}
        {!single && selected.length > 0 && (
          <button className="filter-reset text-button" type="button" onClick={event => {
            event.currentTarget.closest('details')?.querySelector('summary')?.focus()
            onChange([])
          }}>Clear {label.toLowerCase()}</button>
        )}
      </div>
    </details>
  )
}

function RecommendationInfo({ reason }: { reason: string }) {
  const tooltipId = useId()
  return (
    <span className="recommendation-info" tabIndex={0} aria-label="Why was this recommended to me?"
      aria-describedby={tooltipId}>
      <span aria-hidden="true">i</span>
      <span className="recommendation-tooltip" id={tooltipId} role="tooltip">{reason}</span>
    </span>
  )
}

function App({ dataRoot, readingStore, allowReadingImport = false }: {
  dataRoot: URL
  readingStore: ReadingStore
  allowReadingImport?: boolean
}) {
  const { snapshot, dispatch, storageError } = useReadingState(readingStore)
  const { saved, finished, negative, season, theme } = snapshot ?? emptyReading
  const backupInput = useRef<HTMLInputElement>(null)
  const [importing, setImporting] = useState(false)
  const [backupStatus, setBackupStatus] = useState<{ message: string; error?: boolean } | null>(null)
  const [sources, setSources] = useState<Bucket[]>([])
  const [year, setYear] = useState('')
  const [track, setTrack] = useState('')
  const [presentation, setPresentation] = useState('')
  const [publication, setPublication] = useState<Publication | null>(null)
  const [edition, setEdition] = useState<{ pool: Pool; items: Paper[] } | null>(null)
  const [failedRoot, setFailedRoot] = useState<URL | null>(null)
  const activePublication = publication?.root === dataRoot ? publication : null
  const feed = activePublication?.feed
  const pool = activePublication?.pool
  const fallback = Boolean(feed?.candidateUrl && pool === null)
  const error = failedRoot === dataRoot ? 'Could not load the feed' : null
  const [view, setView] = useState<(typeof paperViews)[number]>('Suggested')
  const [departures, setDepartures] = useState<{ paper: Paper; index: number }[]>([])
  const [query, setQuery] = useState('')
  const [abstractPaper, setAbstractPaper] = useState<Paper | null>(null)
  const [selectedTopics, setSelectedTopics] = useState<string[]>([])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  const [sort, setSort] = useState('ranked')

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function load() {
      const data = await loadFeed(dataRoot, signal)
      if (signal.aborted) return
      setPublication({ root: dataRoot, feed: data })
      try {
        const candidates = await loadCandidatePool(dataRoot, data, signal)
        if (!signal.aborted) setPublication({ root: dataRoot, feed: data, pool: candidates })
      } catch {
        if (!signal.aborted) setPublication({ root: dataRoot, feed: data, pool: null })
      }
    }
    load().catch(() => {
      if (!signal.aborted) setFailedRoot(dataRoot)
    })
    return () => controller.abort()
  }, [dataRoot])

  useEffect(() => {
    if (!feed || pool === undefined) return
    let active = true
    async function select(feed: Feed, pool: Pool | null) {
      const updated = await dispatch({ type: 'open-publication', feed, pool })
      if (!active || !pool) return
      const reading = updated ?? await readingStore.load()
      if (!active) return
      const items = existingEdition(feed, pool, reading)
      if (items) setEdition({ pool, items })
    }
    void select(feed, pool).catch(() => {
      if (active) setEdition(null)
    })
    return () => { active = false }
  }, [feed, pool, readingStore, dispatch])

  function exportReadingBackup() {
    if (!snapshot) return
    setBackupStatus(null)
    let text: string
    try {
      text = serializeReadingBackup(snapshot)
    } catch {
      setBackupStatus({ message: 'Reading data couldn’t be exported because it failed validation.', error: true })
      return
    }
    const backup = new Blob([text], { type: 'application/json' })
    const url = URL.createObjectURL(backup)
    const download = document.createElement('a')
    download.href = url
    download.download = 'research-reading-backup.json'
    download.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function restoreReadingBackup(file: File) {
    setImporting(true)
    setBackupStatus(null)
    try {
      const imported = await importReadingBackup(readingStore, await file.text(), () =>
        window.confirm('Replace the reading data and preferences currently stored in this extension?'))
      if (imported) setBackupStatus({ message: 'Reading data imported.' })
    } catch (error) {
      setBackupStatus({
        message: error instanceof Error ? error.message : 'Reading data could not be imported.',
        error: true,
      })
    } finally {
      setImporting(false)
    }
  }

  function toggleFinished(paper: Paper) {
    const isRead = Object.hasOwn(finished, paper.id)
    if (view === 'Read' && isRead) retainPaper(paper)
    void dispatch({ type: 'set-read', paper, value: !isRead })
  }

  function toggleSave(paper: Paper) {
    const isSaved = savedIds.has(paper.id)
    if ((view === 'Suggested' && !isSaved) || (view === 'Saved' && isSaved)) retainPaper(paper)
    void dispatch({ type: 'set-saved', paper, value: !isSaved })
  }

  const items = edition && edition.pool === pool ? edition.items : feed?.items ?? []
  const dismissed = new Set(negative.map(p => p.id))
  const venues = items.flatMap(p => p.venues ?? [])
  const years = [...new Set(venues.map(v => String(v.year)))].sort().reverse()
  const tracks = [...new Set(venues.map(v => v.track))]
  const formats = [...new Set(venues.flatMap(v => v.presentation ? [v.presentation] : []))]
  const current = new Map(items.map(paper => [paper.id, paper]))
  const bookmarked = saved.map(paper => current.get(paper.id) ?? paper)
  const finishedPapers = Object.values(finished).map(paper => current.get(paper.id) ?? paper)
  const savedIds = new Set(saved.map(paper => paper.id))
  function paperActions(paper: Paper) {
    const isSaved = savedIds.has(paper.id)
    const isRead = Object.hasOwn(finished, paper.id)
    const arxivId = paper.externalIds?.arxiv
    return (
      <div className="paper-actions">
        <button className="paper-control" type="button" disabled={!snapshot} aria-pressed={isSaved}
          aria-label={`${isSaved ? 'Remove bookmark' : 'Save'}: ${paper.title}`}
          onClick={() => toggleSave(paper)}>
          {isSaved ? '★ Saved' : '☆ Save'}
        </button>
        <button className="paper-control" type="button" disabled={!snapshot} aria-pressed={isRead}
          aria-label={`${isRead ? 'Mark unread' : 'Mark read'}: ${paper.title}`}
          onClick={() => toggleFinished(paper)}>
          {isRead ? '✓ Read' : 'Mark read'}
        </button>
        {paper.summary && (
          <button className="paper-control" type="button" aria-haspopup="dialog"
            onClick={() => setAbstractPaper(paper)}>Abstract</button>
        )}
        <a href={paper.url} target="_blank" rel="noreferrer">Source <span aria-hidden="true">↗</span></a>
        {paper.bucket !== 'arxiv' && arxivId &&
          /^(?:\d{4}\.\d{4,5}|[a-z.-]+\/\d{7})(?:v\d+)?$/i.test(arxivId) && (
            <a href={`https://arxiv.org/abs/${arxivId}`} target="_blank" rel="noreferrer">
              arXiv <span aria-hidden="true">↗</span>
            </a>
          )}
        {paper.pdfUrl && (
          <a href={paper.pdfUrl} target="_blank" rel="noreferrer">PDF <span aria-hidden="true">↗</span></a>
        )}
        {dismissed.has(paper.id) ? (
          <button className="text-button" type="button" disabled={!snapshot} aria-label={`Undo Less like this for ${paper.title}`}
            onClick={() => restoreSuggestion(paper.id)}>Undo</button>
        ) : (
          <button className="text-button" type="button" disabled={!snapshot}
            onClick={() => hideSuggestion(paper)}>
            Less like this
          </button>
        )}
        {view === 'Suggested' && paper.reason && <RecommendationInfo reason={paper.reason} />}
      </div>
    )
  }
  const paperLists = {
    Suggested: items,
    Saved: bookmarked,
    Read: finishedPapers.toReversed(),
    'Less like this': negative.toReversed().map(paper => current.get(paper.id) ?? paper),
  }
  const topics = [...new Set(Object.values(paperLists).flatMap(list =>
    list.flatMap(paper => paper.tags ?? [])))].sort()
  const activeTopics = selectedTopics.filter(topic => topics.includes(topic))
  const counts = buckets.map(key => ({
    key, count: paperLists[view].filter(paper => (paper.bucket ?? 'arxiv') === key).length,
  }))
  const search = query.trim().toLowerCase()
  const matchesSearch = (paper: Paper) => [paper.title, paper.summary, ...paper.authors].some(
    field => field?.toLowerCase().includes(search),
  )
  const viewCounts = { Saved: saved.length, Read: finishedPapers.length, 'Less like this': negative.length }

  function hideSuggestion(paper: Paper) {
    if (view === 'Suggested') retainPaper(paper)
    void dispatch({ type: 'set-dismissed', paper, value: true })
  }

  function restoreSuggestion(id: string) {
    const paper = negative.find(item => item.id === id)
    if (!paper) return
    if (view === 'Less like this') retainPaper(paper)
    void dispatch({ type: 'set-dismissed', paper, value: false })
  }

  const matchesFilters = (paper: Paper) => {
    if (sources.length && !sources.includes(paper.bucket ?? 'arxiv')) return false
    if (view === 'Suggested' && (presentation || year || track) && !paper.venues?.some(v =>
      (!presentation || v.presentation === presentation) &&
      (!year || String(v.year) === year) && (!track || v.track === track)
    )) return false
    if (activeTopics.length && !paper.tags?.some(tag => activeTopics.includes(tag))) return false
    return matchesSearch(paper)
  }
  const activePapers = paperLists[view].filter(paper =>
    (view !== 'Suggested' || (!dismissed.has(paper.id) && !savedIds.has(paper.id))) && matchesFilters(paper))

  if (sort === 'newest' || (view === 'Suggested' && !feed?.editionId)) activePapers.sort((a, b) => {
    if (sort === 'ranked') {
      const difference = (b.score ?? 0) - (a.score ?? 0)
      if (difference) return difference
    }
    const aTime = a.publishedAt ? Date.parse(a.publishedAt) : 0
    const bTime = b.publishedAt ? Date.parse(b.publishedAt) : 0
    return bTime - aTime || a.id.localeCompare(b.id)
  })

  const activeIds = new Set(activePapers.map(paper => paper.id))
  // Membership updates immediately. Only the originating tab retains a visual copy.
  const displayedPapers = [...activePapers]
  for (const { paper, index } of departures.toSorted((a, b) => a.index - b.index)) {
    if (!activeIds.has(paper.id) && matchesFilters(paper)) displayedPapers.splice(index, 0, paper)
  }

  function retainPaper(paper: Paper) {
    const index = displayedPapers.findIndex(row => row.id === paper.id)
    if (index !== -1) {
      setDepartures(previous => [...previous.filter(row => row.paper.id !== paper.id), { paper, index }])
    }
  }

  function selectView(next: typeof view) {
    if (next === view) return
    setDepartures([])
    setView(next)
  }

  function renderPapers(rows: Paper[]) {
    return (
      <ul className="paper-list">
        {rows.map(paper => (
          <li key={paper.id} className="paper" data-departing={!activeIds.has(paper.id) || undefined}>
            {(paper.publishedAt || paper.tags?.length || paper.venues?.length || paper.bucket) && (
              <div className="metadata">
                {!!paper.tags?.length && (
                  <ul className="tags" aria-label="Research topics">
                    {paper.tags.map(tag => <li key={tag}>{tag}</li>)}
                  </ul>
                )}
                {paper.publishedAt && (
                  <time dateTime={paper.publishedAt}>
                    {new Date(paper.publishedAt).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' })}
                  </time>
                )}
                {(paper.bucket && paper.bucket !== 'conference' || !!paper.venues?.length) && (
                  <div className="paper-sources">
                    {paper.bucket && paper.bucket !== 'conference' && (
                      <span className="source-chip" data-source={paper.bucket}>{labels[paper.bucket]}</span>
                    )}
                    {paper.venues?.map(venue => (
                      <a className="source-chip" data-source="conference" key={venue.url} href={venue.url}>
                        {venue.name} {venue.year} · {venue.track}{venue.presentation && ` · ${venue.presentation}`}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
            <h3><a href={paper.url}>{paper.title}</a></h3>
            <PaperAuthors paper={paper} />
            {paperActions(paper)}
          </li>
        ))}
      </ul>
    )
  }

  function clearFilters() {
    setQuery('')
    setSources([])
    setPresentation('')
    setYear('')
    setTrack('')
    setSelectedTopics([])
  }

  return (
    <>
      <main>
        <header className="masthead">
          {feed && <span className="refresh-time">Updated {new Date(feed.generatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>}
          <div className="maple-seasons" role="group" aria-label="Maple season">
            {seasons.map(option => (
              <button key={option} type="button" aria-pressed={option === season}
                disabled={!snapshot} onClick={() => void dispatch({ type: 'set-season', value: option })}>{option}</button>
            ))}
          </div>
          <button className="theme-button" type="button" disabled={!snapshot}
            onClick={() => void dispatch({ type: 'set-theme', value: theme === 'dark' ? 'light' : 'dark' })}>
            {theme === 'dark' ? 'Light mode' : 'Dark mode'}
          </button>
          <button className="theme-button" type="button" disabled={!snapshot} onClick={exportReadingBackup}>
            Export reading data
          </button>
          {allowReadingImport && (
            <>
              <button className="theme-button" type="button" disabled={!snapshot || importing}
                onClick={() => backupInput.current?.click()}>Import reading data</button>
              <input ref={backupInput} type="file" accept=".json,application/json" aria-label="Reading backup JSON" hidden
                onChange={event => {
                  const file = event.currentTarget.files?.[0]
                  event.currentTarget.value = ''
                  if (file) void restoreReadingBackup(file)
                }} />
            </>
          )}
        </header>
        {backupStatus && <p role={backupStatus.error ? 'alert' : 'status'}>{backupStatus.message}</p>}
        {storageError && <p role="status">{storageError}</p>}
        <Maple papers={finished} season={season} dark={theme === 'dark'} />
        <div className="intro">
          <h1>Your research feed</h1>
          <div className="search">
            <span className="search-icon" aria-hidden="true" />
            <input type="search" aria-label="Search papers" placeholder="Search titles, abstracts, or authors"
              value={query} onChange={event => setQuery(event.target.value)} />
          </div>
        </div>

        <div className="paper-toolbar">
          <nav className="paper-views" aria-label="Paper lists">
            {paperViews.map(option => (
              <button key={option} type="button" aria-pressed={option === view}
                onClick={() => selectView(option)}>
                {option}
                {option !== 'Suggested' && (
                  <span className="count" style={{
                    width: `${1.25 + (String(viewCounts[option]).length - 1) * 0.45}rem`,
                  }}>{viewCounts[option]}</span>
                )}
              </button>
            ))}
          </nav>
          <div className="filters" aria-label="Paper filters">
            <FilterPicker label="Topics" options={topics.map(name => ({ key: name, name }))}
              selected={activeTopics} onChange={setSelectedTopics} />
            <FilterPicker label="Sources" selected={sources} onChange={setSources}
              options={counts.map(({ key, count }) => ({ key, name: labels[key], count, color: key }))} />
            <FilterPicker label="Sort papers" single selected={[sort]} onChange={([value]) => setSort(value)}
              options={[
                { key: 'ranked', name: view === 'Suggested' ? 'Ranked' : 'List order' },
                { key: 'newest', name: 'Newest' },
              ]} />
          </div>
        </div>

        {view === 'Saved' && <section className="saved-section" aria-label="Saved papers">
          {displayedPapers.length === 0 ? (
            <p className="empty">{paperLists['Saved'].length ? <>No matching papers. <button className="text-button" onClick={clearFilters}>Clear filters</button></> : 'Bookmark papers to keep them here for later.'}</p>
          ) : (
            renderPapers(displayedPapers)
          )}
        </section>}

        {view === 'Read' && <section className="saved-section" aria-label="Finished papers">
          {displayedPapers.length === 0 ? (
            <p className="empty">{paperLists['Read'].length ? <>No matching papers. <button className="text-button" onClick={clearFilters}>Clear filters</button></> : 'Papers you mark as finished will appear here.'}</p>
          ) : (
            renderPapers(displayedPapers)
          )}
        </section>}

        {view === 'Less like this' && <section className="saved-section" aria-label="Less like this">
          {displayedPapers.length === 0 ? (
            <p className="empty">{paperLists['Less like this'].length ? <>No matching papers. <button className="text-button" onClick={clearFilters}>Clear filters</button></> : 'Papers marked Less like this will appear here.'}</p>
          ) : (
            renderPapers(displayedPapers)
          )}
        </section>}

        {view === 'Suggested' && <section aria-label="Suggested papers">
          {(years.length > 1 || tracks.length > 1 || formats.length > 0) && (
            <div className="filters archive-filters">
              {years.length > 1 && (
                <span className="caret-select">
                  <select aria-label="Conference year" value={year} onChange={event => setYear(event.target.value)}>
                    <option value="">All years</option>
                    {years.map(name => <option key={name}>{name}</option>)}
                  </select>
                </span>
              )}
              {tracks.length > 1 && (
                <span className="caret-select">
                  <select aria-label="Track" value={track} onChange={event => setTrack(event.target.value)}>
                    <option value="">All tracks</option>
                    {tracks.map(name => <option key={name}>{name}</option>)}
                  </select>
                </span>
              )}
              {formats.length > 0 && (
                <span className="caret-select">
                  <select aria-label="Presentation" value={presentation} onChange={event => setPresentation(event.target.value)}>
                    <option value="">All formats</option>
                    {formats.map(name => <option key={name}>{name}</option>)}
                  </select>
                </span>
              )}
            </div>
          )}

          {fallback && <p role="status">Showing the default edition. Personalization data is unavailable.</p>}
          {error && <p className="empty" role="alert">{error}</p>}
          {!feed && !error && <p className="empty" role="status">Loading papers…</p>}
          {feed && displayedPapers.length === 0 && (
            <div className="empty">
              {items.length > 0 && items.every(paper => dismissed.has(paper.id) || savedIds.has(paper.id))
                ? 'All papers in this view are saved or hidden.'
                : items.length ? <>No matching papers. <button className="text-button" onClick={clearFilters}>Clear filters</button></> : 'No papers in the feed yet.'}
            </div>
          )}
          {renderPapers(displayedPapers)}
        </section>}
      </main>
      {abstractPaper && (
        <dialog className="abstract-dialog" aria-labelledby="abstract-title"
          ref={element => { if (element && !element.open) element.showModal() }}
          onClose={() => setAbstractPaper(null)}>
          <form method="dialog"><button className="theme-button">Close</button></form>
          <h2 id="abstract-title">{abstractPaper.title}</h2>
          <p>{abstractPaper.summary}</p>
        </dialog>
      )}
    </>
  )
}

export default App
