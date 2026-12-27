import { noise } from './noise.js'

const { abs, round, floor, ceil, min, max, sqrt } = Math
export const foliage = ['#183e3f', '#25594b', '#397254', '#589454', '#89b958', '#bbd86c', '#e4ed9e']
export const clay = ['#703e39', '#a85136', '#cc6943', '#ec9961', '#ffd79a']

// Rasterize on a shared low-resolution grid, including sloped edges.
export function pixels(w, h) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingEnabled = false
  function box(x, y, width, height, color) {
    ctx.fillStyle = color
    ctx.fillRect(round(x), round(y), round(width), round(height))
  }
  function line(x, y, u, v, color, size = 1) {
    const n = max(1, ceil(max(abs(u - x), abs(v - y))))
    for (let i = 0; i <= n; i++)
      box(x + ((u - x) * i) / n, y + ((v - y) * i) / n, size, size, color)
  }
  function oval(x, y, rx, ry, color) {
    ry = max(1, round(ry))
    for (let j = -ry; j <= ry; j++) {
      const r = round(rx * sqrt(1 - (j / (ry + 0.25)) ** 2))
      box(x - r, y + j, 2 * r + 1, 1, color)
    }
  }
  function polygon(points, color) {
    const ys = points.map((p) => p[1])
    for (let y = ceil(min(...ys)); y <= max(...ys); y++) {
      const xs = []
      points.forEach(([a, b], i) => {
        const [x, v] = points.at(i - 1)
        if (b > y !== v > y) xs.push(a + ((x - a) * (y - b)) / (v - b))
      })
      xs.sort((a, b) => a - b)
      for (let i = 0; i < xs.length; i += 2)
        box(xs[i], y, round(xs[i + 1]) - round(xs[i]) + 1, 1, color)
    }
  }
  // Overlapping clusters with stepped highlights give the trees their mass.
  function bush(x, y, r, seed, colors = foliage) {
    oval(x, y - r * 0.45, r, r * 0.55, colors[1])
    for (let i = 0; i < 26; i++) {
      const u = noise(seed + i) * 1.8 - 0.9
      const a = x + u * r,
        b = y - r * (0.12 + 0.9 * sqrt(1 - u * u) * noise(seed + 90 + i))
      const rad = max(1, r * (0.12 + 0.23 * noise(seed + 200 + i)))
      const k = min(4, max(1, floor(1 + (3 * (y - b)) / r - u * 0.7)))
      oval(a, b, rad, rad * 0.73, colors[k])
      box(a - rad * 0.55, b - rad * 0.45, max(1, rad * 0.65), max(1, rad * 0.23), colors[k + 1])
    }
  }
  function tree(x, y, height, seed, colors = foliage) {
    const r = height * 0.3
    line(x, y, x, y - height * 0.72, '#644b39', max(1, round(height / 18)))
    for (const d of [-1, 1]) {
      line(
        x,
        y - height * 0.21,
        x + d * r * 0.75,
        y - height * 0.57,
        '#775239',
        max(1, round(height / 27)),
      )
      bush(x + d * r * 0.5, y - height * 0.35, r * 0.81, seed + d * 65, colors)
    }
    bush(x, y - height * 0.59, r, seed, colors)
  }
  return { canvas, ctx, w, h, box, line, oval, polygon, bush, tree }
}
