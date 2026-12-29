(() => {
  try {
    const preview = JSON.parse(localStorage.getItem('research:startup:v1'))
    if (!preview || (preview.theme !== 'light' && preview.theme !== 'dark') ||
        !Number.isSafeInteger(preview.savedCount) || preview.savedCount < 0) return
    document.documentElement.dataset.theme = preview.theme
    document.documentElement.dataset.savedCount = String(preview.savedCount)
    if (Number.isSafeInteger(preview.finishedCount) && preview.finishedCount >= 0) {
      document.documentElement.dataset.finishedCount = String(preview.finishedCount)
    }
    if (['Spring', 'Summer', 'Fall', 'Winter'].includes(preview.season)) {
      document.documentElement.dataset.season = preview.season
    }
  } catch {
    // Firefox storage still supplies the full state if this cache is unavailable.
  }
})()
