import { pixels } from './pixels.js'
import { noise } from './noise.js'

const { sin, cos, PI, sqrt, min, max, round, abs } = Math
const clamp = (x) => min(1, max(0, x))
const wood = ['#573a31', '#855238', '#b57946', '#d79f62']

// A new shoot takes the next paper. Older shoots continue to fill in
// without moving earlier papers to a different branch.
function distribute(count, starts) {
  const shoots = starts.map(() => [])
  let active = 0
  for (let i = 0; i < count; i++) {
    const newShoot = i === starts[active]
    if (newShoot) active++
    const j = newShoot ? active - 1 : Math.floor(noise(i + 173) * active)
    shoots[j].push(i)
  }
  return shoots
}
function limb(p, path, w) {
  for (let j = 1; j < path.length; j++) {
    const [x, y] = path[j - 1],
      [a, b] = path[j]
    const size = max(1, round(w * (1 - (0.68 * (j - 1)) / path.length)))
    const d = Math.floor(size / 2)
    p.line(x - d, y - d, a - d, b - d, wood[0], size)
    if (size > 1) p.line(x - d, y - d, a - d, b - d, wood[1], size - 1)
    if (size > 3) p.line(x - d, y - d, a - d, b - d, wood[2], max(1, round(size * 0.27)))
  }
}
const palettes = {
  Spring: ['#833c58', '#bd5871', '#df7885', '#f69998', '#ffb7af', '#ffdbca', '#fff2da'],
  Summer: ['#15433c', '#206449', '#388649', '#65a843', '#95c749', '#c3df63', '#f0f68d'],
  Fall: ['#801638', '#bd1e2b', '#e6381c', '#fa651d', '#ff9821', '#ffcb32', '#fff08a'],
  Winter: ['#304767', '#47698a', '#688faf', '#8dbacf', '#b1dce7', '#dbf3fc', '#ffffff'],
}
const highlightedMaple = ['#393383', '#8378ed', '#dcd7ff']
export const seasons = Object.keys(palettes)
const ground = { Spring: '#a2bd60', Summer: '#78a34a', Fall: '#be9045', Winter: '#c2dbe6' }

// Draw continuous facets along the bends, widening into buttress roots at ground level.
function mapleTrunk(p, point, g) {
  const bark = (color, path) => p.polygon(path.map(([x, h]) => point(x, h)), color)
  bark('#482c30', [
    [-24,0], [-13,4], [-6,10], [-3,21], [-5,33], [-16,49], [-15,65],
    [-5,82], [12,93], [18,111], [16,91], [0,79], [-8,64], [-5,51],
    [9,35], [11,20], [9,11], [14,5], [24,1], [10,1], [4,3], [-2,-2], [-10,0],
  ])
  bark('#855039', [
    [-20,1], [-10,5], [-4,11], [-1,21], [-3,33], [-14,49], [-13,65],
    [-4,81], [14,92], [-1,79], [-10,64], [-8,50], [6,34], [7,21],
    [6,10], [12,4], [18,2], [7,4], [3,7], [-3,0], [-6,1], [-1,9], [-9,3],
  ])
  bark('#bb7948', [
    [-14,3], [-6,8], [0,19], [-1,32], [-12,49], [-12,63], [-9,50],
    [3,33], [3,20], [0,11], [-5,6],
  ])
  if (g > 0.25) {
    bark('#583236', [[-4,0], [2,10], [5,24], [5,12], [2,6]])
    bark('#da9654', [[-6,5], [0,12], [2,20], [2,13]])
    bark('#583236', [[-9,47], [0,37], [4,24], [0,33]])
  }
}

// A low fork, a winding central leader and light, spreading secondary branches.
function redMaple(p, n, g, sway, add, maple) {
  const point = (x, h) => [
    120 + x * (0.36 + 0.64 * g) + (sway * h) / 110,
    133 - h * (0.4 + 0.6 * g),
  ]
  const trunk = [
    [0, 0],
    [6, 19],
    [3, 33],
    [-10, 49],
    [-12, 65],
    [-3, 80],
    [14, 92],
    [18, 111],
  ].map(([x, y]) => point(x, y))
  // Each spray has a parent joint, an elbow and a crown center.
  const sprays = [
    [7, 18, 111, 17, 112],
    [4, -32, 78, -32, 94],
    [2, 32, 53, 46, 72],
    [5, 21, 86, 49, 97],
    [3, -47, 57, -65, 66],
    [5, -12, 98, -8, 113],
    [2, 48, 40, 78, 52],
    [4, -39, 79, -60, 85],
    [3, -31, 55, -38, 68],
    [6, 39, 93, 70, 80],
    [1, -39, 32, -74, 41],
    [5, 4, 79, 14, 87],
    [3, -57, 62, -89, 58],
    [2, 55, 45, 61, 58],
    [4, -34, 83, -48, 102],
    [5, 28, 86, 35, 93],
    [3, -12, 58, -12, 73],
    [2, 28, 47, 37, 58],
    [1, -42, 37, -51, 49],
    [2, 58, 46, 92, 44],
    [4, -65, 70, -82, 76],
    [6, 55, 87, 84, 68],
    [3, -29, 52, -29, 58],
    [4, 6, 68, 14, 69],
  ]
  const groups = distribute(
    n,
    sprays.map((_, j) => (j * (j + 3)) / 2),
  )
  const crowns = []
  groups.forEach((ids, j) => {
    if (!ids.length) return
    const [joint, ex, ey, tx, ty] = sprays[j]
    const [a, b] = trunk[joint]
    const reach = min(1, 0.53 + 0.14 * sqrt(ids.length))
    const grow = ([x, y]) => [a + (x - a) * reach, b + (y - b) * reach]
    const [x, y] = grow(point(tx, ty))
    const [u, v] = grow(point(ex, ey))
    if (j)
      limb(
        p,
        [
          [a, b],
          [(a + u) / 2, (b + v) / 2 + 3],
          [u, v],
          [x, y],
        ],
        1 + min(4, sqrt(ids.length) * 0.83),
      )
    const r = min(22, 6 + sqrt(ids.length) * 3.45)
    crowns.push({ x, y, r, ids, j })
  })
  mapleTrunk(p, point, g)
  for (const { x, y, r, ids, j } of crowns) {
    if (ids.length >= 9) {
      p.oval(x, y + 1, r * 0.83, r * 0.45, maple[0])
      p.oval(x, y - 2, r * 0.77, r * 0.4, maple[1])
    }
    ids.forEach((id, i) => {
      const a = i * 2.4 + j * 3.1 + 0.5
      const dist = r * sqrt((i + 0.7) / ids.length)
      const u = x + dist * cos(a),
        v = y + dist * sin(a) * 0.65
      if (ids.length < 11 || i % 3 === 0) p.line(x, y, u, v + 2, wood[1])
      // Local patches of color, with brighter tips at the top of each spray.
      const warmth = 0.46 + 0.29 * cos(j * 2.4) + (65 - y) * 0.002
      const tone = round(4 * clamp(warmth - sin(a) * 0.2 + (noise(id) - 0.5) * 0.49))
      add(id, u, v, id % 2 ? 1 : -1, 7.4 - 3.1 * g + noise(id + 4), tone, maple)
    })
  }
}

