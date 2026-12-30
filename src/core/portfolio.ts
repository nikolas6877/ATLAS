import type { Doc, Tx } from '../shared/types'
import { diffDays, todayISO, addDays } from './dates'
import { xirr } from './finmath'

export interface PriceAnchor { date: string; price: number; src: 'trade' | 'valuation' | 'total' }
export interface Lot { shares: number; costCents: number; date: string }
export interface PosState { isin: string; shares: number; lots: Lot[]; realizedCents: number; dividendsCents: number; feesCents: number; taxCents: number; investedCents: number; proceedsCents: number }

const secTxs = (doc: Doc, accountId?: string): Tx[] => doc.transactions.filter((t) => t.sec && t.sec.isin && (!accountId || t.accountId === accountId) && (t.sec.type === 'buy' || t.sec.type === 'sell' || t.sec.type === 'receipt' || t.sec.type === 'dividend')).sort((a, b) => (a.date + (a.ts ?? '') < b.date + (b.ts ?? '') ? -1 : 1))

/** FIFO-Ledger bis einschließlich `upTo`. Einstand enthält Kaufgebühren; Gratis-Zugänge haben Einstand 0. */
export function ledger(doc: Doc, upTo?: string, accountId?: string): Map<string, PosState> {
  const pos = new Map<string, PosState>()
  const get = (isin: string) => { let p = pos.get(isin); if (!p) { p = { isin, shares: 0, lots: [], realizedCents: 0, dividendsCents: 0, feesCents: 0, taxCents: 0, investedCents: 0, proceedsCents: 0 }; pos.set(isin, p) } return p }
  for (const t of secTxs(doc, accountId)) {
    if (upTo && t.date > upTo) break
    const s = t.sec!, p = get(s.isin)
    if (s.type === 'buy' || s.type === 'receipt') {
      const cost = s.type === 'buy' ? -(t.amountCents + (t.feeCents ?? 0)) : 0
      p.lots.push({ shares: s.shares, costCents: cost, date: t.date }); p.shares += s.shares; p.investedCents += cost; p.feesCents += -(t.feeCents ?? 0)
    } else if (s.type === 'sell') {
      let toSell = -s.shares, costUsed = 0
      while (toSell > 1e-9 && p.lots.length) {
        const lot = p.lots[0]!
        if (lot.shares <= toSell + 1e-9) { costUsed += lot.costCents; toSell -= lot.shares; p.lots.shift() }
        else { const part = lot.costCents * (toSell / lot.shares); costUsed += part; lot.costCents -= part; lot.shares -= toSell; toSell = 0 }
      }
      const proceeds = t.amountCents + (t.feeCents ?? 0)
      p.realizedCents += proceeds - costUsed; p.proceedsCents += proceeds; p.shares += s.shares
      p.feesCents += -(t.feeCents ?? 0); p.taxCents += -(t.taxCents ?? 0)
    } else if (s.type === 'dividend') { p.dividendsCents += t.amountCents + (t.taxCents ?? 0) }
  }
  for (const p of pos.values()) if (Math.abs(p.shares) < 1e-8) p.shares = 0
  return pos
}

