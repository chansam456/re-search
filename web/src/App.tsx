import { useEffect, useState } from 'react'
import './App.css'

type Paper = {
  id: string,
  title: string,
  authors: string[],
  url: string,
  pdfUrl?: string
  summary?: string
  publishedAt?: string
  categories?: string[]
  tags?: string[]
  score?: number
}

type Feed = {
  generatedAt: string,
  items: Paper[]
}

const finishedStorageKey = 'research:finished'

function App() {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Paper[]>(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('research:v1:saved') ?? '[]')
      return Array.isArray(stored) ? stored : []
    } catch {
      return []
    }
  });

  const [finished, setFinished] = useState<Record<string, Paper>>(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(finishedStorageKey) ?? '{}')
      return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {}
    } catch {
      return {}
    }
  })

  const [query, setQuery] = useState('')
  const [topic, setTopic] = useState('')
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const stored = localStorage.getItem('research:v1:theme')
      if (stored === 'light' || stored === 'dark') return stored
    } catch {
      // Use the system preference when storage is unavailable.
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  })

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem('research:v1:theme', theme)
    } catch {
      // The current tab can still switch themes.
    }
  }, [theme])

  const [sort, setSort] = useState('ranked')

  // Load the paper feed data
  useEffect(() => {
    async function loadFeed() {
      try {
        const response = await fetch(
          `${import.meta.env.BASE_URL}data/feed.json`
        )

        if (!response.ok) {
          throw new Error(`could not load feed (${response.status})`)
        }

        const data: Feed = await response.json()
        setFeed(data)
      } catch(error) {
        setError(error instanceof Error ? error.message : 'could not load the feed')
      }
    }

    void loadFeed()
  }, [])

  // Update saved papers in localStorage
  useEffect(() => {
      try {
      localStorage.setItem('research:v1:saved', JSON.stringify(saved))
    } catch {
      // Bookmarks remain usable in this tab when browser storage is unavailable.
    }
    }, [saved])
  
  useEffect(() => {
    try {
      localStorage.setItem(finishedStorageKey, JSON.stringify(finished))
    } catch {
      // The reading list remains usable in this tab when browser storage is unavailable.
    }
  }, [finished])

  function toggleFinished(paper: Paper) {
    setFinished(previous => {
      if (!Object.hasOwn(previous, paper.id)) {
        return { ...previous, [paper.id]: paper }
      }

      const next = { ...previous }
      delete next[paper.id]
      return next
    })
  }

  function finishedButton(paper: Paper) {
    const label = Object.hasOwn(finished, paper.id) ? 'Mark as unread' : 'Mark as finished'

    return (
      <button className="text-button" type="button" aria-label={`${label}: ${paper.title}`}
        onClick={() => toggleFinished(paper)}>
        {label}
      </button>
    )
  }

  // Toggling save property
  function toggleSave(paper: Paper) {
    setSaved(previous => {
      const isSaved = previous.some(item => item.id === paper.id)

      if (isSaved) {
        return previous.filter(item => item.id !== paper.id)
      }

      return [...previous, paper]
    })
  }

  const items = feed?.items ?? []
  const current = new Map(items.map(paper => [paper.id, paper]))
  const bookmarked = saved.map(paper => current.get(paper.id) ?? paper)
  const finishedPapers = Object.values(finished).map(paper => current.get(paper.id) ?? paper)
  const savedIds = new Set(saved.map(paper => paper.id))
  const topics = [...new Set(items.flatMap(paper => paper.tags ?? []))].sort()
  const activeTopic = topics.includes(topic) ? topic : ''
  const search = query.trim().toLowerCase()

  const papers = items.filter(paper => {
    if (activeTopic && !paper.tags?.includes(activeTopic)) return false
    return [paper.title, paper.summary, ...paper.authors].some(
      field => field?.toLowerCase().includes(search),
    )
  })

  papers.sort((a, b) => {
    if (sort === 'ranked') {
      const difference = (b.score ?? 0) - (a.score ?? 0)
      if (difference) return difference
    }
    const aTime = a.publishedAt ? Date.parse(a.publishedAt) : 0
    const bTime = b.publishedAt ? Date.parse(b.publishedAt) : 0
    return bTime - aTime || a.id.localeCompare(b.id)
  })

  function clearFilters() {
    setQuery('')
    setTopic('')
  }

  return (
    <>
      <main>
        <header className="masthead">
          {feed && <span className="refresh-time">Updated {new Date(feed.generatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>}
          <button className="theme-button" type="button" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? 'Light mode' : 'Dark mode'}
          </button>
        </header>
        <div className="intro">
          <h1>Your research feed</h1>
          <div className="search">
            <span className="search-icon" aria-hidden="true" />
            <input type="search" aria-label="Search papers" placeholder="Search titles, abstracts, or authors"
              value={query} onChange={event => setQuery(event.target.value)} />
          </div>
        </div>

        <section className="saved-section" aria-labelledby="saved-heading">
          <div className="section-heading">
            <h2 id="saved-heading">Saved papers</h2>
            <span className="count">{saved.length}</span>
          </div>
          {bookmarked.length === 0 ? (
            <p className="empty">Bookmark papers to keep them here for later.</p>
          ) : (
            <ul className="saved-list">
              {bookmarked.map(paper => (
                <li key={paper.id} className="saved-card">
                  <div>
                    <a className="saved-title" href={paper.url}>{paper.title}</a>
                    <p className="authors">{paper.authors.join(', ')}</p>
                    {finishedButton(paper)}
                  </div>
                  <button className="icon-button is-saved" type="button" aria-label={`Remove bookmark for ${paper.title}`}
                    title="Remove bookmark" onClick={() => toggleSave(paper)}>
                    <span className="bookmark-icon" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="saved-section" aria-labelledby="finished-heading">
          <div className="section-heading">
            <h2 id="finished-heading">Finished papers</h2>
            <span className="count">{finishedPapers.length}</span>
          </div>
          {finishedPapers.length === 0 ? (
            <p className="empty">Papers you mark as finished will appear here.</p>
          ) : (
            <ul className="saved-list">
              {finishedPapers.map(paper => (
                <li key={paper.id} className="saved-card">
                  <div>
                    <a className="saved-title" href={paper.url}>{paper.title}</a>
                    <p className="authors">{paper.authors.join(', ')}</p>
                    {finishedButton(paper)}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="new-heading">
          <div className="feed-heading">
            <div className="section-heading">
              <h2 id="new-heading">New papers</h2>
              {feed && <span className="count">{papers.length}</span>}
            </div>
            <div className="filters">
              <select aria-label="Filter by topic" value={activeTopic} onChange={event => setTopic(event.target.value)}>
                <option value="">All topics</option>
                {topics.map(name => <option key={name}>{name}</option>)}
              </select>
              <select aria-label="Sort papers" value={sort} onChange={event => setSort(event.target.value)}>
                <option value="ranked">Ranked</option>
                <option value="newest">Newest</option>
              </select>
            </div>
          </div>

          {error && <p className="empty" role="alert">{error}</p>}
          {!feed && !error && <p className="empty" role="status">Loading papers…</p>}
          {feed && papers.length === 0 && (
            <div className="empty">
              {items.length ? <>No matching papers. <button className="text-button" onClick={clearFilters}>Clear filters</button></> : 'No papers in the feed yet.'}
            </div>
          )}
          <ul className="paper-list">
            {papers.map(paper => {
              const isSaved = savedIds.has(paper.id)
              return (
                <li key={paper.id} className="paper">
                  <div className="paper-top">
                    <div className="metadata">
                      <span className="source">arXiv</span>
                      {paper.publishedAt && (
                        <time dateTime={paper.publishedAt}>
                          {new Date(paper.publishedAt).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' })}
                        </time>
                      )}
                      {paper.categories?.length ? <span>{paper.categories.join(' / ')}</span> : null}
                    </div>
                    <button type="button" className={`icon-button${isSaved ? ' is-saved' : ''}`}
                      aria-label={`Bookmark ${paper.title}`} aria-pressed={isSaved}
                      title={isSaved ? 'Remove bookmark' : 'Bookmark paper'} onClick={() => toggleSave(paper)}>
                      <span className="bookmark-icon" aria-hidden="true" />
                    </button>
                  </div>
                  <h3><a href={paper.url}>{paper.title}</a></h3>
                  <p className="authors">{paper.authors.join(', ')}</p>
                  {!!paper.tags?.length && <ul className="tags">{paper.tags.map(tag => <li key={tag}>{tag}</li>)}</ul>}
                  <div className="paper-actions">
                    {paper.summary && (
                      <details>
                        <summary>Abstract</summary>
                        <p>{paper.summary}</p>
                      </details>
                    )}
                    {paper.pdfUrl && <a className="pdf-link" href={paper.pdfUrl}>PDF <span aria-hidden="true">↗</span></a>}
                    {finishedButton(paper)}
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      </main>
    </>
  )
}

export default App
