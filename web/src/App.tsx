import { Fragment, useEffect, useId, useState } from 'react'
import './App.css'
import Maple from './Maple'
import { seasons } from './lib/reading-tree/leaves.js'

import type { Paper, Feed, Bucket, Pool } from './lib/papers'
import { paperSourceUrl } from './lib/papers'
import { buckets } from './lib/ranking'
import { loadFeed, loadCandidatePool } from './lib/feed'
import { isEditionStale, sourceIssueDescriptions, sourceNotices } from './lib/feedStatus'
import { existingEdition } from './lib/history'
import { hydrateReadingSnapshot, publishedPaperResolver } from './lib/readingState'
import type { ReadingSnapshot, ReadingStore } from './lib/readingState'
import { downloadReadingBackup } from './lib/readingBackup'
import { useReadingState } from './useReadingState'
import { arxivPaperId } from './lib/recentHistory'
import type { RecentHistory } from './lib/recentHistory'
import { useRecentHistory } from './useRecentHistory'

const emptyReading = hydrateReadingSnapshot({})

type Publication = { root: URL; feed: Feed; pool?: Pool | null }
const paperViews = ['Suggested', 'Saved', 'Read', 'Less like this'] as const
const extensionViews = ['Suggested', 'Saved', 'Read', 'Recent', 'Less like this'] as const
type View = (typeof extensionViews)[number]

const labels = { scholar: 'Semantic Scholar', conference: 'Conferences', arxiv: 'arXiv' }
const editionDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' })
const refreshTime = new Intl.DateTimeFormat(undefined, {
  year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
})

