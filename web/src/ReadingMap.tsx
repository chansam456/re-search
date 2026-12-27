import { useMemo, useState } from 'react'
import type { Paper } from './lib/papers'
import { readingGraph } from './readingGraph'
import './ReadingMap.css'

const colors = new Map([
  ['Language Models', '#4687e3'],
  ['Reinforcement Learning', '#13a38d'],
  ['Efficient Architectures', '#9969dc'],
  ['Personalization', '#db8038'],
  ['Robotics', '#cf5878'],
  ['Multi-agent learning', '#669540'],
  ['Computer vision', '#339cc8'],
])

function topic(paper: Paper) {
  return paper.tags?.[0] ?? 'Other'
}

export default function ReadingMap({ papers }: { papers: Record<string, Paper> }) {
  const [selection, select] = useState('')
  const [preview, setPreview] = useState('')
  const nodes = useMemo(() => Object.values(papers), [papers])
  const { edges, scores, radii, positions, width, height } = useMemo(() => readingGraph(nodes), [nodes])
  if (!nodes.length) {
    return (
      <section className="reading-map" aria-label="Reading map">
        <p className="map-empty">Select <strong>Mark as finished</strong> on a paper to add your first point.</p>
      </section>
    )
  }

  const selected = papers[selection]
  const active = nodes.indexOf(selected)
  const previewScore = scores[active]?.get(nodes.indexOf(papers[preview]))
  const connections = edges.filter(edge => edge.from === active || edge.to === active)
  const topics = [...new Set(nodes.map(topic))]

  function togglePaper(id: string) {
    select(current => current === id ? '' : id)
  }

  return (
    <section className="reading-map" aria-label="Reading map">
      <div className="map-canvas">
        <svg viewBox={`0 0 ${width} ${height}`} aria-label="Finished papers" role="group">
          <defs>
            <marker id="citation-tip" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
              <path d="M0 0 L6 3 L0 6 Z" fill="var(--citation)" />
            </marker>
          </defs>
          {edges.map(({ from, to, citation }) => {
            const a = positions[from]
            const b = positions[to]
            const dx = b.x - a.x
            const dy = b.y - a.y
            const controlX = (a.x + b.x) / 2 - dy * .18
            const controlY = (a.y + b.y) / 2 + dx * .18
            const angle = Math.atan2(b.y - controlY, b.x - controlX)
            const gap = radii[to] + 3
            const curve = `Q${controlX} ${controlY} ${b.x - Math.cos(angle) * gap} ${b.y - Math.sin(angle) * gap}`
            return (
              <path key={`${from}-${to}-${citation}`} fill="none"
                d={`M${a.x} ${a.y} ${citation ? curve : 'L' + b.x + ' ' + b.y}`}
                stroke={citation ? 'var(--citation)' : 'var(--muted)'} strokeWidth={citation ? 1 : .8}
                strokeDasharray={citation ? undefined : '1 4'}
                strokeLinecap="round"
                opacity={active < 0 || from === active || to === active ? .85 : .45}
                markerEnd={citation ? 'url(#citation-tip)' : undefined} />
            )
          })}
          {nodes.map((paper, index) => (
            <g key={paper.id} role="button" tabIndex={0} aria-pressed={active === index}
              aria-label={paper.title} color={colors.get(topic(paper)) ?? '#8994a3'}
              transform={`translate(${positions[index].x} ${positions[index].y})`}
              onMouseEnter={() => setPreview(paper.id)} onMouseLeave={() => setPreview('')}
              onFocus={() => setPreview(paper.id)} onBlur={() => setPreview('')}
              onClick={() => togglePaper(paper.id)}
              onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  togglePaper(paper.id)
                }
              }}>
              <circle r="16" fill="transparent" />
              <circle className="point-glow" style={{ animationDelay: `-${(index * 1.37) % 5}s` }} r={radii[index] * 2.4} fill="currentColor" />
              <circle className="point" r={radii[index]} fill="currentColor" />
            </g>
          ))}
        </svg>
        {papers[preview] && preview !== selected?.id && (
          <p className="map-preview">
            {papers[preview].title}
            {previewScore !== undefined && <strong> · Cosine similarity {previewScore.toFixed(2)}</strong>}
          </p>
        )}
      </div>
      <ul className="map-topics">
        {topics.map(name => <li key={name}><span style={{ background: colors.get(name) ?? '#8994a3' }} />{name}</li>)}
        {edges.some(edge => !edge.citation) && <li>┄ Semantic similarity</li>}
        {edges.some(edge => edge.citation) && <li className="citation-key">→ Cites</li>}
      </ul>
      {selected && (
        <div className="map-details" aria-live="polite">
          <a href={selected.url}>{selected.title} ↗</a>
          <p>{topic(selected)}</p>
          {selected.summary && <details><summary>Abstract</summary><p>{selected.summary}</p></details>}
          {!selected.embedding && <p>Semantic similarity is unavailable for this paper.</p>}
          {connections.length === 0 && <p>No connections yet.</p>}
          {connections.map(({ from, to, citation, score }) => {
            const neighbor = nodes[from === active ? to : from]
            const relation = citation ? (from === active ? 'Cites' : 'Cited by') : 'Similar topic'
            return (
              <div key={relation + neighbor.id}>
                <span>{relation} {score?.toFixed(2)}</span>
                <button onClick={() => { select(neighbor.id); setPreview('') }}>{neighbor.title}</button>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