// Lobed leaves keep a shaded underside and a sunlit edge even on small saplings.
function mapleLeaf(p, x, y, d, r, k, maple) {
  for (let i = -r; i <= r; i++) {
    const u = abs(i) / r
    const tip = u < 0.28 ? 1.27 - u * 2 : u < 0.62 ? 0.4 + u * 0.79 : u < 0.76 ? 0.26 : 0.46
    const base = u < 0.68 ? 0.71 - u * 0.41 : 0.28 - (u - 0.68) * 1.2
    const top = round(tip * r),
      bottom = round(base * r),
      mid = y + round(i * d * 0.22)
    p.box(x + i, mid - top, 1, top + bottom + 1, maple[k])
    p.box(x + i, mid - top, 1, top + round(bottom * 0.35), maple[k + 1])
    if (i * d < 0) p.box(x + i, mid - top, 1, 1, maple[k + 2])
  }
}

export function paintLeaves(c, nodes, W, H, view, t, dark) {
  const p = pixels(240, 150),
    n = nodes.length
  const g = clamp(Math.log(n / 5) / Math.log(100))
  const sway = sin(view.yaw) * 8
  const scale = min(W / p.w, H / p.h) * view.zoom
  const ox = (W - p.w * scale) / 2,
    oy = (H - p.h * scale) / 2
  const leaves = []
  const occupied = new Set()
  function add(id, x, y, d, r, k, colors, tier = 0) {
    // Let overlapping leaves fan out so their centers remain selectable.
    for (let j = 0; j < 400; j++) {
      const u = round(x + sqrt(j) * cos(j * 2.4)),
        v = round(y + sqrt(j) * sin(j * 2.4))
      const key = v * p.w + u
      if (u < 3 || v < 4 || u >= p.w - 3 || v > 140) continue
      if (occupied.has(key)) continue
      if (
        j < 110 &&
        [1, -1, p.w, -p.w, p.w + 1, p.w - 1, 1 - p.w, -1 - p.w].some((offset) =>
          occupied.has(key + offset),
        )
      )
        continue
      occupied.add(key)
      const node = nodes[id]
      node.x = ox + (u + 0.5) * scale
      node.y = oy + (v + 0.5) * scale
      node.r = r * scale
      leaves.push({ node, u, v, d, r, k, colors, tier })
      return
    }
  }
  p.oval(120, 136, 39 + 29 * g, 4, dark ? '#141c19' : '#ded6bf')
  const season = seasons.includes(view.season) ? view.season : 'Fall'
  p.oval(120, 133, 25 + 30 * g, 4, ground[season])
  redMaple(p, n, g, sway, add, palettes[season])
  leaves.sort((a, b) => b.tier - a.tier || a.k - b.k || a.node.i - b.node.i)
  const fresh = []
  for (const leaf of leaves) {
    const { node, u, v, d, r, k, colors } = leaf
    const start = view.growth.get(node.paper.id)
    const age = start === undefined ? 1 : clamp((t - start) / 1.4)
    const size = round(r * (1 - (1 - min(1, age * 2)) ** 3))
    const focused = node.paper.id === view.focus
    if (size) mapleLeaf(p, u, v, d, size, k, colors)
    if (focused || age < 1)
      fresh.push({ ...leaf, r: focused ? size : size * (1 + 0.45 * sin(PI * age)), focused })
  }
  // Keep a small highlight at each paper's own anchor, even in dense foliage.
  for (const { u, v, k, colors } of leaves) p.box(u, v, 1, 1, colors[k + 1])
  // Redraw the active leaf last so the changed color stays visible in dense foliage.
  fresh.sort((a, b) => Number(a.focused) - Number(b.focused))
  for (const { u, v, r, d, k, colors, focused } of fresh) {
    const size = round(r)
    if (size) mapleLeaf(p, u, v, d, size, focused ? 0 : k, focused ? highlightedMaple : colors)
  }
  c.imageSmoothingEnabled = false
  c.drawImage(p.canvas, ox, oy, p.w * scale, p.h * scale)
}
