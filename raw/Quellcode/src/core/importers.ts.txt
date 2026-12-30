import { parseAmountCents, parseCsv, parseDateISO } from './csv'
import { norm } from './categorize'
import type { Kind, Sec } from '../shared/types'
import { AtlasError } from '../shared/errors'

export interface ParsedRow { date: string; ts?: string; cents: number; feeCents?: number; taxCents?: number; counterparty: string; purpose: string; counterIban?: string; extId?: string; kind?: Kind; sec?: Sec; currency?: string; raw: string }
export interface Mapping { date?: number; valueDate?: number; amount?: number; debit?: number; credit?: number; payer?: number; payee?: number; counterparty?: number; purpose?: number; iban?: number; status?: number; currency?: number }
export interface CsvAnalysis { delimiter: string; headerIndex: number; header: string[]; body: string[][]; profile: 'trade_republic' | 'generic'; mapping: Mapping; signature: string }

const has = (h: string, words: string[]) => words.some((w) => h.includes(w))
export function autoMapping(header: string[]): Mapping {
  const m: Mapping = {}
  const hs = header.map((h) => h.toLowerCase().trim())
  const find = (pred: (h: string) => boolean) => { const i = hs.findIndex(pred); return i >= 0 ? i : undefined }
  m.date = find((h) => has(h, ['buchungsdatum', 'buchungstag', 'booking date', 'buchungsdat'])) ?? find((h) => h === 'datum' || h === 'date' || h.startsWith('datum')) ?? find((h) => has(h, ['buchung'])) ?? find((h) => has(h, ['valuta', 'wertstellung', 'wert']))
  m.valueDate = find((h) => has(h, ['wertstellung', 'valuta', 'value date']) || h === 'wert')
  m.amount = find((h) => has(h, ['betrag', 'amount', 'umsatz in', 'umsatz (']) && !has(h, ['ursprüng', 'original', 'gebühr']))
  m.debit = find((h) => h === 'soll' || h.startsWith('soll '))
  m.credit = find((h) => h === 'haben' || h.startsWith('haben '))
  m.payer = find((h) => has(h, ['zahlungspflichtig']))
  m.payee = find((h) => has(h, ['zahlungsempfänger', 'zahlungsempfaenger']))
  m.counterparty = find((h) => has(h, ['begünstigter', 'beguenstigter', 'auftraggeber', 'empfänger', 'counterparty', 'name', 'partner'])) 
  if (m.counterparty === m.payer || m.counterparty === m.payee) m.counterparty = undefined
  m.purpose = find((h) => has(h, ['verwendungszweck', 'buchungstext', 'zweck', 'purpose', 'beschreibung', 'description', 'text']))
  m.iban = find((h) => has(h, ['iban', 'kontonummer']))
  m.status = find((h) => h === 'status')
  m.currency = find((h) => has(h, ['währung', 'waehrung', 'currency']))
  return m
}
export function analyzeCsv(text: string): CsvAnalysis {
  const { rows, delimiter } = parseCsv(text)
  if (rows.length < 2) throw new AtlasError('ATL-2001')
  const h0 = rows[0]!.map((x) => x.toLowerCase().trim())
  if (h0.includes('transaction_id') && h0.includes('type') && h0.includes('category')) {
    return { delimiter, headerIndex: 0, header: rows[0]!, body: rows.slice(1), profile: 'trade_republic', mapping: {}, signature: 'trade_republic' }
  }
  let hi = rows.findIndex((r, i) => i < 40 && r.some((c) => /datum|buchung|date|valuta/i.test(c)) && r.some((c) => /betrag|amount|umsatz|soll|haben/i.test(c)))
  if (hi < 0) hi = 0
  const header = rows[hi]!
  return { delimiter, headerIndex: hi, header, body: rows.slice(hi + 1), profile: 'generic', mapping: autoMapping(header), signature: header.map((h) => h.trim().toLowerCase()).join('|') }
}
export function mapRows(body: string[][], m: Mapping): { parsed: ParsedRow[]; bad: number; pending: number } {
  if (m.date == null || (m.amount == null && m.debit == null && m.credit == null)) throw new AtlasError('ATL-2002')
  const parsed: ParsedRow[] = []; let bad = 0, pending = 0
  for (const r of body) {
    if (m.status != null && /vorgemerkt|pending|offen|reserviert/i.test(r[m.status] ?? '')) { pending++; continue }
    const date = parseDateISO(r[m.date!]) ?? (m.valueDate != null ? parseDateISO(r[m.valueDate]) : null)
    let cents: number | null = null
    if (m.amount != null) cents = parseAmountCents(r[m.amount])
    else {
      const d = m.debit != null ? parseAmountCents(r[m.debit]) : null, c = m.credit != null ? parseAmountCents(r[m.credit]) : null
      if (d != null && d !== 0) cents = -Math.abs(d); else if (c != null) cents = Math.abs(c)
    }
    if (!date || cents == null) { bad++; continue }
    let counterparty = ''
    if (m.payer != null || m.payee != null) counterparty = (cents < 0 ? r[m.payee ?? -1] : r[m.payer ?? -1]) ?? ''
    if (!counterparty && m.counterparty != null) counterparty = r[m.counterparty] ?? ''
    parsed.push({ date, cents, counterparty: counterparty.trim(), purpose: (m.purpose != null ? r[m.purpose] ?? '' : '').replace(/\s+/g, ' ').trim(), counterIban: m.iban != null ? (r[m.iban] ?? '').replace(/\s/g, '') || undefined : undefined, currency: m.currency != null ? r[m.currency] || undefined : undefined, raw: r.join(';') })
  }
  if (!parsed.length) throw new AtlasError('ATL-2003')
  return { parsed, bad, pending }
}
const euro = (s: string | undefined) => { const v = parseFloat(String(s ?? '').replace(',', '.')); return isFinite(v) ? Math.round(v * 100 + (v < 0 ? -1e-9 : 1e-9)) : 0 }
const TR_KIND: Record<string, Kind> = { BUY: 'trade', SELL: 'trade', FREE_RECEIPT: 'trade', DIVIDEND: 'dividend', INTEREST_PAYMENT: 'interest', KINDERGELD_BONUS: 'bonus', BENEFITS_SAVEBACK: 'bonus', STOCKPERK: 'bonus', TAX_OPTIMIZATION: 'tax', CARD_TRANSACTION: 'expense' }
/** Trade-Republic-Export (Spalten: datetime, category, type, symbol, shares, price, amount, fee, tax, transaction_id …) */
export function parseTradeRepublic(header: string[], body: string[][]): { parsed: ParsedRow[]; bad: number } {
  const ix = (n: string) => header.findIndex((h) => h.trim().toLowerCase() === n)
  const I = { dt: ix('datetime'), date: ix('date'), type: ix('type'), name: ix('name'), sym: ix('symbol'), shares: ix('shares'), price: ix('price'), amount: ix('amount'), fee: ix('fee'), tax: ix('tax'), id: ix('transaction_id'), desc: ix('description'), cn: ix('counterparty_name'), ci: ix('counterparty_iban'), ref: ix('payment_reference'), ac: ix('asset_class') }
  const parsed: ParsedRow[] = []; let bad = 0
  for (const r of body) {
    const g = (i: number) => (i >= 0 ? (r[i] ?? '').trim() : '')
    const dt = g(I.dt) || g(I.date), date = parseDateISO(dt)
    if (!date) { bad++; continue }
    const type = g(I.type).toUpperCase()
    const kind: Kind = TR_KIND[type] ?? (type.startsWith('TRANSFER') ? 'transfer' : 'bonus')
    const shares = parseFloat(g(I.shares)) || 0, price = parseFloat(g(I.price)) || undefined
    let sec: Sec | undefined
    if (type === 'BUY' || type === 'SELL' || type === 'FREE_RECEIPT') sec = { isin: g(I.sym), name: g(I.name) || undefined, assetClass: g(I.ac) || undefined, shares, price, type: type === 'BUY' ? 'buy' : type === 'SELL' ? 'sell' : 'receipt' }
    else if (type === 'DIVIDEND') sec = { isin: g(I.sym), name: g(I.name) || undefined, shares: 0, type: 'dividend' }
    parsed.push({ date, ts: dt, cents: euro(g(I.amount)), feeCents: euro(g(I.fee)) || undefined, taxCents: euro(g(I.tax)) || undefined, counterparty: g(I.cn) || g(I.name) || (type === 'BUY' || type === 'SELL' ? g(I.sym) : 'Trade Republic'), purpose: g(I.desc) || g(I.ref), counterIban: g(I.ci).replace(/\s/g, '') || undefined, extId: g(I.id) || undefined, kind, sec, raw: `${type}|${g(I.sym)}|${g(I.amount)}` })
  }
  if (!parsed.length) throw new AtlasError('ATL-2003')
  return { parsed, bad }
}
/** Fingerabdruck für Zeilen ohne eindeutige ID */
export function fingerprint(accountId: string, p: Pick<ParsedRow, 'date' | 'cents' | 'counterparty' | 'purpose'>): string {
  return `${accountId}|${p.date}|${p.cents}|${norm(p.counterparty).slice(0, 40)}|${norm(p.purpose).slice(0, 80)}`
}
/**
 * Doppelerkennung: Zeilen mit ID werden über die ID erkannt. Zeilen ohne ID als Multimenge je Fingerabdruck:
 * Enthält die Datei n gleiche Zeilen und es existieren schon m (< n), werden n − m ergänzt. So bleiben zwei echte,
 * gleiche Buchungen am selben Tag erhalten, und ein Re-Import erzeugt nichts doppelt.
 */
export function planImport(existingKeys: Set<string>, existingFpCount: Map<string, number>, accountId: string, rows: ParsedRow[]): { add: { row: ParsedRow; key: string }[]; skipped: number } {
  const add: { row: ParsedRow; key: string }[] = []; let skipped = 0
  const seen = new Map<string, number>()
  for (const row of rows) {
    if (row.extId) {
      const key = `${accountId}|x|${row.extId}`
      if (existingKeys.has(key)) { skipped++; continue }
      add.push({ row, key }); continue
    }
    const fp = fingerprint(accountId, row), k = seen.get(fp) ?? 0
    seen.set(fp, k + 1)
    if (k < (existingFpCount.get(fp) ?? 0)) { skipped++; continue }
    add.push({ row, key: `${fp}#${k}` })
  }
  return { add, skipped }
}