function FeedNotices({ feed, quota }: { feed: Feed; quota?: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const stale = isEditionStale(feed.editionId, now)
  const notices = sourceNotices(feed, quota)
  const incomplete = notices.some(notice => notice.shortage)
  if (!stale && notices.length === 0) return null
  return (
    <div className="feed-notice" role="status">
      {stale && <p><strong>Edition is out of date.</strong> The next scheduled edition is overdue.</p>}
      {incomplete && <p><strong>Incomplete edition.</strong></p>}
      {notices.length > 0 && <ul>
        {notices.map(({ bucket, shortage, issue }) => (
          <li key={bucket}>
            <strong>{labels[bucket]}.</strong>
            {shortage && ` ${shortage.count} of ${shortage.quota} picks.`}
            {issue && ` ${sourceIssueDescriptions[issue]}`}
          </li>
        ))}
      </ul>}
    </div>
  )
}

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
                  {organizations.map(organization => organization.replace(/,\s*$/, '')).join(' · ')}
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
            // Prevent the label from closing the picker before it clicks the input.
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

function PaperCard({ paper, actions, openedAt, departing, read }: {
  paper: Paper
  actions: React.ReactNode
  openedAt?: number
  departing?: boolean
  read?: boolean
}) {
  const primaryUrl = paperSourceUrl(paper)
  const compact = openedAt === undefined && paper.bucket === 'arxiv' &&
    !paper.authors.length && !paper.publishedAt && !paper.tags?.length && !paper.venues?.length
  return (
    <li className="paper" data-departing={departing || undefined} data-read={read || undefined} data-compact={compact || undefined}>
      {(openedAt !== undefined || paper.publishedAt || paper.tags?.length || paper.venues?.length || paper.bucket) && (
        <div className="metadata">
          {!!paper.tags?.length && (
            <ul className="tags" aria-label="Research topics">
              {paper.tags.map(tag => <li key={tag}>{tag}</li>)}
            </ul>
          )}
          {openedAt !== undefined ? (
            <time dateTime={new Date(openedAt).toISOString()}>
              Opened {new Date(openedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}
            </time>
          ) : paper.publishedAt && (
            <time dateTime={paper.publishedAt}>
              {new Date(paper.publishedAt).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' })}
            </time>
          )}
          {(openedAt !== undefined || paper.bucket && paper.bucket !== 'conference' || !!paper.venues?.length) && (
            <div className="paper-sources">
              {(openedAt !== undefined || paper.bucket && paper.bucket !== 'conference') && (
                <span className="source-chip" data-source={openedAt !== undefined ? 'arxiv' : paper.bucket}>
                  {openedAt !== undefined ? 'arXiv' : labels[paper.bucket!]}
                </span>
              )}
              {paper.venues?.map(venue => (
                <a className="source-chip" data-source="conference" key={venue.url}
                  href={venue.name === 'NeurIPS' ? primaryUrl : venue.url}>
                  {venue.name} {venue.year} · {venue.track}{venue.presentation && ` · ${venue.presentation}`}
                </a>
              ))}
            </div>
          )}
        </div>
      )}
      <h3><a href={primaryUrl}>{paper.title}</a></h3>
      {!!paper.authors.length && <PaperAuthors paper={paper} />}
      {actions}
    </li>
  )
}

function RecentPapers({ history, state, metadataStatus, retry, papers, search, clearSearch, onOpenPreferences, actions }: {
  history: RecentHistory
  state: ReturnType<typeof useRecentHistory>['state']
  metadataStatus: ReturnType<typeof useRecentHistory>['metadataStatus']
  retry: () => void
  papers: Paper[]
  search: string
  clearSearch: () => void
  onOpenPreferences?: () => void
  actions: (paper: Paper) => React.ReactNode
}) {
  const [requesting, setRequesting] = useState(false)
  const [requestError, setRequestError] = useState('')
  const [requestingMetadata, setRequestingMetadata] = useState(false)
  const [metadataError, setMetadataError] = useState('')

  async function enableRecent() {
    setRequesting(true)
    setRequestError('')
    try {
      if (await history.requestPermission()) retry()
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : String(error))
    } finally {
      setRequesting(false)
    }
  }

  async function enableMetadata() {
    setRequestingMetadata(true)
    setMetadataError('')
    try {
      if (await history.requestMetadataPermission()) retry()
    } catch (error) {
      setMetadataError(error instanceof Error ? error.message : String(error))
    } finally {
      setRequestingMetadata(false)
    }
  }

  if (state.status === 'permission') return (
    <div className="empty recent-permission">
      <div className="recent-permission-row">
        <p>ReSearch uses your Firefox history on this device to find arXiv papers you’ve opened.</p>
        <button className="theme-button recent-permission-button" type="button" disabled={requesting} onClick={() => void enableRecent()}>
          {requesting ? 'Requesting access…' : 'Enable Recent'}
        </button>
      </div>
      {requestError && (
        <div className="recent-permission-error" role="alert">
          <p>Firefox could not request history access. {requestError}</p>
          {onOpenPreferences && (
            <button className="text-button" type="button" onClick={onOpenPreferences}>Open ReSearch Preferences</button>
          )}
          <p>You can also allow history access under ReSearch → Permissions in Firefox’s Add-ons Manager.</p>
        </div>
      )}
    </div>
  )
  if (state.status === 'checking') return <p className="empty" role="status">Checking recent history…</p>
  if (state.status !== 'ready') return (
    <p className="empty" role="status">Could not load recent history. <button className="text-button" onClick={retry}>Try again</button></p>
  )
  if (!state.entries.length) return (
    <p className="empty">No arXiv papers opened in the last {state.days === 1 ? 'day' : `${state.days} days`}.</p>
  )

  const metadata = new Map<string, Paper>()
  for (const paper of papers) {
    const id = paper.externalIds?.arxiv || arxivPaperId(paper.url) || (paper.pdfUrl && arxivPaperId(paper.pdfUrl))
    if (id && !metadata.has(id)) metadata.set(id, paper)
  }
  const rows = state.entries.map(entry => {
    const known = metadata.get(entry.arxivId)
    const paper: Paper = known?.title === entry.arxivId && entry.title
      ? { ...known, title: entry.title, authors: known.authors.length ? known.authors : entry.authors ?? [] }
      : known ?? {
        id: `arxiv:${entry.arxivId}`,
        title: entry.title || entry.arxivId,
        authors: entry.authors ?? [],
        url: `https://arxiv.org/abs/${entry.arxivId}`,
        bucket: 'arxiv',
      }
    return { entry, paper }
  }).filter(({ entry, paper }) =>
    [paper.title, entry.arxivId, ...paper.authors].some(field => field.toLowerCase().includes(search)))

  if (!rows.length) return (
    <p className="empty">No matching papers. <button className="text-button" onClick={clearSearch}>Clear search</button></p>
  )
  return (
    <>
      {metadataStatus === 'permission' && (
        <aside className="recent-title-notice" aria-labelledby="recent-title-notice-heading">
          <span className="source-chip" data-source="arxiv" aria-hidden="true">arXiv</span>
          <div className="recent-title-notice-copy">
            <h2 id="recent-title-notice-heading">Show paper titles</h2>
            <p>ReSearch can send arXiv the IDs of papers from your Firefox history that are missing titles. arXiv returns their titles and authors. You can turn this off in the Firefox Add-ons Manager.</p>
          </div>
          <button className="theme-button recent-permission-button" type="button" disabled={requestingMetadata}
            onClick={() => void enableMetadata()}>
            {requestingMetadata ? 'Requesting access…' : 'Allow arXiv title lookup'}
          </button>
        </aside>
      )}
      {metadataError && <p className="empty" role="alert">Firefox could not request arXiv access. {metadataError}</p>}
      {metadataStatus === 'error' && (
        <p className="empty" role="status">Some paper titles are still missing. <button className="text-button" type="button" onClick={retry}>Try again</button></p>
      )}
      <ul className="paper-list">
        {rows.map(({ entry, paper }) => (
          <PaperCard key={entry.arxivId} paper={paper} openedAt={entry.lastVisitedAt} actions={actions(paper)} />
        ))}
      </ul>
    </>
  )
}

function App({ dataRoot, readingStore, openPreferences, startup, recentHistory }: {
  dataRoot: URL
  readingStore: ReadingStore
  openPreferences?: () => Promise<void>
  recentHistory?: RecentHistory
  startup?: {
    theme: ReadingSnapshot['theme']
    savedCount: number
    finishedCount?: number
    season?: ReadingSnapshot['season']
  }
}) {
  const { snapshot, dispatch, storageError } = useReadingState(readingStore)
  const { saved, finished, negative } = snapshot ?? emptyReading
  const theme = snapshot?.theme ?? startup?.theme ?? emptyReading.theme
  const season = snapshot?.season ?? startup?.season ?? emptyReading.season
  const [settingsError, setSettingsError] = useState('')
  const [sources, setSources] = useState<Bucket[]>([])
  const [year, setYear] = useState('')
  const [track, setTrack] = useState('')
  const [presentation, setPresentation] = useState('')
  const [publication, setPublication] = useState<Publication | null>(null)
  const [edition, setEdition] = useState<{ pool: Pool; items: Paper[] } | null>(null)
  const [failedRoot, setFailedRoot] = useState<URL | null>(null)
  const [feedAttempt, retryFeed] = useState(0)
  const activePublication = publication?.root === dataRoot ? publication : null
  const feed = activePublication?.feed
  const pool = activePublication?.pool
  const fallback = Boolean(feed?.candidateUrl && pool === null)
  const error = failedRoot === dataRoot ? 'Could not load the feed' : null
  const [view, setView] = useState<View>('Suggested')
  const recent = useRecentHistory(recentHistory, view === 'Recent')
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
  }, [dataRoot, feedAttempt])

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
    setSettingsError('')
    try {
      downloadReadingBackup(snapshot)
    } catch {
      setSettingsError('Reading data couldn’t be exported.')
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
  const displayPaper = feed ? publishedPaperResolver(feed, pool ?? null) : (paper: Paper) => paper
  const bookmarked = saved.map(displayPaper)
  const finishedPapers = Object.values(finished).map(displayPaper)
  const savedIds = new Set(saved.map(paper => paper.id))
  function paperActions(paper: Paper, recent = false) {
    const isSaved = savedIds.has(paper.id)
    const isRead = Object.hasOwn(finished, paper.id)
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
        <a href={paperSourceUrl(paper)} target="_blank" rel="noreferrer">Source <span aria-hidden="true">↗</span></a>
        {paper.pdfUrl && (
          <a href={paper.pdfUrl} target="_blank" rel="noreferrer">PDF <span aria-hidden="true">↗</span></a>
        )}
        {!recent && (dismissed.has(paper.id) ? (
          <button className="text-button" type="button" disabled={!snapshot} aria-label={`Undo Less like this for ${paper.title}`}
            onClick={() => restoreSuggestion(paper.id)}>Undo</button>
        ) : (
          <button className="text-button" type="button" disabled={!snapshot}
            onClick={() => hideSuggestion(paper)}>
            Less like this
          </button>
        ))}
        {view === 'Suggested' && paper.reason && <RecommendationInfo reason={paper.reason} />}
      </div>
    )
  }
  const paperLists = {
    Suggested: items,
    Saved: bookmarked,
    Read: finishedPapers.toReversed(),
    'Less like this': negative.toReversed().map(displayPaper),
  }
  const topics = [...new Set(Object.values(paperLists).flatMap(list =>
    list.flatMap(paper => paper.tags ?? [])))].sort()
  const activeTopics = selectedTopics.filter(topic => topics.includes(topic))
  const viewPapers = view === 'Recent' ? [] : paperLists[view]
  const counts = buckets.map(key => ({
    key, count: viewPapers.filter(paper => (paper.bucket ?? 'arxiv') === key).length,
  }))
  const search = query.trim().toLowerCase()
  const matchesSearch = (paper: Paper) => [paper.title, paper.summary, ...paper.authors].some(
    field => field?.toLowerCase().includes(search),
  )
  const viewCounts = {
    Saved: snapshot?.saved.length ?? startup?.savedCount ?? 0,
    Read: snapshot ? finishedPapers.length : startup?.finishedCount ?? 0,
    Recent: recent.state.status === 'ready' ? recent.state.entries.length : undefined,
    'Less like this': negative.length,
  }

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
  const activePapers = viewPapers.filter(paper =>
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
          <PaperCard key={paper.id} paper={paper} departing={!activeIds.has(paper.id)}
            read={view === 'Suggested' && Object.hasOwn(finished, paper.id)} actions={paperActions(paper)} />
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

  function showPreferences() {
    setSettingsError('')
    void openPreferences?.().catch(() => setSettingsError('Could not open ReSearch Preferences.'))
  }

  return (
    <>
      <main>
        <header className="masthead">
          {feed && <div className="feed-dates">
            {feed.editionId && <span>Edition <time dateTime={feed.editionId}>
              {editionDate.format(new Date(feed.editionId))}
            </time></span>}
            <span>Last refresh <time dateTime={feed.generatedAt}>
              {refreshTime.format(new Date(feed.generatedAt))}
            </time></span>
          </div>}
          {openPreferences ? (
            <button className="theme-button" type="button" onClick={showPreferences}>
              Preferences
            </button>
          ) : (
            <>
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
            </>
          )}
        </header>
        {settingsError && <p role="alert">{settingsError}</p>}
        {storageError && <p role="status">{storageError}</p>}
        <Maple papers={snapshot?.finished ?? null} previewCount={startup?.finishedCount}
          season={season} dark={theme === 'dark'} />
        <div className="intro">
          <h1>Your research feed</h1>
          <div className="search">
            <span className="search-icon" aria-hidden="true" />
            <input type="search" aria-label="Search papers"
              placeholder={view === 'Recent' ? 'Search titles, arXiv IDs, or authors' : 'Search titles, abstracts, or authors'}
              value={query} onChange={event => setQuery(event.target.value)} />
          </div>
        </div>

        <div className="paper-toolbar">
          <nav className="paper-views" aria-label="Paper lists">
            {(recentHistory ? extensionViews : paperViews).map(option => (
              <button key={option} type="button" aria-pressed={option === view}
                onClick={() => selectView(option)}>
                {option}
                {option !== 'Suggested' && viewCounts[option] !== undefined && (
                  <span className="count" style={{
                    width: `${1.25 + (String(viewCounts[option]).length - 1) * 0.45}rem`,
                  }}>{viewCounts[option]}</span>
                )}
              </button>
            ))}
          </nav>
          {view !== 'Recent' && <div className="filters" aria-label="Paper filters">
            <FilterPicker label="Topics" options={topics.map(name => ({ key: name, name }))}
              selected={activeTopics} onChange={setSelectedTopics} />
            <FilterPicker label="Sources" selected={sources} onChange={setSources}
              options={counts.map(({ key, count }) => ({ key, name: labels[key], count, color: key }))} />
            <FilterPicker label="Sort papers" single selected={[sort]} onChange={([value]) => setSort(value)}
              options={[
                { key: 'ranked', name: view === 'Suggested' ? 'Ranked' : 'List order' },
                { key: 'newest', name: 'Newest' },
              ]} />
          </div>}
        </div>

        {view === 'Recent' && recentHistory && <section className="saved-section" aria-label="Recent arXiv papers">
          <RecentPapers history={recentHistory} state={recent.state} metadataStatus={recent.metadataStatus}
            retry={recent.retry} search={search}
            clearSearch={() => setQuery('')}
            onOpenPreferences={openPreferences && showPreferences}
            actions={paper => paperActions(paper, true)}
            papers={[...bookmarked, ...finishedPapers, ...items, ...(feed?.items ?? []), ...Object.values(pool?.papers ?? {})]} />
        </section>}

        {view === 'Saved' && <section className="saved-section" aria-label="Saved papers">
          {!snapshot && !storageError ? (
            <p className="empty" role="status">Loading saved papers…</p>
          ) : displayedPapers.length === 0 ? (
            <p className="empty">{paperLists['Saved'].length ? <>No matching papers. <button className="text-button" onClick={clearFilters}>Clear filters</button></> : 'Bookmark papers to keep them here for later.'}</p>
          ) : (
            renderPapers(displayedPapers)
          )}
        </section>}

        {view === 'Read' && <section className="saved-section" aria-label="Finished papers">
          {!snapshot && !storageError && startup?.finishedCount !== undefined ? (
            <p className="empty" role="status">Loading finished papers…</p>
          ) : displayedPapers.length === 0 ? (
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
          {feed && <FeedNotices feed={feed} quota={pool?.settings.quota} />}
          {error && <div className="feed-notice">
            <p role="alert">{error}.</p>
            <button className="theme-button" type="button" onClick={() => {
              setFailedRoot(null)
              retryFeed(attempt => attempt + 1)
            }}>Retry feed</button>
          </div>}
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
