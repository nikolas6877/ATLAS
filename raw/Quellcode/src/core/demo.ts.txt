import type { Doc, Tx } from '../shared/types'
import { mulberry32, gaussian } from './finmath'
import { commitImport, newDoc, uid, detectTransfers } from './finance'
import { ParsedRow } from './importers'
import { addDays, addMonths, daysInMonth, diffDays, toISO, weekday, todayISO } from './dates'

/** Erfundene Beispieldaten (keine echten Personen/Händlerdaten): 20 Monate, vier Konten, Depot mit Käufen und Dividenden */
export function buildDemo(today = todayISO()): Doc {
  const doc = newDoc('demo'), rnd = mulberry32(2026)
  const mk = (name: string, role: any, type: any, iban: string) => { const a = { id: uid(), name, role, type, iban, currency: 'EUR', createdAt: new Date().toISOString() }; doc.accounts.push(a as any); return a.id }
  const dist = mk('Hauptkonto (Verteilung)', 'distribution', 'checking', 'DE02100100100000000001'), cons = mk('Konsumkonto', 'consumption', 'checking', 'DE02100100100000000002')
  const inv = mk('Depot', 'investment', 'broker', 'DE02100100100000000003'), res = mk('Reservekonto', 'reserve', 'savings', 'DE02100100100000000004')
  const start = addMonths(today.slice(0, 7) + '-01', -19)
  const rows: Record<string, ParsedRow[]> = { [dist]: [], [cons]: [], [inv]: [], [res]: [] }
  const push = (acc: string, p: Partial<ParsedRow> & { date: string; cents: number; counterparty: string }) => rows[acc]!.push({ purpose: '', raw: '', ...p } as ParsedRow)
  const shops: [string, number, number][] = [['REWE Markt', 1800, 0.35], ['ALDI SÜD', 2100, 0.2], ['LIDL', 1700, 0.12], ['dm drogerie markt', 1400, 0.05], ['Bäckerei Sonnenschein', 450, 0.1], ['Lieferando', 2300, 0.06], ['Café am Markt', 520, 0.05], ['Deutsche Bahn', 2900, 0.03], ['Shell Tankstelle', 5200, 0.03], ['Zalando', 4500, 0.02], ['Amazon', 3200, 0.04], ['Steam Games', 1500, 0.02], ['Kino Capitol', 1400, 0.015]]
  const draw = () => { let r = rnd(), acc = 0; for (const s of shops) { acc += s[2]; if (r <= acc) return s } return shops[0]! }
  let d = start
  const income0 = 185000
  for (let mIdx = 0; mIdx < 20; mIdx++) {
    const ms = addMonths(start, mIdx), y = +ms.slice(0, 4), m = +ms.slice(5, 7), dim = daysInMonth(y, m)
    const raise = mIdx >= 12 ? 1.18 : 1
    const salary = Math.round(income0 * raise / 100) * 100
    if (ms > today) break
    push(dist, { date: toISO(y, m, 1), cents: salary, counterparty: 'Beispiel Arbeitgeber GmbH', purpose: 'Gehalt' })
    if (rnd() > 0.35) push(dist, { date: toISO(y, m, 15), cents: 12000, counterparty: 'Familie Beispiel', purpose: 'Taschengeld' })
    const consAmt = Math.round(salary * (mIdx >= 12 ? 0.5 : 0.55) / 100) * 100, invAmt = Math.round(salary * (mIdx >= 12 ? 0.3 : 0.25) / 100) * 100, resAmt = Math.round(salary * 0.1 / 100) * 100
    const tx = (date: string, acc: string, to: string, cents: number, ibanTo: string, ibanFrom: string, label: string) => { push(dist, { date, cents: -cents, counterparty: label, counterIban: ibanTo, purpose: 'Umbuchung' }); push(acc, { date: addDays(date, 1), cents, counterparty: 'Hauptkonto', counterIban: ibanFrom, purpose: 'Umbuchung' }) }
    tx(toISO(y, m, 2), cons, '', consAmt, 'DE02100100100000000002', 'DE02100100100000000001', 'Konsumkonto')
    if (mIdx % 3 !== 2) tx(toISO(y, m, 3), inv, '', invAmt, 'DE02100100100000000003', 'DE02100100100000000001', 'Depot'); else tx(toISO(y, m, 3), inv, '', Math.round(invAmt * 0.5), 'DE02100100100000000003', 'DE02100100100000000001', 'Depot')
    tx(toISO(y, m, 4), res, '', resAmt, 'DE02100100100000000004', 'DE02100100100000000001', 'Reservekonto')
    push(cons, { date: toISO(y, m, 5), cents: -52000, counterparty: 'Hausverwaltung Beispiel', purpose: 'Miete' })
    push(cons, { date: toISO(y, m, 8), cents: -1299 - (mIdx > 11 ? 200 : 0), counterparty: 'Netflix', purpose: 'Abo' })
    push(cons, { date: toISO(y, m, 9), cents: -999, counterparty: 'Spotify', purpose: 'Abo' })
    push(cons, { date: toISO(y, m, 12), cents: -2499, counterparty: 'Telekom Mobilfunk', purpose: 'Handy' })
    for (let day = 1; day <= dim; day++) {
      const dt = toISO(y, m, day); if (dt > today) break
      const wd = weekday(dt), n = wd >= 4 ? (rnd() < 0.7 ? 2 : 1) : (rnd() < 0.55 ? 1 : 0)
      for (let k = 0; k < n; k++) { const s = draw(), amt = Math.max(120, Math.round(s[1] * 0.52 * Math.exp(0.35 * gaussian(rnd)) * (wd >= 5 ? 1.2 : 1))); push(cons, { date: dt, cents: -amt, counterparty: s[0], purpose: 'Kartenzahlung' }) }
    }
    void d
  }
  for (const id of [dist, cons, res]) commitImport(doc, id, rows[id]!.filter((r) => r.date <= today), { source: 'csv', filename: 'demo' })
  // Depot: zwei Fonds, monatliche Käufe, Kurspfade, Dividende, Gratis-Zugang
  const etfs = [{ isin: 'IE00DEMO0001', name: 'Beispiel Welt-ETF', p0: 80, mu: 0.007, sd: 0.04 }, { isin: 'IE00DEMO0002', name: 'Beispiel Schwellenländer-ETF', p0: 30, mu: 0.004, sd: 0.055 }]
  const price: Record<string, number> = {}; for (const e of etfs) price[e.isin] = e.p0
  const dep: ParsedRow[] = []
  for (let mIdx = 0; mIdx < 20; mIdx++) {
    const ms = addMonths(start, mIdx); if (ms > today) break
    for (const e of etfs) price[e.isin] = price[e.isin]! * Math.exp(e.mu + e.sd * gaussian(rnd))
    const base = toISO(+ms.slice(0, 4), +ms.slice(5, 7), 10)
    dep.push({ date: base, cents: 0, counterparty: 'Beispiel Bank', purpose: 'Einzahlung', kind: 'transfer', raw: '', extId: 'demo-in-' + mIdx } as any)
    const salary = 185000 * (mIdx >= 12 ? 1.18 : 1), invAmt = Math.round(salary * (mIdx >= 12 ? 0.3 : 0.25) / 100) * 100 * (mIdx % 3 === 2 ? 0.5 : 1)
    dep[dep.length - 1] = { date: addDays(base, -6), cents: Math.round(invAmt), counterparty: 'Hauptkonto', counterIban: 'DE02100100100000000001', purpose: 'Einzahlung', kind: 'transfer', raw: '', extId: 'demo-in-' + mIdx } as any
    let i = 0
    for (const e of etfs) { const amt = Math.round(invAmt * (i === 0 ? 0.7 : 0.3)); const sh = Math.round((amt / 100 / price[e.isin]!) * 1e6) / 1e6; dep.push({ date: addDays(base, 1 + i), cents: -Math.round(sh * price[e.isin]! * 100), feeCents: -100, counterparty: e.name, purpose: 'Kauf', kind: 'trade', sec: { isin: e.isin, name: e.name, shares: sh, price: Math.round(price[e.isin]! * 1000) / 1000, type: 'buy', assetClass: 'FUND' }, raw: '', extId: `demo-b-${mIdx}-${i}` } as any); i++ }
    if (mIdx % 6 === 5) dep.push({ date: addDays(base, 12), cents: 1240, counterparty: etfs[0]!.name, purpose: 'Dividende', kind: 'dividend', sec: { isin: etfs[0]!.isin, name: etfs[0]!.name, shares: 0, type: 'dividend' }, raw: '', extId: `demo-d-${mIdx}` } as any)
  }
  commitImport(doc, inv, dep.filter((r) => r.date <= today), { source: 'csv', filename: 'demo-depot' })
  const lastP = Object.fromEntries(etfs.map((e) => [e.isin, price[e.isin]!]))
  for (const e of etfs) doc.valuations.push({ id: uid(), date: today, isin: e.isin, price: Math.round(lastP[e.isin]! * 1000) / 1000 })
  // Salden (aus Umsätzen abgeleitet + Startbestände)
  const startBal: Record<string, number> = { [dist]: 120000, [cons]: 45000, [res]: 300000 }
  for (const id of [dist, cons, res]) { const sumNet = doc.transactions.filter((t) => t.accountId === id).reduce((s, t) => s + t.amountCents, 0); doc.balances.push({ id: uid(), accountId: id, date: today, cents: startBal[id]! + sumNet, source: 'manual' }) }
  doc.balances.push({ id: uid(), accountId: inv, date: today, cents: 8000, source: 'manual' })
  // Pläne (Version 1 gilt bis zur Gehaltserhöhung, Version 2 danach), Epochen
  const v2 = addMonths(start, 12).slice(0, 7) + '-01'
  const lim = (pcts: Record<string, number>) => Object.entries(pcts).map(([categoryId, pct]) => ({ categoryId, pct }))
  doc.plans.push({ id: uid(), name: 'Plan Ausbildung', validFrom: start, baseMode: 'avg3', reserveTargetMonths: 3, distribution: [{ accountId: cons, pct: 55 }, { accountId: inv, pct: 25 }, { accountId: res, pct: 10 }], limits: lim({ c_wohnen: 28, c_lebensmittel: 13, c_essen: 5, c_mobilitaet: 3, c_freizeit: 3, c_shopping: 3, c_abos: 3 }) })
  doc.plans.push({ id: uid(), name: 'Plan Berufsstart', validFrom: v2, baseMode: 'avg3', reserveTargetMonths: 6, distribution: [{ accountId: cons, pct: 50 }, { accountId: inv, pct: 30 }, { accountId: res, pct: 10 }], limits: lim({ c_wohnen: 25, c_lebensmittel: 11, c_essen: 5, c_mobilitaet: 3, c_freizeit: 3, c_shopping: 3, c_abos: 3 }) })
  doc.epochs.push({ id: uid(), name: 'Ausbildung', from: start, to: addDays(v2, -1) }, { id: uid(), name: 'Berufsstart', from: v2, to: today })
  doc.events.push({ id: uid(), name: 'Urlaub', cents: 90000, date: addMonths(today, 3), kind: 'expense' }, { id: uid(), name: 'Laptop', cents: 150000, date: addMonths(today, 7), kind: 'expense' })
  void diffDays; void detectTransfers
  return doc
}
