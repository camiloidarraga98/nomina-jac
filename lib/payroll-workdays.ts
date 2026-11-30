// Colombian national public holidays under Ley 51 de 1983, arts. 1–2.
export type Workweek = 'monFri' | 'monSat' | 'custom'
const unit = 86_400_000
function easterSunday(year: number) {
  const a = year % 19,
    b = Math.floor(year / 100),
    c = year % 100
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114
  return Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1)
}
function holidays(year: number) {
  const date = (month: number, day: number) => Date.UTC(year, month - 1, day)
  const monday = (ms: number) => ms + ((8 - new Date(ms).getUTCDay()) % 7) * unit
  const easter = easterSunday(year)
  return new Set([
    date(1, 1),
    date(5, 1),
    date(7, 20),
    date(8, 7),
    date(12, 8),
    date(12, 25),
    ...[
      [1, 6],
      [3, 19],
      [6, 29],
      [8, 15],
      [10, 12],
      [11, 1],
      [11, 11]
    ].map(([m, d]) => monday(date(m, d))),
    ...[-3, -2, 43, 64, 71].map((offset) => easter + offset * unit)
  ])
}
export function workingDays(start: string, end: string, schedule: Workweek) {
  if (schedule === 'custom') return null
  const first = Date.parse(start + 'T00:00Z'),
    last = Date.parse(end + 'T00:00Z')
  if (!Number.isFinite(first) || !Number.isFinite(last) || last < first || last - first > 31 * unit)
    throw Error('Indica las fechas de un solo corte.')
  const days = holidays(Number(start.slice(0, 4)))
  let count = 0
  if (start.slice(0, 4) !== end.slice(0, 4)) for (const ms of holidays(Number(end.slice(0, 4)))) days.add(ms)
  for (let ms = first; ms <= last; ms += unit) {
    const weekday = new Date(ms).getUTCDay()
    if (weekday !== 0 && (schedule === 'monSat' || weekday !== 6) && !days.has(ms)) count++
  }
  return count
}
