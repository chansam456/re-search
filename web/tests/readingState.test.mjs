import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createWebReadingStore, readingStorageKey } from '../src/lib/webReadingStore.ts'

const paper = id => ({ id, title: id, authors: [], url: 'https://example.org/' + id })

function fixture(entries) {
  const values = new Map(entries)
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
  return { values, open: () => createWebReadingStore(() => storage) }
}

test('migrates six legacy fields and preserves them across actions and reload', async () => {
  const saved = [paper('b'), paper('a')]
  const finished = { c: paper('c') }
  const negative = [paper('d')]
  const editions = { '2026-12-24': [{ id: 'e', bucket: 'scholar', reason: 'Reason', score: .5 }] }
  const legacy = [
    ['research:v1:saved', JSON.stringify(saved)],
    ['research:finished', JSON.stringify(finished)],
    ['research:negative', JSON.stringify(negative)],
    ['research:editions', JSON.stringify(editions)],
    ['research:v1:theme', 'light'],
    ['research:v1:maple-season', '"Spring"'],
  ]
  const { open, values } = fixture(legacy)
  const store = open()
  assert.deepEqual(await store.load(), { version: 1, saved, finished, negative, editions, theme: 'light', season: 'Spring' })
  assert.equal(values.has(readingStorageKey), false)
  const notifications = []
  const unsubscribe = store.subscribe(snapshot => notifications.push(snapshot))
  await store.dispatch({ type: 'set-saved', paper: saved[0], value: true })
  assert.equal(notifications.length, 0)
  await Promise.all([
    store.dispatch({ type: 'set-saved', paper: paper('f'), value: true }),
    store.dispatch({ type: 'set-read', paper: paper('g'), value: true }),
    store.dispatch({ type: 'set-dismissed', paper: negative[0], value: false }),
  ])
  unsubscribe()
  await store.dispatch({ type: 'set-season', value: 'Winter' })
  assert.equal(notifications.length, 3)
  assert.deepEqual(await open().load(), {
    version: 1, saved: [...saved, paper('f')], finished: { ...finished, g: paper('g') },
    negative: [], editions, theme: 'light', season: 'Winter',
  })
  for (const [key, value] of legacy) assert.equal(values.get(key), value)
})

test('corruption defaults only the affected fields, and a versioned snapshot takes precedence', async () => {
  const { open, values } = fixture([
    ['research:v1:saved', '{'], ['research:finished', '[]'],
    ['research:negative', JSON.stringify([paper('a')])], ['research:editions', '{"day":[]}'],
    ['research:v1:theme', '"light"'], ['research:v1:maple-season', '"Unknown"'],
  ])
  assert.deepEqual(await open().load(), {
    version: 1, saved: [], finished: {}, negative: [paper('a')], editions: {}, theme: 'dark', season: 'Fall',
  })
  values.set(readingStorageKey, JSON.stringify({ version: 1, saved: 'invalid', theme: 'light' }))
  assert.deepEqual(await open().load(), {
    version: 1, saved: [], finished: {}, negative: [], editions: {}, theme: 'light', season: 'Fall',
  })
})

test('unavailable storage still allows in-session changes and reports the write failure', async () => {
  const store = createWebReadingStore(() => { throw new Error('unavailable') })
  assert.deepEqual((await store.load()).saved, [])
  const notifications = []
  store.subscribe(snapshot => notifications.push(snapshot))
  await assert.rejects(store.dispatch({ type: 'set-saved', paper: paper('a'), value: true }), /could not be saved/)
  assert.deepEqual((await store.load()).saved, [paper('a')])
  assert.deepEqual(notifications[0].saved, [paper('a')])
})

test('a change from a second tab preserves the latest saved papers', async () => {
  const { open } = fixture([])
  const first = open()
  const second = open()
  await second.load()
  await first.dispatch({ type: 'set-saved', paper: paper('a'), value: true })
  await second.dispatch({ type: 'set-theme', value: 'light' })
  const reloaded = await open().load()
  assert.deepEqual(reloaded.saved, [paper('a')])
  assert.equal(reloaded.theme, 'light')
})

test('the next action retries a failed write with the session changes intact', async () => {
  const values = new Map()
  let writable = false
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => {
      if (!writable) throw new Error('unavailable')
      values.set(key, value)
    },
  }
  const store = createWebReadingStore(() => storage)
  const action = { type: 'set-saved', paper: paper('a'), value: true }
  await assert.rejects(store.dispatch(action), /could not be saved/)
  writable = true
  await store.dispatch(action)
  assert.deepEqual((await createWebReadingStore(() => storage).load()).saved, [paper('a')])
})
