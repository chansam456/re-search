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

  return (
    <main>
      <h1>ReSearch</h1>

      {error && <p role="alert">{error}</p>}
      {!feed && !error && <p>Loading papers…</p>}

      {feed && (
        <>
          <p>Last updated {new Date(feed.generatedAt).toLocaleString()}</p>
          <ul>
            {feed.items.map((paper) => (
              <li key={paper.id}>
                <h2><a href={paper.url}>{paper.title}</a></h2>
                <p>{paper.authors.join(', ')}</p>
                {paper.pdfUrl && <a href={paper.pdfUrl}>PDF</a>}
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  )
}

export default App
