import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Paper } from './lib/papers'
import { paintLeaves } from './lib/reading-tree/leaves.js'
import type { Season, TreeNode } from './lib/reading-tree/leaves.js'

type Props = { papers: Record<string, Paper>; season: Season; dark: boolean }

export default function Maple({ papers, season, dark }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const nodes = useMemo(() => Object.values(papers).slice(-500).map(
    (paper, i): TreeNode => ({ paper, i, x: NaN, y: NaN, r: 0 }),
  ), [papers])
  const [hover, setHover] = useState('')
  const [selected, setSelected] = useState('')
  const active = papers[selected] ?? papers[hover]
  const focus = active?.id ?? ''
  const animated = useRef<{ nodes: TreeNode[]; growth: Map<string, number> }>({
    nodes, growth: new Map(),
  })

  useLayoutEffect(() => {
    const element = canvas.current
    const context = element?.getContext('2d')
    if (!element || !context) return
    const prior = animated.current.nodes
    const newest = nodes.at(-1)
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (prior !== nodes) {
      const appended = newest && !prior.some(node => node.paper.id === newest.paper.id)
        && prior.slice(-(nodes.length - 1)).every((node, index, tail) =>
          node.paper.id === nodes[nodes.length - 1 - tail.length + index]?.paper.id)
      animated.current = {
        nodes,
        growth: !reducedMotion && appended ? new Map([[newest.paper.id, performance.now() / 1000]]) : new Map(),
      }
    }
    const { growth } = animated.current
    let frame = 0
    function draw(now: number) {
      if (!element || !context) return
      const width = element.clientWidth
      const height = element.clientHeight
      if (!width || !height) return
      const ratio = window.devicePixelRatio || 1
      const pixelWidth = Math.round(width * ratio)
      const pixelHeight = Math.round(height * ratio)
      if (element.width !== pixelWidth) element.width = pixelWidth
      if (element.height !== pixelHeight) element.height = pixelHeight
      context.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0)
      context.clearRect(0, 0, width, height)
      for (const [id, start] of growth) {
        if (now / 1000 - start >= 1.4) growth.delete(id)
      }
      paintLeaves(context, nodes, 'Autumn Maple', width, height,
        { yaw: 0, zoom: 1, season, focus, growth }, now / 1000, dark)
      if (growth.size) frame = requestAnimationFrame(draw)
    }
    function redraw() {
      cancelAnimationFrame(frame)
      draw(performance.now())
    }
    const observer = new ResizeObserver(redraw)
    observer.observe(element)
    redraw()
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [nodes, season, dark, focus])

  function hit(clientX: number, clientY: number) {
    const rect = canvas.current?.getBoundingClientRect()
    if (!rect) return ''
    let id = ''
    let best = Infinity
    for (const node of nodes) {
      const distance = Math.hypot(clientX - rect.left - node.x, clientY - rect.top - node.y)
      if (distance < Math.max(9, node.r + 4) && distance < best) {
        best = distance
        id = node.paper.id
      }
    }
    return id
  }

  return (
    <section className="maple" aria-label="Reading tree">
      {nodes.length > 0 && (
        <canvas
          ref={canvas}
          aria-label="Maple tree of recently finished papers. The Read view lists all finished papers."
          onPointerMove={event => setHover(hit(event.clientX, event.clientY))}
          onPointerLeave={() => setHover('')}
          onClick={event => {
            const id = hit(event.clientX, event.clientY)
            setSelected(current => current === id ? '' : id)
          }}
        />
      )}
      {active && (
        <div className="maple-paper">
          {selected === active.id ? (
            <>
              <a href={active.url}>{active.title}</a>
              <button className="text-button" type="button" onClick={() => setSelected('')} aria-label="Close paper preview">×</button>
            </>
          ) : active.title}
        </div>
      )}
    </section>
  )
}
