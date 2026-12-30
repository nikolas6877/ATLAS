import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAmountCents, parseDateISO, parseCsv } from '../src/core/csv.ts'
import { analyzeCsv, mapRows, parseTradeRepublic } from '../src/core/importers.ts'
import { commitImport, newDoc, uid, undoImport, makeBalanceFn, net } from '../src/core/finance.ts'
import { buildDemo } from '../src/core/demo.ts'
import { overview, limitsReport, forecastPeriod, recurring, insights, categoryBreakdown, sankey, netWorthSeries, weekdayMatrix } from '../src/core/analytics.ts'
import { holdings, performance, ledger } from '../src/core/portfolio.ts'
import { addMonths, todayISO } from '../src/core/dates.ts'

test('Betrags- und Datumsparser', () => {
  assert.equal(parseAmountCents('1.234,56'), 123456); assert.equal(parseAmountCents('-12,30'), -1230); assert.equal(parseAmountCents('12.30'), 1230)
  assert.equal(parseAmountCents('1,234.56'), 123456); assert.equal(parseAmountCents('(5,00)'), -500); assert.equal(parseAmountCents('5,00-'), -500); assert.equal(parseAmountCents('+1 200,00 €'), 120000)
  assert.equal(parseAmountCents('1.234'), 123400); assert.equal(parseAmountCents('abc'), null)
  assert.equal(parseDateISO('03.10.2026'), '2026-10-03'); assert.equal(parseDateISO('2026-10-03T12:00:00Z'), '2026-10-03'); assert.equal(parseDateISO('3.1.26'), '2026-01-03'); assert.equal(parseDateISO('32.01.2026'), null)
})
test('CSV: Trennzeichen, Anführungszeichen, Kopfzeilen vor der Tabelle', () => {
  const t = '"Konto";"DE02..."\n\n"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Betrag (€)"\n"03.10.26";"03.10.26";"Gebucht";"Ich";"REWE Markt";"Einkauf; Kasse 2";"-12,34"\n"02.10.26";"02.10.26";"Vorgemerkt";"Ich";"X";"Y";"-1,00"\n"01.10.26";"01.10.26";"Gebucht";"Arbeitgeber";"Ich";"Gehalt";"1.850,00"\n'
  const a = analyzeCsv(t); assert.equal(a.profile, 'generic'); assert.equal(a.delimiter, ';')
  const r = mapRows(a.body, a.mapping); assert.equal(r.pending, 1); assert.equal(r.parsed.length, 2)
  assert.equal(r.parsed[0]!.cents, -1234); assert.equal(r.parsed[0]!.counterparty, 'REWE Markt'); assert.equal(r.parsed[0]!.purpose, 'Einkauf; Kasse 2'); assert.equal(r.parsed[1]!.counterparty, 'Arbeitgeber')
  assert.equal(parseCsv('a,b\n"x,1",2\n').rows[1]![0], 'x,1')
})
test('Doppelerkennung: Re-Import, überlappende Exporte, zwei echte gleiche Buchungen', () => {
  const doc = newDoc('real'); const acc = { id: uid(), name: 'K', type: 'checking', role: 'consumption', currency: 'EUR', createdAt: '' } as any; doc.accounts.push(acc)
  const row = (d: string, c: number, n = 'Kaffee') => ({ date: d, cents: c, counterparty: n, purpose: '', raw: '' })
  const first = [row('2026-01-02', -300), row('2026-01-02', -300), row('2026-01-03', -500, 'Bäcker')]
  let r = commitImport(doc, acc.id, first, { source: 'csv' }); assert.equal(r.added, 3)
  r = commitImport(doc, acc.id, first, { source: 'csv' }); assert.equal(r.added, 0); assert.equal(r.skipped, 3)
  r = commitImport(doc, acc.id, [row('2026-01-03', -500, 'Bäcker'), row('2026-01-04', -700, 'Kino')], { source: 'csv' }); assert.equal(r.added, 1)
  r = commitImport(doc, acc.id, [row('2026-01-02', -300), row('2026-01-02', -300), row('2026-01-02', -300)], { source: 'csv' }); assert.equal(r.added, 1) // dritter Kaffee ist neu
  assert.equal(doc.transactions.length, 5)
  const b = doc.imports[doc.imports.length - 1]!; assert.equal(undoImport(doc, b.id), 1); assert.equal(doc.transactions.length, 4)
})
test('Trade-Republic-Import: ID-Dedupe, Gebühr getrennt, FIFO-Position', () => {
  const header = ['datetime', 'date', 'account_type', 'category', 'type', 'asset_class', 'name', 'symbol', 'shares', 'price', 'amount', 'fee', 'tax', 'currency', 'original_amount', 'original_currency', 'fx_rate', 'description', 'transaction_id', 'counterparty_name', 'counterparty_iban', 'payment_reference', 'mcc_code']
  const mk = (o: Record<string, string>) => header.map((h) => o[h] ?? '')
  const body = [
    mk({ datetime: '2025-08-25T06:29:17.346Z', category: 'TRADING', type: 'BUY', asset_class: 'FUND', name: 'Test ETF', symbol: 'IE0000000001', shares: '54', price: '7.387', amount: '-398.90', fee: '-1.00', transaction_id: 'a1' }),
    mk({ datetime: '2025-08-25T06:29:17.348Z', category: 'TRADING', type: 'BUY', asset_class: 'FUND', name: 'Test ETF', symbol: 'IE0000000001', shares: '0.0138', price: '7.387', amount: '-0.10', transaction_id: 'a2' }),
    mk({ datetime: '2025-09-10T20:54:15.938Z', category: 'DELIVERY', type: 'FREE_RECEIPT', symbol: 'IE0000000002', name: 'Gratis ETF', shares: '35', transaction_id: 'a3' }),
    mk({ datetime: '2025-09-16T09:17:34.507Z', category: 'TRADING', type: 'SELL', symbol: 'IE0000000002', name: 'Gratis ETF', shares: '-35', price: '88.57', amount: '3099.95', fee: '-1.00', tax: '-30.39', transaction_id: 'a4' }),
    mk({ datetime: '2025-09-16T23:19:39.881476', category: 'CASH', type: 'TAX_OPTIMIZATION', amount: '0.000000', tax: '30.39', transaction_id: 'a5' }),
    mk({ datetime: '2025-09-25T12:42:39', category: 'CASH', type: 'DIVIDEND', symbol: 'IE0000000001', shares: '54.0138', amount: '7.67', transaction_id: 'a6' })
  ]
  const { parsed } = parseTradeRepublic(header, body); const doc = newDoc('real'); const acc = { id: uid(), name: 'Broker', type: 'broker', role: 'investment', currency: 'EUR', createdAt: '' } as any; doc.accounts.push(acc)
  assert.equal(commitImport(doc, acc.id, parsed, { source: 'csv' }).added, 6); assert.equal(commitImport(doc, acc.id, parsed, { source: 'csv' }).added, 0)
  const sell = doc.transactions.find((t) => t.extId === 'a4')!; assert.equal(net(sell), 309995 - 100 - 3039) // 3068.56 €
  const L = ledger(doc); assert.ok(Math.abs(L.get('IE0000000001')!.shares - 54.0138) < 1e-9); assert.equal(L.get('IE0000000002')!.shares, 0)
  assert.equal(Math.round(L.get('IE0000000002')!.realizedCents), 309995 - 100) // Einstand 0 (Gratis-Zugang)
  const h = holdings(doc, '2025-10-01'); assert.equal(h.find((x) => x.isin === 'IE0000000001')!.price, 7.387)
  const p = performance(doc)!; assert.ok(p.investedCents > 39000 && p.withdrawnCents > 300000)
})
test('Demo-Profil: Umbuchungen neutral, Haushalt, Limits, Ampel, Depot', () => {
  const doc = buildDemo(todayISO()); const range = { from: addMonths(todayISO().slice(0, 7) + '-01', -11), to: todayISO() }
  assert.ok(doc.transactions.length > 600)
  const transfers = doc.transactions.filter((t) => t.kind === 'transfer'); assert.ok(transfers.length > 100)
  assert.ok(transfers.every((t) => t.transferToAccountId), 'jede Umbuchung kennt ihr Gegenkonto')
  const ov = overview(doc, range); assert.ok(ov.incomeCents > 2000000 && ov.expenseCents > 1000000)
  const exp = doc.transactions.filter((t) => t.kind === 'expense' && t.date >= range.from).reduce((s, t) => s - t.amountCents, 0)
  assert.ok(Math.abs(ov.expenseCents - exp - doc.transactions.filter((t) => t.date >= range.from && t.date <= range.to).reduce((s, t) => s + 0, 0)) < 20000, 'Ausgaben ohne Umbuchungen/Handel')
  const lr = limitsReport(doc, range); assert.ok(lr.months.some((m) => m.limits.length && m.distribution.length)); assert.ok(lr.review.length > 3)
  assert.ok(new Set(lr.months.map((m) => m.plan?.name)).size >= 2, 'zwei Planversionen im Zeitraum')
  const dist = lr.months.filter((m) => !m.partial).flatMap((m) => m.distribution); assert.ok(dist.filter((d) => d.role !== 'investment').every((d) => Math.abs(d.openCents) <= 0.25 * d.sollCents + 100), 'Ist weicht höchstens im Rahmen von der Planbasis ab (3-Monats-Ø hinkt bei Gehaltssprung)')
  const fc = forecastPeriod(doc); assert.ok(fc.projectedCents >= fc.soFarCents)
  assert.ok(recurring(doc).some((r) => /netflix/.test(r.merchant)))
  assert.ok(insights(doc).length > 0); assert.ok(categoryBreakdown(doc, range).items.length > 4); assert.ok(sankey(doc, range).links.length > 5)
  assert.ok(weekdayMatrix(doc, range).categories.length > 3)
  const nw = netWorthSeries(doc, range, 12); assert.equal(nw.points.length >= 2, true)
  const bal = makeBalanceFn(doc); const snap = doc.balances.find((b) => b.accountId === doc.accounts[1]!.id)!; assert.equal(bal(snap.accountId, snap.date).cents, snap.cents)
  const perf = performance(doc)!; assert.ok(perf.valueCents > 0 && perf.xirr != null)
})
