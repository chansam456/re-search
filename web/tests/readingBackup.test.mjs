import assert from 'node:assert/strict'
import { test } from 'node:test'
import { importReadingBackup, parseReadingBackup, serializeReadingBackup } from '../src/lib/readingBackup.ts'
import { createWebReadingStore } from '../src/lib/webReadingStore.ts'

const paper = id => ({
  id, title: id, authors: ['Researcher'], url: 'https://example.org/' + id,
  pdfUrl: 'https://example.org/' + id + '.pdf', references: ['ref'], embedding: [1, 0], embeddingModel: 'test',
})
const backup = {
  version: 1,
  saved: [paper('a'), paper('e')],
  finished: { b: paper('b') },
  negative: [paper('c')],
  editions: { '2026-12-24': [
    { id: 'd', bucket: 'arxiv', reason: 'Reason', score: .5 },
    { id: 'f', bucket: 'scholar', score: .2 },
  ] },
  theme: 'light',
  season: 'Spring',
}

function destination() {
  const values = new Map()
  let writes = 0
  const open = () => createWebReadingStore(() => ({
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => {
      writes++
      values.set(key, value)
    },
  }))
  return { open, store: open(), writes: () => writes }
}

test('backup round-trips all six fields and omits published data', () => {
  const text = serializeReadingBackup({ ...backup, feed: { items: [] }, pool: { papers: {} } })
  assert.deepEqual(JSON.parse(text), backup)
  assert.deepEqual(parseReadingBackup(text), backup)
})

test('export refuses to produce a backup the importer would reject', () => {
  for (const [overrides, error] of [
    [{ version: 2 }, /unsupported/],
    [{ season: undefined }, /season/],
    [{ saved: [{ ...paper('a'), url: 'file:///private' }] }, /saved/],
    [{ editions: { '2026-12-24': [{ id: 'd', score: Infinity }] } }, /editions/],
  ]) {
    assert.throws(() => serializeReadingBackup({ ...backup, ...overrides }), error)
  }
})

test('rejects malformed, incomplete, unsupported, and unsafe backups', () => {
  assert.throws(() => parseReadingBackup('{'), /valid JSON/)
  assert.throws(() => parseReadingBackup('{}'), /missing its version/)
  assert.throws(() => parseReadingBackup(JSON.stringify({ ...backup, version: 2 })), /unsupported/)
  assert.throws(() => parseReadingBackup(JSON.stringify({ ...backup, season: undefined })), /season/)
  for (const patch of [
    { pdfUrl: 'javascript:alert(1)' },
    { url: 'file:///private' },
    { venues: [{ name: 'Venue', year: 2026, track: 'main', url: 'data:text/html,invalid' }] },
  ]) {
    assert.throws(() => parseReadingBackup(JSON.stringify({ ...backup, saved: [{ ...paper('a'), ...patch }] })), /saved/)
  }
})

test('replaces a populated destination only after confirmation and in one write', async () => {
  const { store, open, writes } = destination()
  await store.dispatch({ type: 'set-saved', paper: paper('previous'), value: true })
  const previous = await store.load()
  const notifications = []
  store.subscribe(value => notifications.push(value))

  await assert.rejects(importReadingBackup(store, '{}', () => assert.fail('invalid backup prompted')), /version/)
  assert.equal(await importReadingBackup(store, serializeReadingBackup(backup), () => false), false)
  assert.deepEqual(await store.load(), previous)
  assert.equal(writes(), 1)
  assert.equal(notifications.length, 0)

  assert.equal(await importReadingBackup(store, serializeReadingBackup(backup), () => true), true)
  assert.equal(writes(), 2)
  assert.deepEqual(notifications, [backup])
  assert.deepEqual(await open().load(), backup)
})

test('a clean destination accepts the whole snapshot without prompting', async () => {
  const { store, writes } = destination()
  assert.equal(await importReadingBackup(store, serializeReadingBackup(backup), () => assert.fail('clean destination prompted')), true)
  assert.equal(writes(), 1)
  assert.deepEqual(await store.load(), backup)
})
