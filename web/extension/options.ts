import './options.css'
import { downloadReadingBackup, importReadingBackup } from '../src/lib/readingBackup.ts'
import type { ReadingAction, ReadingSnapshot } from '../src/lib/readingState.ts'
import { seasons } from '../src/lib/reading-tree/leaves.js'
import { firefoxBrowser } from './browser.ts'
import { createFirefoxReadingStore } from './readingStore.ts'

const store = createFirefoxReadingStore(firefoxBrowser)
const settings = document.querySelectorAll('fieldset')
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

let snapshot: ReadingSnapshot | undefined
function setControlsDisabled(disabled: boolean) {
  settings.forEach(group => { group.disabled = disabled })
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
