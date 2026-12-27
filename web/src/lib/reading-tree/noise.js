export const noise = (i) => {
  const n = Math.sin(i * 74.1 + 31.9) * 6981
  return n - Math.floor(n)
}
