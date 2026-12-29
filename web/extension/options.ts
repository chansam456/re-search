import './options.css'
import { downloadReadingBackup, importReadingBackup } from '../src/lib/readingBackup.ts'
import type { ReadingAction, ReadingSnapshot } from '../src/lib/readingState.ts'
import { seasons } from '../src/lib/reading-tree/leaves.js'
import { DEFAULT_RECENT_DAYS, MAX_RECENT_DAYS, isRecentDays } from '../src/lib/recentHistory.ts'
import { firefoxBrowser } from './browser.ts'
import { createFirefoxReadingStore } from './readingStore.ts'
import { createFirefoxRecentHistory, createRecentDaysPreference } from './recentHistory.ts'

const store = createFirefoxReadingStore(firefoxBrowser)
const recentHistory = createFirefoxRecentHistory(firefoxBrowser)
const recentDays = document.querySelector<HTMLInputElement>('#recent-days')!
const recentDaysGroup = recentDays.closest('fieldset')!
const enableRecent = document.querySelector<HTMLButtonElement>('#enable-recent')!
const accessStatus = document.querySelector('#recent-access-status')!
const readingSettings = document.querySelectorAll<HTMLFieldSetElement>('fieldset[data-reading-settings]')
const recentPreference = createRecentDaysPreference(firefoxBrowser.storage)
const darkMode = document.querySelector<HTMLInputElement>('#dark-mode')!
const mapleSeason = document.querySelector<HTMLSelectElement>('#maple-season')!
const status = document.querySelector('#settings-status')!
const exportButton = document.querySelector<HTMLButtonElement>('#export-reading')!
const importButton = document.querySelector<HTMLButtonElement>('#import-reading')!
const resetButton = document.querySelector<HTMLButtonElement>('#reset-reading')!
const backupInput = document.querySelector<HTMLInputElement>('#reading-backup')!
const replacement = document.querySelector<HTMLDialogElement>('#replace-reading')!
const resetDialog = document.querySelector<HTMLDialogElement>('#confirm-reset')!

mapleSeason.replaceChildren(...seasons.map(season => new Option(season, season)))
recentDays.min = '1'
recentDays.max = String(MAX_RECENT_DAYS)

let snapshot: ReadingSnapshot | undefined
function setControlsDisabled(disabled: boolean) {
  readingSettings.forEach(group => { group.disabled = disabled })
}

function render(next: ReadingSnapshot) {
  snapshot = next
  darkMode.checked = next.theme === 'dark'
  mapleSeason.value = next.season
}

store.subscribe(render)

void store.load().then(initial => {
  if (!snapshot) render(initial)
  setControlsDisabled(false)
}).catch(() => {
  status.textContent = 'Could not load your ReSearch settings. Reopen Preferences to try again.'
})

let lastRecentDays: number | undefined
function renderRecentDays(days: number) {
  lastRecentDays = days
  recentDays.value = String(days)
}

recentPreference.subscribe(renderRecentDays)
void recentPreference.load().then(days => {
  if (lastRecentDays === undefined) renderRecentDays(days)
  recentDaysGroup.disabled = false
}).catch(() => {
  status.textContent = 'Could not load your Recent history setting. Reopen Preferences to try again.'
})

function showHistoryAccess(allowed: boolean) {
  enableRecent.disabled = allowed
  accessStatus.textContent = allowed ? 'Firefox history access is enabled.' : ''
}

function refreshHistoryAccess() {
  void recentHistory.hasPermission().then(showHistoryAccess, () => {
    enableRecent.disabled = false
    accessStatus.textContent = 'Could not check Firefox history access.'
  })
}

recentHistory.subscribe(refreshHistoryAccess)
refreshHistoryAccess()

enableRecent.addEventListener('click', async () => {
  enableRecent.disabled = true
  accessStatus.textContent = ''
  try {
    showHistoryAccess(await recentHistory.requestPermission())
  } catch (error) {
    enableRecent.disabled = false
    accessStatus.textContent = `Firefox could not request history access. ${error instanceof Error ? error.message : String(error)} You can also allow history access under ReSearch → Permissions in Firefox’s Add-ons Manager.`
  }
})

recentDays.addEventListener('change', async () => {
  const days = recentDays.valueAsNumber
  const previous = lastRecentDays ?? DEFAULT_RECENT_DAYS
  if (!isRecentDays(days)) {
    renderRecentDays(previous)
    status.textContent = `Enter a whole number from 1 to ${MAX_RECENT_DAYS} days.`
    return
  }
  recentDaysGroup.disabled = true
  status.textContent = ''
  try {
    await recentPreference.save(days)
    if (lastRecentDays === previous) renderRecentDays(days)
  } catch {
    renderRecentDays(lastRecentDays ?? previous)
    status.textContent = 'Could not save your Recent history setting. Try again.'
  } finally {
    recentDaysGroup.disabled = false
  }
})

async function save(action: ReadingAction) {
  setControlsDisabled(true)
  status.textContent = ''
  const previous = snapshot
  try {
    const saved = await store.dispatch(action)
    if (snapshot === previous) render(saved)
  } catch {
    if (snapshot) render(snapshot)
    status.textContent = 'Could not save your setting. Try again.'
  } finally {
    setControlsDisabled(false)
  }
}

darkMode.addEventListener('change', () => {
  void save({ type: 'set-theme', value: darkMode.checked ? 'dark' : 'light' })
})

mapleSeason.addEventListener('change', () => {
  const value = seasons.find(season => season === mapleSeason.value)
  if (value) void save({ type: 'set-season', value })
})

exportButton.addEventListener('click', () => {
  if (!snapshot) return
  status.textContent = ''
  try {
    downloadReadingBackup(snapshot)
  } catch {
    status.textContent = 'Reading data couldn’t be exported.'
  }
})

function confirmDialog(dialog: HTMLDialogElement, confirmValue: string) {
  dialog.returnValue = ''
  dialog.showModal()
  return new Promise<boolean>(resolve => {
    dialog.addEventListener('close', () => {
      resolve(dialog.returnValue === confirmValue)
    }, { once: true })
  })
}

async function restore(file: File) {
  setControlsDisabled(true)
  status.textContent = ''
  try {
    const imported = await importReadingBackup(store, await file.text(), () => confirmDialog(replacement, 'replace'))
    status.textContent = imported ? 'Reading data imported.' : 'Import canceled.'
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : 'Reading data couldn’t be imported.'
  } finally {
    setControlsDisabled(false)
    importButton.focus()
  }
}

importButton.addEventListener('click', () => backupInput.click())
backupInput.addEventListener('change', () => {
  const file = backupInput.files?.[0]
  backupInput.value = ''
  if (file) void restore(file)
})

resetButton.addEventListener('click', async () => {
  setControlsDisabled(true)
  status.textContent = ''
  try {
    if (await confirmDialog(resetDialog, 'reset')) {
      await store.dispatch({ type: 'reset-reading' })
      status.textContent = 'Reading data reset.'
    }
  } catch {
    status.textContent = 'Could not reset your reading data. Try again.'
  } finally {
    setControlsDisabled(false)
    resetButton.focus()
  }
})
