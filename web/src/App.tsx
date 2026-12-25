import { useEffect, useState } from 'react'
import './App.css'

type Paper = {
  id: string,
  title: string, 
  authors: string[],
  url: string,
  pdfUrl?: string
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

  // Load the paper feed data
  useEffect(() => {
    async function loadFeed() {
      try {
        const response = await fetch(
          `${import.meta.env.BASE_URL}data/feed.json`
        )

        if (!response.ok) {
          throw new Error(`could not load feed {${response.status}}`)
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

  const papers = showSaved ? saved : (feed?.items ?? [])

  return (
    <main>
      <h1>ReSearch</h1>

      <button onClick={() => setShowSaved(false)}>
        Feed
      </button>

      <button onClick={() => setShowSaved(true)}>
        Saved ({saved.length})
      </button>

      {!showSaved && error && <p role="alert">{error}</p>}

      {!showSaved && !feed && !error && <p>Loading papers...</p>}

      {!showSaved && feed && (
        <p>Last updated {new Date(feed.generatedAt).toLocaleString()}</p>
      )}

      {showSaved && papers.length === 0 && (
        <p>No saved papers yet.</p>
      )}

      <ul>
        {papers.map(paper => (
          <li key={paper.id}>
            <h2>
              <a href={paper.url}>{paper.title}</a>
            </h2>

            <p>{paper.authors.join(', ')}</p>

            {paper.pdfUrl && <a href={paper.pdfUrl}>PDF</a>}

            <button onClick={() => toggleSave(paper)}>
              {saved.some(item => item.id === paper.id)
                ? 'Unsave'
                : 'Save'}
            </button>
          </li>
        ))}
      </ul>
    </main>
  )
}

export default App
