export function nextRamsVersion(existing: { title: string; version: number }[], title: string): number {
  const key = title.trim().toLowerCase()
  const same = existing.filter((doc) => doc.title.trim().toLowerCase() === key)
  if (same.length === 0) return 1
  return Math.max(...same.map((doc) => doc.version)) + 1
}
