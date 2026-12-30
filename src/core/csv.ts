// Robuster CSV-Parser (Trennzeichen-Erkennung, Anführungszeichen, BOM) und Zahlen-/Datumsparser für deutsche Bankformate
export function detectDelimiter(text: string): string {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 12)
  let best = ';', bestScore = -1
  for (const d of [';', ',', '\t', '|']) {
    const counts = lines.map((l) => splitLine(l, d).length)
    const mode = counts.sort((a, b) => a - b)[Math.floor(counts.length / 2)] ?? 0
    const score = mode > 1 ? mode * 10 + counts.filter((c) => c === mode).length : 0
    if (score > bestScore) { bestScore = score; best = d }
  }
  return best
}
function splitLine(line: string, d: string): string[] {
  const out: string[] = []; let cur = '', q = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++ } else q = false } else cur += c }
    else if (c === '"') q = true
    else if (c === d) { out.push(cur); cur = '' }
    else cur += c
  }
  out.push(cur); return out
}
export function parseCsv(text: string, delimiter?: string): { rows: string[][]; delimiter: string } {
  const t = text.replace(/^\uFEFF/, '')
  const d = delimiter ?? detectDelimiter(t)
  const rows: string[][] = []
  let cur = '', row: string[] = [], q = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++ } else q = false } else cur += c }
    else if (c === '"') q = true
    else if (c === d) { row.push(cur); cur = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some((x) => x.trim() !== '')) rows.push(row); row = [] }
    else cur += c
  }
  row.push(cur); if (row.some((x) => x.trim() !== '')) rows.push(row)
  return { rows, delimiter: d }
}
/** "1.234,56", "-12,30", "12.30", "(5,00)", "5,00-", "+1 200,00 €" → Cent (null bei Fehler) */
export function parseAmountCents(raw: string | undefined): number | null {
  if (raw == null) return null
  let s = String(raw).trim().replace(/[€$£\s\u00a0]|EUR|USD/gi, '')
  if (!s) return null
  let neg = false
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1) }
  if (s.endsWith('-')) { neg = true; s = s.slice(0, -1) }
  if (s.startsWith('-')) { neg = true; s = s.slice(1) }
  if (s.startsWith('+')) s = s.slice(1)
  const lastC = s.lastIndexOf(','), lastD = s.lastIndexOf('.')
  if (lastC >= 0 && lastD >= 0) { if (lastC > lastD) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, '') }
  else if (lastC >= 0) { s = s.replace(',', '.') }
  else if (lastD >= 0 && /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')
  if (!/^\d*\.?\d+$/.test(s) && !/^\d+\.$/.test(s)) return null
  const v = Math.round(parseFloat(s) * 100 + 1e-9)
  return neg ? -v : v
}
/** TT.MM.JJJJ | TT.MM.JJ | JJJJ-MM-TT[...] | TT/MM/JJJJ → ISO */
export function parseDateISO(raw: string | undefined): string | null {
  if (!raw) return null
  const s = raw.trim()
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  if (m) return ok(+m[1]!, +m[2]!, +m[3]!)
  m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})/.exec(s)
  if (m) return ok(+m[3]!, +m[2]!, +m[1]!)
  m = /^(\d{1,2})[./](\d{1,2})[./](\d{2})\b/.exec(s)
  if (m) return ok(2000 + +m[3]!, +m[2]!, +m[1]!)
  return null
}
function ok(y: number, mo: number, d: number): string | null {
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return null
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
