const paperId = /^(\d{4}\.\d{4,5}|[a-z]+(?:-[a-z]+)*(?:\.[a-z]{2})?\/\d{7})(v\d+)?$/i

export function parseArxivId(value: string) {
  const match = paperId.exec(value)
  if (match) return { id: match[1], versionedId: match[0] }
}
