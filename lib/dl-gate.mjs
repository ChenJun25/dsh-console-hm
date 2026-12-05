
const manualCounts = new Map()

export function nextManualAttempt(kind) {
  const k = String(kind || 'dl')
  const n = (manualCounts.get(k) || 0) + 1
  manualCounts.set(k, n)
  return n
}

export function manualAttemptOf(kind) {
  return manualCounts.get(String(kind || 'dl')) || 0
}

export function resetManualAttempt(kind) {
  manualCounts.delete(String(kind || 'dl'))
}

export function manualSourcePlan(attempt) {
  void attempt
  return { ids: null }
}
