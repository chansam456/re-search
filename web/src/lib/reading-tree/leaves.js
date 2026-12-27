import { pixels } from './pixels.js'
import { noise } from './noise.js'

export const trees = ['Reading Oak', 'Autumn Maple', 'Mountain Pine']
export const leafy = [...trees, 'Poppy Pot']
const { sin, cos, PI, sqrt, min, max, round, abs } = Math
const clamp = (x) => min(1, max(0, x))
const wood = ['#573a31', '#855238', '#b57946', '#d79f62']
const oak = ['#194e43', '#296849', '#40834b', '#66a449', '#94be50', '#c2d969', '#e4eb88']
const fern = ['#194e3d', '#296547', '#448050', '#69a04a', '#91ba54', '#bfd36b', '#dee789']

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
function tree(p, n, g, sway, add) {
  const cx = 120,
    Y = 133
  const height = 0.44 + 0.56 * g,
    spread = 0.36 + 0.64 * g
  const point = (x, y) => [cx + x * spread + (sway * y) / 100, Y - height * y]
  const trunk = [
    [0, 0],
    [-3, 22],
    [2, 39],
    [-5, 59],
    [2, 79],
    [-2, 97],
    [4, 110],
  ].map((q) => point(...q))
  const width = 3 + 11 * g
  limb(p, trunk, width)
  for (const d of [-1, 1]) limb(p, [point(-1, 11), point(d * 8, 3), point(d * 21, 0)], width * 0.48)
  // Branch origins follow the bends of the main stem.
  const tips = [
    [6, 4, 110],
    [3, -31, 92],
    [2, 34, 80],
    [2, -53, 61],
    [4, 31, 103],
    [3, -50, 81],
    [2, 60, 65],
    [1, -72, 48],
    [4, -23, 112],
    [3, 56, 88],
    [1, 79, 49],
    [2, -25, 65],
    [2, 16, 60],
    [3, -76, 72],
    [3, 79, 72],
    [1, 50, 44],
    [1, -46, 42],
    [4, 8, 87],
    [5, 49, 110],
    [3, -59, 101],
    [2, -95, 57],
    [2, 94, 64],
    [2, -5, 52],
    [4, 22, 95],
    [2, 43, 63],
  ]
  const groups = distribute(
    n,
    [
      0, 3, 6, 10, 15, 21, 28, 36, 45, 55, 66, 78, 91, 105, 120, 136, 153, 171, 190, 210, 231, 253,
      276, 300, 325,
    ],
  )
  const clusters = []
  groups.forEach((ids, j) => {
    if (!ids.length) return
    const [base, dx, dy] = tips[j]
    const [a, b] = trunk[base]
    let [x, y] = point(dx, dy)
    const reach = j === 0 ? 1 : min(1, 0.58 + sqrt(ids.length) * 0.14)
    x = a + (x - a) * reach
    y = b + (y - b) * reach
    if (j)
      limb(
        p,
        [
          [a, b],
          [a + (x - a) * 0.39, b + (y - b) * 0.22],
          [a + (x - a) * 0.72, b + (y - b) * 0.73],
          [x, y],
        ],
        1 + min(5, sqrt(ids.length) * 0.73),
      )
    const r = min(23, 8 - 4 * g + sqrt(ids.length) * 3.5)
    clusters.push({ ids, x, y, r, j })
  })
  for (const { ids, x, y, r, j } of clusters) {
    if (ids.length > 7) {
      p.oval(x, y, r * 0.81, r * 0.52, oak[0])
      p.oval(x - 1, y - 2, r * 0.75, r * 0.5, oak[1])
    }
    ids.forEach((id, k) => {
      const a = k * 2.4 + j * 2 + 0.7
      const dist = r * sqrt((k + 0.7) / ids.length)
      const u = x + cos(a) * dist,
        v = y + sin(a) * dist * 0.74
      if (ids.length <= 12 || k % 3 === 1) p.line(x, y, u, v, wood[1])
      const shade = round(clamp(0.51 - sin(a) * 0.31 - cos(a) * 0.1 + noise(id) * 0.17) * 4)
      add(id, u, v, sin(id * 7 + 1) > 0 ? 1 : -1, 6.4 - 2.5 * g + noise(id + 44) * 1.6, shade, oak)
    })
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

const pine = ['#113b3d', '#14544c', '#1e7060', '#329079', '#62ad85', '#9cca90', '#d4df96']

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

function mountainPine(p, n, g, sway, add) {
  const h = 43 + 76 * g
  const axis = (t) => [120 + sway * t * t, 133 - h * t]
  limb(p, [axis(0), axis(0.26), axis(0.58), axis(1)], 3 + 7 * g)
  for (const d of [-1, 1]) limb(p, [axis(0.08), [120 + d * (5 + 10 * g), 133]], 2 + 2 * g)
  const starts = [0, 4, 12, 28, 62, 124, 230]
  // Allocate later papers toward the longer, lower boughs.
  const tiers = starts.map(() => [])
  let active = 0
  for (let i = 0; i < n; i++) {
    const first = starts[active] === i
    if (first) active++
    const j = first ? active - 1 : Math.floor(active * sqrt(noise(i + 39)))
    tiers[j].push(i)
  }
  const total = starts.reduce((sum, start) => sum + clamp((n - start) / max(1, start * 0.38)), 0)
  tiers.forEach((ids, j) => {
    if (!ids.length) return
    const f = (j + 0.48) / (total + 0.36)
    const [a, b] = axis(1 - f * 0.79)
    const spread = (7 + g * 4 + f * (16 + 56 * g)) * min(1, 0.29 + 0.17 * sqrt(ids.length))
    const fall = 5 + f * (4 + 10 * g)
    if (j === 0) add(ids[0], ...axis(1), 1, 6, 4, pine)
    for (const d of [-1, 1]) {
      const side = ids.slice(j === 0 ? 1 : 0).filter((_, i) => i % 2 === (d === 1 ? 1 : 0))
      if (!side.length) continue
      const length = spread * (0.88 + 0.21 * noise(j * 7 + d))
      const at = (t) => [
        a + d * length * t,
        b + fall * (t * 1.65 - t ** 4 * 0.82) + d * sin(j) * 1.7 * t,
      ]
      const mid = at(0.58),
        end = at(1)
      if (side.length > 12) {
        p.polygon(
          [[a, b - 5], mid, end, [end[0] - d * 6, end[1] + 1], [mid[0], mid[1] + 3], [a, b + 4]],
          pine[0],
        )
      }
      limb(p, [[a, b], mid, end], 1 + g * 2)
      side.forEach((id, i) => {
        const t = (i + 0.52) / side.length
        const [x, y] = at(t)
        const offset = sin(i * 2.4) * min(5, side.length * 0.45) + noise(id) * 2
        const shade = round(clamp(0.42 - offset * 0.069 + 0.18 * noise(id) - 0.12 * f) * 4)
        add(id, x, y + offset, d, 5 + noise(id) * 2, shade, pine, j)
      })
    }
  })
}

function needles(p, x, y, d, r, k) {
  for (let i = -2; i <= 2; i++) {
    const len = r * (1 - 0.16 * abs(i))
    const u = x + d * len * cos(i * 0.55 + 0.26),
      v = y - len * sin(i * 0.55 + 0.26)
    p.line(x, y, u, v, pine[k], 2)
    p.line(x, y - 1, u, v - 1, pine[k + 1])
  }
  p.line(x - d * 2, y + 1, x + d * r * 0.72, y - r * 0.36, pine[k + 2])
}

function blossom(p, x, y, r, d, k) {
  const colors =
    k % 3 === 1
      ? ['#aa3919', '#de501a', '#fa7a1b', '#ffb533', '#ffdc60']
      : ['#bc4c0e', '#eb7110', '#ff9c0a', '#ffc020', '#ffe372']
  const petal = (points, color) =>
    p.polygon(
      points.map(([u, v]) => [x + d * r * u, y + r * v]),
      colors[color],
    )
  petal(
    [
      [-0.9, -0.83],
      [-0.77, -1.16],
      [-0.34, -1.16],
      [-0.16, -1.46],
      [0.33, -1.46],
      [0.53, -1],
      [0.84, -1.15],
      [0.6, -0.24],
      [0, 0],
    ],
    1,
  )
  petal(
    [
      [-0.55, -1.27],
      [-0.2, -1.51],
      [0.28, -1.51],
      [0.49, -1.22],
      [0.05, -0.3],
    ],
    3,
  )
  petal(
    [
      [-1, -0.97],
      [-0.84, -1.14],
      [-0.58, -1.14],
      [0.35, -0.15],
      [0, 0],
      [-0.68, -0.33],
    ],
    4,
  )
  petal(
    [
      [0, 0],
      [-0.37, -0.41],
      [-0.48, -0.98],
      [0.05, -0.87],
      [0.4, -0.39],
      [0.79, -1.19],
      [1, -1.19],
      [0.82, -0.48],
      [0.35, -0.08],
    ],
    2,
  )
  petal(
    [
      [0, 0],
      [0.31, -0.23],
      [0.72, -0.48],
      [0.38, -0.05],
    ],
    0,
  )
  p.box(x - 2, y, 5, 2, fern[2])
}

function planter(p, n, g, sway, add) {
  const half = round(20 + 32 * g),
    Y = 105
  const stems = [
    [0, 0, 0],
    [12, -38, 16],
    [31, 42, 23],
    [74, 21, 7],
    [125, -66, 34],
    [195, -21, 25],
    [305, 69, 17],
    [420, 56, 37],
  ]
  for (const [i, [start, dx, drop]] of stems.entries()) {
    if (n <= start) continue
    const f = start ? clamp((n - start) / min(14, 4 + start * 0.09)) : 1
    const x = 120 + dx * (0.56 + 0.44 * g) + sway + sin(i * 4 + 1) * 5
    const y = Y - (42 + 37 * g - drop) * (0.48 + 0.52 * f)
    const a = 120 + dx * 0.42
    const b = x + (i % 2 ? 1 : -1) * 4
    p.line(a, Y, b, y + (Y - y) * 0.4, fern[1], 2)
    p.line(b, y + (Y - y) * 0.4, x, y, fern[2], 2)
    if (f < 0.69) {
      p.oval(x, y - 4, 3, 6, fern[3])
      p.oval(x, y - 6, 2, 3, '#ffb21e')
    } else blossom(p, x, y, (10 + 2 * sin(i * 8)) * f, i % 2 ? 1 : -1, i)
  }
  const groups = distribute(
    n,
    Array.from({ length: 25 }, (_, i) => round(i * i * 0.79 + i * 2)),
  )
  groups.forEach((ids, j) => {
    if (!ids.length) return
    const fan = ((j * 0.618034 + 0.354) % 1) * 2 - 1
    const a = 120 + fan * half * 0.72
    const span = fan * (12 + 32 * g) + (noise(j + 16) - 0.5) * 11
    const h =
      min(49, 7 + sqrt(ids.length) * 7) * (1 - abs(fan) * 0.39) * (0.82 + 0.26 * noise(j + 100))
    const pos = (t) => [a + span * t + sway * t * 0.4, Y - 2 - h * t * (1.48 - 0.48 * t)]
    let prev = pos(0)
    ids.forEach((id, k) => {
      const t = 0.13 + (0.87 * (k + 1)) / max(2, ids.length)
      const [x, y] = pos(t)
      p.line(...prev, x, y, fern[1])
      const dir = k % 2 ? -1 : 1
      const r = (5.5 - 2 * g) * (1 - 0.3 * t)
      add(id, x + dir * r * 0.66, y - r * 0.52, dir, r, round(1 + t * 2 + noise(id)), fern)
      prev = [x, y]
    })
  })
  p.oval(120, Y, half - 2, 3, '#67402b')
  for (let j = 0; j < 32; j++) {
    const a = half - 2 - round(j * 0.23)
    p.box(120 - a, Y + j, a * 2, 1, '#a84b32')
    p.box(120 - a, Y + j, a * 1.69, 1, '#d67447')
    p.box(122 - a, Y + j, 3, 1, '#ed965d')
  }
  p.box(120 - half, Y, 2 * half, 8, '#ad5034')
  p.box(120 - half, Y, 2 * half, 5, '#e88954')
  p.box(120 - half, Y, 2 * half, 2, '#ffbe78')
  for (let j = -half + 11; j < half - 8; j += 8) {
    for (const d of [-1, 1]) p.line(120 + j, 125, 120 + j + d * 4, 121, '#ffcf8a', 2)
  }
}

export function paintLeaves(c, nodes, style, W, H, view, t, dark) {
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
      if (u < 3 || v < 4 || u >= p.w - 3 || v > (style === 'Poppy Pot' ? 101 : 140)) continue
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
  if (trees.includes(style)) {
    const season = seasons.includes(view.season) ? view.season : 'Fall'
    const isMaple = style === 'Autumn Maple'
    p.oval(120, 133, 25 + 30 * g, 4, isMaple ? ground[season] : '#80a550')
    const draw = [tree, redMaple, mountainPine][trees.indexOf(style)]
    draw(p, n, g, sway, add, palettes[season])
  } else planter(p, n, g, sway, add)
  leaves.sort((a, b) => b.tier - a.tier || a.k - b.k || a.node.i - b.node.i)
  const fresh = []
  for (const leaf of leaves) {
    const { node, u, v, d, r, k, colors } = leaf
    const start = view.growth.get(node.paper.id)
    const age = start === undefined ? 1 : clamp((t - start) / 1.4)
    const size = round(r * (1 - (1 - min(1, age * 2)) ** 3))
    const focused = node.paper.id === view.focus
    if (style === 'Autumn Maple' && size) mapleLeaf(p, u, v, d, size, k, colors)
    else if (colors === pine) needles(p, u, v, d, size, k)
    else
      for (let i = -size; i <= size; i++) {
        const a = round(sqrt(max(0, size * size - i * i)) * 0.68)
        const y = v - round(i * (0.14 + 0.69 * noise(node.i + 75)))
        p.box(u + d * i, y - a, 1, a + 1, colors[k + 1])
        p.box(u + d * i, y + 1, 1, a, colors[k])
      }
    if (focused || age < 1)
      fresh.push({ ...leaf, r: focused && style === 'Autumn Maple' ? size : size * (1 + 0.45 * sin(PI * age)), focused })
  }
  // Keep a small highlight at each paper's own anchor, even in dense foliage.
  for (const { u, v, k, colors } of leaves) p.box(u, v, 1, 1, colors[k + 1])
  // Redraw the active leaf last so the changed color stays visible in dense foliage.
  fresh.sort((a, b) => Number(a.focused) - Number(b.focused))
  for (const { u, v, r, d, k, colors, focused } of fresh) {
    if (style === 'Autumn Maple') {
      const size = round(r)
      if (size) mapleLeaf(p, u, v, d, size, focused ? 0 : k, focused ? highlightedMaple : colors)
      continue
    }
    p.oval(u, v, r + 1, r, '#ffe07b')
    p.line(u - d * r, v + r * 0.5, u + d * r, v - r * 0.5, '#a57526')
  }
  c.imageSmoothingEnabled = false
  c.drawImage(p.canvas, ox, oy, p.w * scale, p.h * scale)
}
