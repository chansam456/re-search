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

function App() {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Paper[]>(() => {
    const stored = localStorage.getItem('research:v1:saved')
    return stored ? JSON.parse(stored) : []
  });
  const [showSaved, setShowSaved] = useState(false);

  const [query, setQuery] = useState('')
  const [topic, setTopic] = useState('')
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
      localStorage.setItem('research:v1:saved', JSON.stringify(saved))
    }, [saved])
  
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
  const collection = showSaved ? saved.map(paper => current.get(paper.id) ?? paper) : items
  const topics = [...new Set(collection.flatMap(paper => paper.tags ?? []))].sort()
  const activeTopic = topics.includes(topic) ? topic : ''
  const search = query.trim().toLowerCase()

  const papers = collection.filter(paper => {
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
    <main>
      <header>
        <h1>ReSearch</h1>
        <nav>
          <button aria-pressed={!showSaved} onClick={() => { setShowSaved(false); clearFilters() }}>
            Feed
          </button>
          <button aria-pressed={showSaved} onClick={() => { setShowSaved(true); clearFilters() }}>
            Saved ({saved.length})
          </button>
        </nav>
      </header>

      {!showSaved && error && <p role="alert">{error}</p>}
      {!showSaved && !feed && !error && <p>Loading papers…</p>}
      {!showSaved && feed && (
        <p>Last updated {new Date(feed.generatedAt).toLocaleString()}</p>
      )}

      <div className="filters">
        <input type="search" aria-label="Search papers" placeholder="Search title, abstract, or author"
          value={query} onChange={event => setQuery(event.target.value)} />
        <select aria-label="Filter by topic" value={activeTopic} onChange={event => setTopic(event.target.value)}>
          <option value="">All topics</option>
          {topics.map(name => <option key={name}>{name}</option>)}
        </select>
        <select aria-label="Sort papers" value={sort} onChange={event => setSort(event.target.value)}>
          <option value="ranked">Ranked</option>
          <option value="newest">Newest</option>
        </select>
      </div>

      {showSaved && saved.length === 0 && <p>No saved papers yet.</p>}
      {collection.length > 0 && papers.length === 0 && (
        <p>No matching papers. <button onClick={clearFilters}>Clear filters</button></p>
      )}

      <ul>
        {papers.map(paper => (
          <li key={paper.id}>
            <h2><a href={paper.url}>{paper.title}</a></h2>
            <div className="metadata">
              {paper.publishedAt && (
                <time dateTime={paper.publishedAt}>
                  {new Date(paper.publishedAt).toLocaleDateString(undefined, { dateStyle: 'medium', timeZone: 'UTC' })}
                </time>
              )}
              {paper.categories?.join(' · ')}
              {paper.tags?.map(tag => <span key={tag}>{tag}</span>)}
            </div>
            <p>{paper.authors.join(', ')}</p>
            {paper.summary && (
              <details>
                <summary>Abstract</summary>
                <p>{paper.summary}</p>
              </details>
            )}
            <div className="actions">
              {paper.pdfUrl && <a href={paper.pdfUrl}>PDF</a>}
              <button onClick={() => toggleSave(paper)}>
                {saved.some(item => item.id === paper.id) ? 'Unsave' : 'Save'}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </main>
  )
}

export default App
