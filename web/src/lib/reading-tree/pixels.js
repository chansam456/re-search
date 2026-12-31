const { abs, round, ceil, min, max, sqrt } = Math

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
  return { canvas, w, h, box, line, oval, polygon }
}