/** Kurs-Stützpunkte je ISIN aus Käufen/Verkäufen und eigenen Bewertungen; Gesamtbewertungen werden anteilig auf Einzelkurse verteilt. */
export function buildAnchors(doc: Doc): Map<string, PriceAnchor[]> {
  const m = new Map<string, PriceAnchor[]>()
  const push = (isin: string, a: PriceAnchor) => { if (!m.has(isin)) m.set(isin, []); m.get(isin)!.push(a) }
  for (const t of secTxs(doc)) if ((t.sec!.type === 'buy' || t.sec!.type === 'sell') && t.sec!.price && t.sec!.price > 0) push(t.sec!.isin, { date: t.date, price: t.sec!.price, src: 'trade' })
  for (const v of doc.valuations) {
    if (v.isin === 'TOTAL') continue
    if (v.price && v.price > 0) push(v.isin, { date: v.date, price: v.price, src: 'valuation' })
    else if (v.valueCents != null) { const sh = ledger(doc, v.date).get(v.isin)?.shares ?? 0; if (sh > 0) push(v.isin, { date: v.date, price: v.valueCents / 100 / sh, src: 'valuation' }) }
  }
  for (const l of m.values()) l.sort((a, b) => (a.date < b.date ? -1 : 1))
  for (const v of doc.valuations.filter((x) => x.isin === 'TOTAL' && x.valueCents != null).sort((a, b) => (a.date < b.date ? -1 : 1))) {
    const L = ledger(doc, v.date); let sum = 0; const parts: [string, number, number][] = []
    for (const p of L.values()) if (p.shares > 0) { const pr = priceFrom(m, p.isin, v.date)?.price; if (pr) { sum += pr * p.shares; parts.push([p.isin, pr, p.shares]) } }
    if (sum > 0) { const f = (v.valueCents! / 100) / sum; for (const [isin, pr] of parts) push(isin, { date: v.date, price: pr * f, src: 'total' }) }
  }
  for (const l of m.values()) l.sort((a, b) => (a.date < b.date ? -1 : 1))
  return m
}
export interface PriceInfo { price: number; quality: 'exact' | 'interpolated' | 'before' | 'stale'; ageDays: number }
export function priceFrom(anchors: Map<string, PriceAnchor[]>, isin: string, date: string): PriceInfo | null {
  const l = anchors.get(isin); if (!l?.length) return null
  if (date <= l[0]!.date) return { price: l[0]!.price, quality: date === l[0]!.date ? 'exact' : 'before', ageDays: diffDays(l[0]!.date, date) }
  const last = l[l.length - 1]!
  if (date >= last.date) return { price: last.price, quality: date === last.date ? 'exact' : 'stale', ageDays: diffDays(date, last.date) }
  let lo = 0, hi = l.length - 1
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (l[mid]!.date <= date) lo = mid; else hi = mid }
  const a = l[lo]!, b = l[hi]!
  if (a.date === date) return { price: a.price, quality: 'exact', ageDays: 0 }
  const w = diffDays(date, a.date) / diffDays(b.date, a.date)
  const price = a.price * Math.pow(b.price / a.price, w) // gleichmäßiges (geometrisches) Wachstum zwischen zwei bekannten Kursen
  return { price, quality: Math.min(diffDays(date, a.date), diffDays(b.date, date)) <= 3 ? 'exact' : 'interpolated', ageDays: Math.min(diffDays(date, a.date), diffDays(b.date, date)) }
}
export interface HoldingRow { isin: string; name: string; shares: number; avgCostCents: number; costCents: number; price: number | null; priceDate: string | null; quality: string; ageDays: number; valueCents: number | null; plCents: number | null; plPct: number | null; realizedCents: number; dividendsCents: number; feesCents: number; weight: number; assetClass: string }
export function holdings(doc: Doc, asOf = todayISO(), accountId?: string): HoldingRow[] {
  const L = ledger(doc, asOf, accountId), A = buildAnchors(doc), rows: HoldingRow[] = []
  let total = 0
  for (const p of L.values()) {
    const cost = p.lots.reduce((s, l) => s + l.costCents, 0), pi = priceFrom(A, p.isin, asOf)
    const value = p.shares > 0 && pi ? Math.round(p.shares * pi.price * 100) : null
    const sec = doc.securities.find((s) => s.isin === p.isin)
    if (p.shares > 0 && value != null) total += value
    rows.push({ isin: p.isin, name: sec?.name ?? p.isin, shares: p.shares, avgCostCents: p.shares > 0 ? Math.round(cost / p.shares) : 0, costCents: Math.round(cost), price: pi?.price ?? null, priceDate: pi ? (addDays(asOf, pi.quality === 'stale' ? -pi.ageDays : 0)) : null, quality: pi?.quality ?? 'none', ageDays: pi?.ageDays ?? 0, valueCents: value, plCents: value != null && p.shares > 0 ? value - Math.round(cost) : null, plPct: value != null && cost > 0 ? (value - cost) / cost : null, realizedCents: Math.round(p.realizedCents), dividendsCents: p.dividendsCents, feesCents: p.feesCents, weight: 0, assetClass: sec?.assetClass ?? '' })
  }
  for (const r of rows) r.weight = total > 0 && r.valueCents && r.shares > 0 ? r.valueCents / total : 0
  return rows.sort((a, b) => (b.valueCents ?? 0) - (a.valueCents ?? 0))
}
export function depotValueAt(doc: Doc, date: string, A?: Map<string, PriceAnchor[]>, accountId?: string): { valueCents: number; exactShare: number } {
  const L = ledger(doc, date, accountId), anchors = A ?? buildAnchors(doc)
  let v = 0, exact = 0
  for (const p of L.values()) if (p.shares > 0) { const pi = priceFrom(anchors, p.isin, date); if (!pi) continue; const x = p.shares * pi.price * 100; v += x; if (pi.quality === 'exact') exact += x }
  return { valueCents: Math.round(v), exactShare: v > 0 ? exact / v : 1 }
}
/** Verlauf des Depotwerts mit Genauigkeitskennzeichnung */
export function depotSeries(doc: Doc, dates: string[], accountId?: string) {
  const A = buildAnchors(doc)
  return dates.map((d) => { const r = depotValueAt(doc, d, A, accountId); return { date: d, valueCents: r.valueCents, exactShare: r.exactShare } })
}
/** Rendite (XIRR) des Wertpapierbestands: Käufe/Verkäufe/Dividenden als Zahlungen, Endwert zum letzten bekannten Datenstand */
export function performance(doc: Doc, accountId?: string) {
  const txs = secTxs(doc, accountId)
  if (!txs.length) return null
  const lastTx = txs[txs.length - 1]!.date
  const lastVal = doc.valuations.reduce((m, v) => (v.date > m ? v.date : m), '')
  const asOf = lastVal > lastTx ? lastVal : lastTx
  const flows: { date: string; amount: number }[] = [], A = buildAnchors(doc)
  let invested = 0, withdrawn = 0, divs = 0, gift = 0
  for (const t of txs) {
    const s = t.sec!
    if (s.type === 'buy') { const c = t.amountCents + (t.feeCents ?? 0); flows.push({ date: t.date, amount: c / 100 }); invested += -c }
    else if (s.type === 'sell') { const c = t.amountCents + (t.feeCents ?? 0) + (t.taxCents ?? 0); flows.push({ date: t.date, amount: c / 100 }); withdrawn += c }
    else if (s.type === 'dividend') { const c = t.amountCents + (t.taxCents ?? 0); flows.push({ date: t.date, amount: c / 100 }); divs += c }
    else if (s.type === 'receipt') { const pr = priceFrom(A, s.isin, t.date)?.price ?? 0, c = Math.round(s.shares * pr * 100); if (c > 0) { flows.push({ date: t.date, amount: -c / 100 }); gift += c } } // Gratis-Zugang: als Zugang zum Marktwert gewertet, damit die Rendite nicht verzerrt wird
  }
  const val = depotValueAt(doc, asOf, undefined, accountId).valueCents
  flows.push({ date: asOf, amount: val / 100 })
  const gain = val + withdrawn + divs - invested - gift
  return { asOf, valueCents: val, investedCents: invested, giftCents: gift, withdrawnCents: withdrawn, dividendsCents: divs, gainCents: gain, gainPct: invested + gift > 0 ? gain / (invested + gift) : null, xirr: xirr(flows), stale: Math.max(0, diffDays(todayISO(), asOf)) }
}
