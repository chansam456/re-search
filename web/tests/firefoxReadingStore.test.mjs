import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createFirefoxReadingStore, createReadingMessageHandler } from '../extension/readingStore.ts'
import { importReadingBackup, serializeReadingBackup } from '../src/lib/readingBackup.ts'
import { readingStorageKey } from '../src/lib/readingState.ts'
import { createWebReadingStore } from '../src/lib/webReadingStore.ts'

const paper = (id, embedding = [1, 0]) => ({
  id, title: id, authors: [], url: 'https://example.org/' + id, embedding, embeddingModel: 'test',
})

function firefox({ beforeWrite = async () => {} } = {}) {
  const listeners = new Set()
  const data = {}
  const storage = {
    local: {
      async get(key) {
        return { [key]: structuredClone(data[key]) }
      },
      async set(items) {
        await beforeWrite(items)
        const changes = Object.fromEntries(Object.entries(items).map(([key, value]) => [
          key, { oldValue: structuredClone(data[key]), newValue: structuredClone(value) },
        ]))
        Object.assign(data, structuredClone(items))
        for (const listener of listeners) listener(changes, 'local')
      },
    },
    onChanged: {
      addListener: listener => listeners.add(listener),
      removeListener: listener => listeners.delete(listener),
    },
  }
  let handle = createReadingMessageHandler(storage.local)
  const runtime = { sendMessage: async message => handle(structuredClone(message)) }
  return {
    open: () => createFirefoxReadingStore({ runtime, storage }),
    restart: () => { handle = createReadingMessageHandler(storage.local) },
    emit: (changes, area) => { for (const listener of listeners) listener(changes, area) },
  }
}

test('concurrent tabs acknowledge committed writes, share changes, and survive a background restart', async () => {
  const blocked = Promise.withResolvers()
  const firstWriteStarted = Promise.withResolvers()
  let writes = 0
  const browser = firefox({
    async beforeWrite() {
      if (++writes === 1) {
        firstWriteStarted.resolve()
        await blocked.promise
      }
    },
  })
  const first = browser.open()
  const second = browser.open()
  const notifications = []
  const unsubscribe = second.subscribe(snapshot => notifications.push(snapshot))
  let acknowledged = false
  const save = first.dispatch({ type: 'set-saved', paper: paper('saved'), value: true }).then(() => {
    acknowledged = true
  })
  await firstWriteStarted.promise
  const read = second.dispatch({ type: 'set-read', paper: paper('read'), value: true })
  try {
    assert.deepEqual((await second.load()).saved, [])
    assert.equal(acknowledged, false)
    assert.equal(writes, 1)
  } finally {
    blocked.resolve()
  }
  await Promise.all([save, read])
  assert.equal(notifications.length, 2)
  assert.deepEqual(notifications[0].saved, [paper('saved')])
  assert.deepEqual(notifications[1].finished, { read: paper('read') })

  const unchanged = { oldValue: notifications[1], newValue: notifications[1] }
  browser.emit({ [readingStorageKey]: unchanged }, 'local')
  browser.emit({ [readingStorageKey]: { newValue: {} } }, 'sync')
  assert.equal(notifications.length, 2)
  unsubscribe()
  browser.restart()
  assert.deepEqual(await browser.open().load(), notifications[1])
  await first.dispatch({ type: 'set-theme', value: 'light' })
  assert.equal(notifications.length, 2)
})

test('a rejected write leaves the stored snapshot intact and later messages keep running', async () => {
  let writes = 0
  const browser = firefox({
    async beforeWrite() {
      if (++writes === 1) throw new Error('Storage full')
    },
  })
  const first = browser.open()
  const second = browser.open()
  await assert.rejects(first.dispatch({ type: 'set-saved', paper: paper('failed'), value: true }), /Storage full/)
  await second.dispatch({ type: 'set-saved', paper: paper('saved'), value: true })
  assert.deepEqual((await first.load()).saved, [paper('saved')])
})

test('reset clears stored reading data and keeps the latest appearance preferences', async () => {
  const browser = firefox()
  const settings = browser.open()
  const tab = browser.open()
  await tab.dispatch({
    type: 'replace',
    snapshot: {
      version: 1,
      saved: [paper('saved')],
      finished: { read: paper('read') },
      negative: [paper('dismissed')],
      editions: { '2026-12-24': [{ id: 'previous' }] },
      theme: 'dark',
      season: 'Winter',
    },
  })
  const themeChange = tab.dispatch({ type: 'set-theme', value: 'light' })
  const reset = settings.dispatch({ type: 'reset-reading' })
  await themeChange
  const expected = { version: 1, saved: [], finished: {}, negative: [], editions: {}, theme: 'light', season: 'Winter' }
  assert.deepEqual(await reset, expected)
  browser.restart()
  assert.deepEqual(await browser.open().load(), expected)
})

test('two tabs use the first committed order even when a reading signal changes between selections', async () => {
  const editionId = '2026-12-24'
  const a = paper('a')
  const b = paper('b', [0, 1])
  const pool = {
    editionId, papers: { a, b }, lists: { arxiv: ['a', 'b'], scholar: [], conference: [] },
    settings: {
      quota: 1, venues: [], venueMinimum: 0, exploration: 0, negativePenalty: 0, historyDays: 7,
      weights: { arxiv: [1, 0, 0, 0], scholar: [1, 0, 0, 0], conference: [1, 0, 0, 0] },
    },
  }
  const action = { type: 'open-publication', feed: { editionId, items: [a] }, pool }
  const browser = firefox()
  const first = browser.open()
  const second = browser.open()
  const [initial, , later] = await Promise.all([
    first.dispatch(action),
    second.dispatch({ type: 'set-saved', paper: b, value: true }),
    second.dispatch(action),
  ])
  assert.deepEqual(initial.editions[editionId].map(choice => choice.id), ['a'])
  assert.deepEqual(later.editions[editionId], initial.editions[editionId])
  assert.deepEqual(later.saved.map(paper => paper.id), [b.id])
  assert.deepEqual(later.saved[0].embedding, b.embedding)
})

test('imports all website fields and asks before replacing a concurrent save', async () => {
  const legacy = new Map([
    ['research:v1:saved', JSON.stringify([paper('old-saved')])],
    ['research:finished', JSON.stringify({ 'old-read': paper('old-read') })],
    ['research:negative', JSON.stringify([paper('old-dismissed')])],
    ['research:editions', JSON.stringify({ '2026-12-24': [{ id: 'old-choice', bucket: 'arxiv' }] })],
    ['research:v1:theme', 'light'],
    ['research:v1:maple-season', '"Winter"'],
  ])
  const website = createWebReadingStore(() => ({ getItem: key => legacy.get(key) ?? null, setItem: (key, value) => legacy.set(key, value) }))
  const original = await website.load()
  const backup = serializeReadingBackup(original)
  const browser = firefox()
  const first = browser.open()
  const second = browser.open()
  assert.deepEqual((await first.load()).saved, [])

  const save = second.dispatch({ type: 'set-saved', paper: paper('concurrent'), value: true })
  const declined = importReadingBackup(first, backup, () => false)
  await save
  assert.equal(await declined, false)
  assert.deepEqual((await first.load()).saved, [paper('concurrent')])
  await assert.rejects(importReadingBackup(first, '{"version":2}', () => assert.fail('prompted on invalid backup')), /unsupported/)
  assert.deepEqual((await first.load()).saved, [paper('concurrent')])
  assert.equal(await importReadingBackup(first, backup, () => true), true)
  browser.restart()
  assert.deepEqual(await browser.open().load(), original)
})
