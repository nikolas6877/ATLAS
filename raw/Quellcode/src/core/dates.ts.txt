// Datums-Hilfen: alle Daten sind ISO-Strings "YYYY-MM-DD" (lokale Kalendertage, keine Zeitzonen-Fallen)
export const pad = (n: number, w = 2) => String(n).padStart(w, '0')
export function parseISO(s: string): { y: number; m: number; d: number } {
  return { y: +s.slice(0, 4), m: +s.slice(5, 7), d: +s.slice(8, 10) }
}
export function toISO(y: number, m: number, d: number): string { return `${pad(y, 4)}-${pad(m)}-${pad(d)}` }
export function dayNumber(s: string): number { const { y, m, d } = parseISO(s); return Math.floor(Date.UTC(y, m - 1, d) / 86400000) }
export function fromDayNumber(n: number): string { const dt = new Date(n * 86400000); return toISO(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()) }
export const addDays = (s: string, n: number) => fromDayNumber(dayNumber(s) + n)
export const diffDays = (a: string, b: string) => dayNumber(a) - dayNumber(b)
export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()
export function addMonths(s: string, n: number): string {
  const { y, m, d } = parseISO(s)
  const t = y * 12 + (m - 1) + n
  const ny = Math.floor(t / 12), nm = ((t % 12) + 12) % 12 + 1
  return toISO(ny, nm, Math.min(d, daysInMonth(ny, nm)))
}
export const monthKey = (s: string) => s.slice(0, 7)
export const monthStart = (key: string) => key + '-01'
export const monthEnd = (key: string) => toISO(+key.slice(0, 4), +key.slice(5, 7), daysInMonth(+key.slice(0, 4), +key.slice(5, 7)))
export const addMonthKey = (key: string, n: number) => monthKey(addMonths(key + '-01', n))
export const weekday = (s: string) => (((dayNumber(s) + 3) % 7) + 7) % 7 // 0 = Montag
export const todayISO = () => { const d = new Date(); return toISO(d.getFullYear(), d.getMonth() + 1, d.getDate()) }
export function monthsBetween(fromKey: string, toKey: string): string[] {
  const out: string[] = []
  let k = fromKey
  for (let i = 0; i < 2400 && k <= toKey; i++) { out.push(k); k = addMonthKey(k, 1) }
  return out
}
// Auswertungsperiode: Kalendermonat (startDay = 1) oder Zahltag-Zyklus (z. B. 15. bis 14.)
export function periodKey(date: string, startDay = 1): string {
  if (startDay <= 1) return monthKey(date)
  return parseISO(date).d >= startDay ? monthKey(date) : addMonthKey(monthKey(date), -1)
}
export function periodRange(key: string, startDay = 1): { from: string; to: string } {
  if (startDay <= 1) return { from: monthStart(key), to: monthEnd(key) }
  const y = +key.slice(0, 4), m = +key.slice(5, 7)
  const from = toISO(y, m, Math.min(startDay, daysInMonth(y, m)))
  const nk = addMonthKey(key, 1), ny = +nk.slice(0, 4), nm = +nk.slice(5, 7)
  return { from, to: addDays(toISO(ny, nm, Math.min(startDay, daysInMonth(ny, nm))), -1) }
}
export function quarterKey(date: string): string { return `${date.slice(0, 4)}-Q${Math.floor((+date.slice(5, 7) - 1) / 3) + 1}` }
export function quarterRange(qk: string): { from: string; to: string } {
  const y = +qk.slice(0, 4), q = +qk.slice(6, 7), m1 = (q - 1) * 3 + 1
  return { from: toISO(y, m1, 1), to: monthEnd(toISO(y, m1 + 2, 1).slice(0, 7)) }
}
export const inRange = (d: string, r: { from: string; to: string }) => d >= r.from && d <= r.to
export const MONTHS_DE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
export const WEEKDAYS_DE = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
export const fmtDE = (s: string) => (s ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}` : '')
export const monthLabel = (key: string) => `${MONTHS_DE[+key.slice(5, 7) - 1]} ${key.slice(0, 4)}`
