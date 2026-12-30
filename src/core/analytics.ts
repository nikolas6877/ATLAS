import type { Doc, Range, Tx } from '../shared/types'
import { Leg, accountName, childrenOf, isCostKind, isIncomeKind, legsOf, makeBalanceFn, net, planFor, reconcile, topCategoryOf, transferFlows } from './finance'
import { addDays, addMonthKey, diffDays, monthLabel, monthsBetween, parseISO, periodKey, periodRange, todayISO, weekday, daysInMonth, toISO, WEEKDAYS_DE } from './dates'
import { depotValueAt, buildAnchors, holdings, performance } from './portfolio'
import { normMerchant } from './categorize'

export const median = (a: number[]) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2 }
export const mad = (a: number[]) => { const m = median(a); return median(a.map((x) => Math.abs(x - m))) }
const sum = (a: number[]) => a.reduce((s, x) => s + x, 0)
export const isLiquid = (a: Doc['accounts'][number]) => a.liquid ?? (a.role !== 'investment' && a.type !== 'broker')
const startDay = (doc: Doc) => doc.settings.periodStartDay || 1
export const periodList = (doc: Doc, r: Range) => monthsBetween(periodKey(r.from, startDay(doc)), periodKey(r.to, startDay(doc)))
const catName = (doc: Doc, id: string) => id === 'c_none' ? 'Nicht zugeordnet' : (doc.categories.find((c) => c.id === id)?.name ?? id)
const allLegs = (doc: Doc, r?: Range): Leg[] => { const out: Leg[] = []; for (const t of doc.transactions) { if (r && (t.date < r.from || t.date > r.to)) continue; out.push(...legsOf(t)) } return out }

export interface PeriodTotals { key: string; income: number; incomeBase: number; expense: number; net: number; count: number }
export function periodTotals(doc: Doc, r?: Range): Map<string, PeriodTotals> {
  const m = new Map<string, PeriodTotals>(), sd = startDay(doc)
  const src = new Map(doc.incomeSources.map((s) => [s.id, s]))
  const get = (k: string) => { let x = m.get(k); if (!x) { x = { key: k, income: 0, incomeBase: 0, expense: 0, net: 0, count: 0 }; m.set(k, x) } return x }
  for (const l of allLegs(doc, r)) {
    const p = get(periodKey(l.date, sd)); p.count++
    if (isIncomeKind(l.kind)) { p.income += l.cents; const s = l.incomeSourceId ? src.get(l.incomeSourceId) : undefined; if (l.kind === 'income' && !l.oneOff && (s?.countsForBase ?? true)) p.incomeBase += l.cents }
    else if (isCostKind(l.kind)) p.expense += -l.cents
  }
  for (const p of m.values()) p.net = p.income - p.expense
  return m
}
/** Einkommensbasis für Prozent-Limits: 'month' = Einnahmen der Periode, 'avg3' = Ø der 3 vorangehenden Perioden mit Daten (Rückfall: laufende Periode) */
export function baseIncome(totals: Map<string, PeriodTotals>, key: string, mode: 'avg3' | 'month'): number {
  const cur = totals.get(key)?.incomeBase ?? 0
  if (mode === 'month') return cur
  const prev = [1, 2, 3].map((i) => totals.get(addMonthKey(key, -i))).filter((x): x is PeriodTotals => !!x && x.incomeBase > 0)
  return prev.length ? sum(prev.map((x) => x.incomeBase)) / prev.length : cur
}

// ---------- Konten und Vermögen ----------
export function accountsSnapshot(doc: Doc, date = todayISO()) {
  const bal = makeBalanceFn(doc), A = buildAnchors(doc)
  const rows = doc.accounts.filter((a) => !a.archived).map((a) => {
    const b = bal(a.id, date), depot = a.type === 'broker' || a.role === 'investment' ? depotValueAt(doc, date, A, a.id).valueCents : 0
    const own = doc.transactions.filter((t) => t.accountId === a.id)
    return { id: a.id, name: a.name, role: a.role, type: a.type, iban: a.iban ?? '', cashCents: b.cents, depotCents: depot, totalCents: b.cents + depot, anchored: b.anchored, liquid: isLiquid(a), lastTxDate: own.reduce((m, t) => (t.date > m ? t.date : m), ''), txCount: own.length, needsSetup: !!a.needsSetup }
  })
  return { rows, totalCents: sum(rows.map((r) => r.totalCents)), liquidCents: sum(rows.filter((r) => r.liquid).map((r) => r.cashCents)), depotCents: sum(rows.map((r) => r.depotCents)), reconcile: reconcile(doc).map((x) => ({ ...x, account: accountName(doc, x.accountId) })) }
}
export function netWorthSeries(doc: Doc, range: Range, maxPoints = 60) {
  const bal = makeBalanceFn(doc), A = buildAnchors(doc), end = range.to > todayISO() ? todayISO() : range.to
  const span = Math.max(1, diffDays(end, range.from)), step = Math.max(1, Math.ceil(span / maxPoints))
  const dates: string[] = []; for (let d = range.from; d < end; d = addDays(d, step)) dates.push(d); dates.push(end)
  const accs = doc.accounts.filter((a) => !a.archived)
  return { accounts: accs.map((a) => ({ id: a.id, name: a.name })), points: dates.map((d) => {
    const per: Record<string, number> = {}; let total = 0, dep = 0, exactW = 0
    for (const a of accs) {
      const c = bal(a.id, d).cents; let v = c
      if (a.type === 'broker' || a.role === 'investment') { const x = depotValueAt(doc, d, A, a.id); v += x.valueCents; dep += x.valueCents; exactW += x.valueCents * x.exactShare }
      per[a.id] = v; total += v
    }
    return { date: d, per, totalCents: total, depotCents: dep, depotExactShare: dep > 0 ? exactW / dep : 1 }
  }) }
}

// ---------- Übersicht ----------
export function overview(doc: Doc, range: Range) {
  const totals = periodTotals(doc), keys = periodList(doc, range), cur = periodKey(todayISO(), startDay(doc))
  const months = keys.map((k) => { const t = totals.get(k) ?? { key: k, income: 0, incomeBase: 0, expense: 0, net: 0, count: 0 }; return { ...t, partial: k >= cur, label: monthLabel(k) } })
  const flows = transferFlows(doc, range), role = (id: string) => doc.accounts.find((a) => a.id === id)?.role
  const into = (r: string) => sum(flows.filter((f) => role(f.to) === r && role(f.from) !== r).map((f) => f.cents)) - sum(flows.filter((f) => role(f.from) === r && role(f.to) !== r).map((f) => f.cents))
  const inc = sum(months.map((m) => m.income)), exp = sum(months.map((m) => m.expense))
  const unclassified = doc.transactions.filter((t) => t.date >= range.from && t.date <= range.to && ((t.kind === 'expense' && !t.categoryId) || (t.kind === 'transfer' && !t.transferPairId && !t.transferToAccountId && !t.sec))).length
  return { range, months, incomeCents: inc, expenseCents: exp, netCents: inc - exp, savingsRate: inc > 0 ? (inc - exp) / inc : null, investedCents: into('investment'), reserveCents: into('reserve'), unclassified, txCount: doc.transactions.filter((t) => t.date >= range.from && t.date <= range.to).length, snapshot: accountsSnapshot(doc), avgMonthlyExpense: months.filter((m) => !m.partial).length ? sum(months.filter((m) => !m.partial).map((m) => m.expense)) / months.filter((m) => !m.partial).length : exp }
}
export function categoryBreakdown(doc: Doc, range: Range) {
  const keys = periodList(doc, range), sd = startDay(doc), per = new Map<string, number[]>(), count = new Map<string, number>(), direct = new Map<string, number>()
  for (const l of allLegs(doc, range)) {
    if (!isCostKind(l.kind)) continue
    const id = l.categoryId ?? 'c_none', top = topCategoryOf(doc, id), ki = keys.indexOf(periodKey(l.date, sd))
    direct.set(id, (direct.get(id) ?? 0) - l.cents); count.set(top, (count.get(top) ?? 0) + 1)
    if (!per.has(top)) per.set(top, keys.map(() => 0)); if (ki >= 0) per.get(top)![ki]! += -l.cents
  }
  const tops = new Map<string, { id: string; name: string; cents: number; count: number; monthly: number[]; children: { id: string; name: string; cents: number }[] }>()
  for (const [id, cents] of direct) {
    const top = topCategoryOf(doc, id)
    if (!tops.has(top)) tops.set(top, { id: top, name: catName(doc, top), cents: 0, count: count.get(top) ?? 0, monthly: per.get(top) ?? keys.map(() => 0), children: [] })
    const t = tops.get(top)!; t.cents += cents; if (id !== top) t.children.push({ id, name: catName(doc, id), cents }); else if (cents) t.children.push({ id, name: '(ohne Unterkategorie)', cents })
  }
  const list = [...tops.values()].filter((x) => x.cents !== 0).sort((a, b) => b.cents - a.cents)
  const total = sum(list.map((x) => x.cents))
  return { keys, total, items: list.map((x) => ({ ...x, share: total > 0 ? x.cents / total : 0, children: x.children.sort((a, b) => b.cents - a.cents) })) }
}
export function merchants(doc: Doc, range: Range, limit = 25) {
  const m = new Map<string, { merchant: string; cents: number; count: number; last: string; cat: Map<string, number> }>()
  for (const t of doc.transactions) {
    if (t.date < range.from || t.date > range.to || t.kind !== 'expense') continue
    const k = normMerchant(t.counterparty, t.purpose) || '(unbekannt)'
    const x = m.get(k) ?? { merchant: k, cents: 0, count: 0, last: '', cat: new Map() }
    x.cents += -t.amountCents; x.count++; if (t.date > x.last) x.last = t.date; const c = t.categoryId ?? 'c_none'; x.cat.set(c, (x.cat.get(c) ?? 0) + 1); m.set(k, x)
  }
  return [...m.values()].sort((a, b) => b.cents - a.cents).slice(0, limit).map((x) => ({ merchant: x.merchant, cents: x.cents, count: x.count, avgCents: Math.round(x.cents / x.count), last: x.last, category: catName(doc, [...x.cat.entries()].sort((a, b) => b[1] - a[1])[0]![0]) }))
}
export function calendarData(doc: Doc, range: Range) {
  const m = new Map<string, { income: number; expense: number }>()
  for (const l of allLegs(doc, range)) { const x = m.get(l.date) ?? { income: 0, expense: 0 }; if (isIncomeKind(l.kind)) x.income += l.cents; else if (isCostKind(l.kind)) x.expense += -l.cents; m.set(l.date, x) }
  return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, v]) => ({ date, ...v }))
}
export function weekdayMatrix(doc: Doc, range: Range) {
  const end = range.to > todayISO() ? todayISO() : range.to, occ = [0, 0, 0, 0, 0, 0, 0]
  for (let d = range.from; d <= end; d = addDays(d, 1)) occ[weekday(d)]!++
  const br = categoryBreakdown(doc, range), top = br.items.slice(0, 8).map((x) => x.id)
  const grid = new Map<string, number[]>(); for (const id of [...top, 'Rest']) grid.set(id, [0, 0, 0, 0, 0, 0, 0])
  const dom = new Array(31).fill(0), domOcc = new Array(31).fill(0)
  for (let d = range.from; d <= end; d = addDays(d, 1)) domOcc[parseISO(d).d - 1]++
  for (const l of allLegs(doc, { from: range.from, to: end })) {
    if (!isCostKind(l.kind)) continue
    const t = topCategoryOf(doc, l.categoryId), key = top.includes(t) ? t : 'Rest'
    grid.get(key)![weekday(l.date)]! += -l.cents; dom[parseISO(l.date).d - 1] += -l.cents
  }
  return { weekdays: WEEKDAYS_DE, categories: [...grid.keys()].map((id) => ({ id, name: id === 'Rest' ? 'Übrige' : catName(doc, id), avg: grid.get(id)!.map((v, i) => (occ[i] ? v / occ[i]! : 0)) })), dayOfMonth: dom.map((v, i) => (domOcc[i] ? v / domOcc[i] : 0)) }
}
export function sankey(doc: Doc, range: Range) {
  const nodes = new Map<string, number>(), links: { source: string; target: string; value: number }[] = []
  const inc = new Map<string, number>(); let incTotal = 0
  for (const l of allLegs(doc, range)) if (isIncomeKind(l.kind) && l.cents > 0) { const n = doc.incomeSources.find((s) => s.id === l.incomeSourceId)?.name ?? 'Sonstige Einnahmen'; inc.set(n, (inc.get(n) ?? 0) + l.cents); incTotal += l.cents }
  for (const [n, v] of inc) links.push({ source: n, target: 'Einnahmen', value: v / 100 })
  const br = categoryBreakdown(doc, range); let spent = 0
  const top = br.items.slice(0, 9), rest = br.items.slice(9)
  for (const c of top) { links.push({ source: 'Einnahmen', target: c.name, value: c.cents / 100 }); spent += c.cents }
  const restSum = sum(rest.map((x) => x.cents)); if (restSum > 0) { links.push({ source: 'Einnahmen', target: 'Übrige Ausgaben', value: restSum / 100 }); spent += restSum }
  const flows = transferFlows(doc, range), role = (id: string) => doc.accounts.find((a) => a.id === id)?.role
  const toInv = sum(flows.filter((f) => role(f.to) === 'investment' && role(f.from) !== 'investment').map((f) => f.cents)) - sum(flows.filter((f) => role(f.from) === 'investment' && role(f.to) !== 'investment').map((f) => f.cents))
  const toRes = sum(flows.filter((f) => role(f.to) === 'reserve' && role(f.from) !== 'reserve').map((f) => f.cents)) - sum(flows.filter((f) => role(f.from) === 'reserve' && role(f.to) !== 'reserve').map((f) => f.cents))
  if (toInv > 0) links.push({ source: 'Einnahmen', target: 'Investition', value: toInv / 100 })
  if (toRes > 0) links.push({ source: 'Einnahmen', target: 'Reserve', value: toRes / 100 })
  const left = incTotal - spent - Math.max(0, toInv) - Math.max(0, toRes)
  if (left > 0) links.push({ source: 'Einnahmen', target: 'Verbleib Liquidität', value: left / 100 })
  for (const l of links) { nodes.set(l.source, 1); nodes.set(l.target, 1) }
  return { nodes: [...nodes.keys()].map((name) => ({ name })), links: links.filter((l) => l.value > 0.004), deficitCents: left < 0 ? -left : 0 }
}
export function topTransactions(doc: Doc, range: Range, n = 10) {
  return doc.transactions.filter((t) => t.date >= range.from && t.date <= range.to && (t.kind === 'expense' || t.kind === 'income')).sort((a, b) => Math.abs(b.amountCents) - Math.abs(a.amountCents)).slice(0, n).map((t) => ({ id: t.id, date: t.date, counterparty: t.counterparty, purpose: t.purpose, cents: t.amountCents, category: t.kind === 'expense' ? catName(doc, t.categoryId ?? 'c_none') : (doc.incomeSources.find((s) => s.id === t.incomeSourceId)?.name ?? 'Einnahme'), account: accountName(doc, t.accountId) }))
}

// ---------- Haushalt: Limits und Verteilung ----------
export function limitsReport(doc: Doc, range: Range) {
  const totals = periodTotals(doc), keys = periodList(doc, range), sd = startDay(doc), cur = periodKey(todayISO(), sd)
  const cost = new Map<string, Map<string, number>>() // periode → kategorie → cents
  for (const l of allLegs(doc, { from: periodRange(keys[0] ?? cur, sd).from, to: periodRange(keys[keys.length - 1] ?? cur, sd).to })) {
    if (!isCostKind(l.kind)) continue
    const k = periodKey(l.date, sd), id = l.categoryId ?? 'c_none'
    if (!cost.has(k)) cost.set(k, new Map()); cost.get(k)!.set(id, (cost.get(k)!.get(id) ?? 0) - l.cents)
  }
  const flows = transferFlows(doc)
  const distIds = new Set(doc.accounts.filter((a) => a.role === 'distribution').map((a) => a.id))
  const months = keys.map((key) => {
    const plan = planFor(doc, key), partial = key >= cur
    if (!plan) return { key, label: monthLabel(key), plan: null as null | { id: string; name: string }, baseCents: totals.get(key)?.incomeBase ?? 0, partial, limits: [] as any[], distribution: [] as any[], unallocatedPct: 0 }
    const base = baseIncome(totals, key, plan.baseMode), pr = periodRange(key, sd), c = cost.get(key) ?? new Map()
    const limits = plan.limits.map((l) => {
      const ids = new Set(childrenOf(doc, l.categoryId)); let actual = 0; for (const [id, v] of c) if (ids.has(id)) actual += v
      const limit = Math.round((base * l.pct) / 100)
      return { categoryId: l.categoryId, name: catName(doc, l.categoryId), pct: l.pct, limitCents: limit, actualCents: actual, diffCents: actual - limit, usage: limit > 0 ? actual / limit : (actual > 0 ? 9.99 : 0), actualPctOfBase: base > 0 ? actual / base : null, ok: actual <= limit }
    })
    const distribution = plan.distribution.map((d) => {
      const soll = Math.round((base * d.pct) / 100)
      const ist = sum(flows.filter((f) => f.to === d.accountId && f.date >= pr.from && f.date <= pr.to && (distIds.size === 0 || distIds.has(f.from))).map((f) => f.cents))
      return { accountId: d.accountId, name: accountName(doc, d.accountId), role: doc.accounts.find((a) => a.id === d.accountId)?.role ?? 'other', pct: d.pct, sollCents: soll, istCents: ist, openCents: soll - ist }
    })
    return { key, label: monthLabel(key), plan: { id: plan.id, name: plan.name }, baseCents: base, partial, limits, distribution, unallocatedPct: Math.round((100 - sum(plan.distribution.map((d) => d.pct))) * 100) / 100 }
  })
  // ehrlicher Rückblick je Kategorie über abgeschlossene Monate
  const done = months.filter((m) => !m.partial && m.limits.length), agg = new Map<string, { name: string; ok: number; n: number; usage: number[]; diffs: number[]; worst: { key: string; diff: number } | null; pcts: number[]; planPct: number[] }>()
  for (const m of done) for (const l of m.limits) {
    const a = agg.get(l.categoryId) ?? { name: l.name, ok: 0, n: 0, usage: [], diffs: [], worst: null, pcts: [], planPct: [] }
    a.n++; if (l.ok) a.ok++; a.usage.push(l.usage); a.diffs.push(l.diffCents); if (l.actualPctOfBase != null) a.pcts.push(l.actualPctOfBase * 100); a.planPct.push(l.pct)
    if (!a.worst || l.diffCents > a.worst.diff) a.worst = { key: m.key, diff: l.diffCents }; agg.set(l.categoryId, a)
  }
  const review = [...agg.entries()].map(([id, a]) => {
    const n = a.usage.length, xs = a.usage.map((_, i) => i), mx = sum(xs) / n, my = sum(a.usage) / n
    const slope = n > 2 ? sum(xs.map((x, i) => (x - mx) * (a.usage[i]! - my))) / (sum(xs.map((x) => (x - mx) ** 2)) || 1) : 0
    return { categoryId: id, name: a.name, months: a.n, hitRate: a.ok / a.n, avgActualPct: a.pcts.length ? sum(a.pcts) / a.pcts.length : null, avgPlanPct: sum(a.planPct) / a.planPct.length, medianDiffCents: median(a.diffs), worst: a.worst, trend: slope > 0.02 ? 'steigend' : slope < -0.02 ? 'sinkend' : 'stabil' }
  }).sort((a, b) => a.hitRate - b.hitRate)
  return { months, review, hasPlan: doc.plans.length > 0 }
}

// ---------- Prognose Monatsende / Ampel ----------
export function forecastPeriod(doc: Doc, today = todayISO()) {
  const sd = startDay(doc), key = periodKey(today, sd), pr = periodRange(key, sd), L = diffDays(pr.to, pr.from) + 1, dayIdx = diffDays(today, pr.from) + 1
  const spendBy = (k: string) => { const r = periodRange(k, sd), a = new Array(L + 2).fill(0); for (const l of allLegs(doc, r)) if (isCostKind(l.kind)) { const i = diffDays(l.date, r.from); if (i >= 0 && i < a.length) a[i] += -l.cents }; return a }
  const soFarArr = spendBy(key), soFar = sum(soFarArr.slice(0, dayIdx))
  const hist = [1, 2, 3, 4, 5, 6].map((i) => addMonthKey(key, -i)).map((k) => ({ k, a: spendBy(k), len: diffDays(periodRange(k, sd).to, periodRange(k, sd).from) + 1 })).filter((h) => sum(h.a) > 0)
  let projected = soFar, method = 'keine Historie', lo = soFar, hi = soFar, share = 1
  if (hist.length >= 2) {
    const shares = hist.map((h) => { const idx = Math.min(h.len, Math.round((dayIdx / L) * h.len)); return sum(h.a.slice(0, idx)) / sum(h.a) })
    share = Math.max(0.05, sum(shares) / shares.length)
    projected = soFar / share; method = `Tagesprofil aus ${hist.length} Perioden`
    const totals = hist.map((h) => sum(h.a)), med = median(totals), spread = Math.max(0.08, mad(totals) * 1.4826 / (med || 1))
    const rem = Math.max(0, projected - soFar); lo = soFar + rem * Math.max(0.5, 1 - 1.28 * spread * 1.3); hi = soFar + rem * (1 + 1.28 * spread * 1.3)
  } else if (dayIdx > 3) { projected = (soFar / dayIdx) * L; method = 'linear (zu wenig Historie)'; lo = projected * 0.85; hi = projected * 1.15 }
  const totals = periodTotals(doc), plan = planFor(doc, key)
  const consIds = new Set(doc.accounts.filter((a) => a.role === 'consumption').map((a) => a.id))
  const consPct = plan ? sum(plan.distribution.filter((d) => consIds.has(d.accountId)).map((d) => d.pct)) : 0
  const base = plan ? baseIncome(totals, key, plan.baseMode) : 0, allowance = Math.round((base * consPct) / 100)
  let light: 'green' | 'yellow' | 'red' | 'none' = 'none', msg = 'Für eine Ampel fehlen Plan oder Konsumkonto.'
  if (allowance > 0) {
    const r = projected / allowance
    light = r <= 0.95 ? 'green' : r <= 1.05 ? 'yellow' : 'red'
    msg = light === 'green' ? 'Im Rahmen: die Hochrechnung liegt unter dem Konsumbudget.' : light === 'yellow' ? 'Aufpassen: die Hochrechnung liegt nahe am Konsumbudget.' : 'Über Plan: die Hochrechnung überschreitet das Konsumbudget.'
  }
  const left = Math.max(0, L - dayIdx), dailyAllowance = allowance > 0 && left > 0 ? Math.round(Math.max(0, allowance - soFar) / left) : null
  return { key, label: monthLabel(key), day: dayIdx, days: L, soFarCents: Math.round(soFar), projectedCents: Math.round(projected), lowCents: Math.round(lo), highCents: Math.round(hi), method, allowanceCents: allowance, light, message: msg, dailyAllowanceCents: dailyAllowance }
}

// ---------- Muster: Wiederkehrende Zahlungen, Ausreißer ----------
export function recurring(doc: Doc) {
  const g = new Map<string, Tx[]>()
  for (const t of doc.transactions) { if (t.kind !== 'expense' && t.kind !== 'income') continue; const k = (t.amountCents < 0 ? 'o:' : 'i:') + normMerchant(t.counterparty, t.purpose); if (k.length < 4) continue; if (!g.has(k)) g.set(k, []); g.get(k)!.push(t) }
  const out: any[] = []
  for (const [k, l] of g) {
    if (l.length < 3) continue
    const s = [...l].sort((a, b) => (a.date < b.date ? -1 : 1)), gaps = s.slice(1).map((t, i) => diffDays(t.date, s[i]!.date)).filter((x) => x > 0)
    if (gaps.length < 2) continue
    const mg = median(gaps), per = [[7, 'wöchentlich'], [14, '14-tägig'], [30.4, 'monatlich'], [91, 'vierteljährlich'], [365, 'jährlich']].find(([d]) => Math.abs(mg - (d as number)) / (d as number) <= 0.18)
    if (!per) continue
    const amts = s.map((t) => Math.abs(t.amountCents)), med = median(amts), cv = med ? mad(amts) * 1.4826 / med : 1
    const inBand = gaps.filter((x) => Math.abs(x - mg) / mg <= 0.3).length / gaps.length
    if (cv > 0.25 || inBand < 0.6) continue
    const last = s[s.length - 1]!, prevAvg = median(amts.slice(0, -1))
    out.push({ merchant: k.slice(2), direction: k[0] === 'o' ? 'out' : 'in', avgCents: Math.round(med), lastCents: Math.abs(last.amountCents), period: per[1], periodDays: per[0], count: s.length, lastDate: last.date, nextDate: addDays(last.date, Math.round(per[0] as number)), monthlyCents: Math.round(med * (30.4 / (per[0] as number))), changePct: prevAvg ? (Math.abs(last.amountCents) - prevAvg) / prevAvg : 0, confidence: Math.round(Math.min(1, inBand * (1 - cv)) * 100) / 100 })
  }
  return out.sort((a, b) => b.monthlyCents - a.monthlyCents)
}
export function anomalies(doc: Doc, range: Range) {
  const out: { type: string; title: string; text: string; score: number; date?: string; cents?: number }[] = []
  const br = categoryBreakdown(doc, { from: '2000-01-01', to: todayISO() }), cur = periodKey(todayISO(), startDay(doc)), keys = br.keys
  for (const c of br.items) {
    const hist = c.monthly.map((v, i) => ({ v, k: keys[i]! })).filter((x) => x.k < cur && x.v > 0)
    if (hist.length < 4) continue
    const vals = hist.map((x) => x.v), m = median(vals), d = mad(vals) || m * 0.2 || 1
    for (const h of hist) { if (h.k < periodKey(range.from, startDay(doc)) || h.k > periodKey(range.to, startDay(doc))) continue; const z = (0.6745 * (h.v - m)) / d; if (z > 3 && h.v - m > 3000) out.push({ type: 'category', title: `${c.name} im ${monthLabel(h.k)} ungewöhnlich hoch`, text: `${(h.v / 100).toFixed(0)} € gegenüber üblich ca. ${(m / 100).toFixed(0)} € (robuster z-Wert ${z.toFixed(1)}).`, score: Math.min(10, z) * (h.v - m) / 1000, cents: h.v }) }
  }
  const by = new Map<string, Tx[]>(); for (const t of doc.transactions) if (t.kind === 'expense') { const k = normMerchant(t.counterparty, t.purpose); if (k) { if (!by.has(k)) by.set(k, []); by.get(k)!.push(t) } }
  for (const [k, l] of by) {
    if (l.length < 5) continue
    const a = l.map((t) => Math.abs(t.amountCents)), m = median(a), d = mad(a) || m * 0.15 || 1
    for (const t of l) { if (t.date < range.from || t.date > range.to) continue; const z = (0.6745 * (Math.abs(t.amountCents) - m)) / d; if (z > 3.5 && Math.abs(t.amountCents) - m > 2000) out.push({ type: 'tx', title: `Ungewöhnliche Zahlung: ${t.counterparty || k}`, text: `${(Math.abs(t.amountCents) / 100).toFixed(2)} € statt üblich ca. ${(m / 100).toFixed(0)} €.`, score: Math.min(10, z) * (Math.abs(t.amountCents) - m) / 1500, date: t.date, cents: t.amountCents }) }
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 12)
}
export interface Insight { id: string; level: 'good' | 'info' | 'warn' | 'bad'; title: string; text: string; score: number; page?: string }
export function insights(doc: Doc): Insight[] {
  const out: Insight[] = [], today = todayISO(), sd = startDay(doc), cur = periodKey(today, sd)
  const eur = (c: number) => (c / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })
  if (!doc.transactions.length) return [{ id: 'empty', level: 'info', title: 'Noch keine Daten', text: 'Lege unter Konten ein Konto an und importiere Umsätze oder verbinde eine Bank.', score: 100, page: 'accounts' }]
  const fc = forecastPeriod(doc)
  if (fc.allowanceCents > 0) {
    if (fc.light === 'red') out.push({ id: 'fc', level: 'bad', title: 'Konsum liegt voraussichtlich über Plan', text: `Hochrechnung ${eur(fc.projectedCents)} gegen Budget ${eur(fc.allowanceCents)} (${fc.method}).`, score: 90, page: 'household' })
    else if (fc.light === 'yellow') out.push({ id: 'fc', level: 'warn', title: 'Konsum nähert sich dem Plan', text: `Hochrechnung ${eur(fc.projectedCents)} gegen Budget ${eur(fc.allowanceCents)}.`, score: 60, page: 'household' })
    else out.push({ id: 'fc', level: 'good', title: 'Konsum im Plan', text: `Hochrechnung ${eur(fc.projectedCents)} gegen Budget ${eur(fc.allowanceCents)}.`, score: 20, page: 'household' })
  }
  const lr = limitsReport(doc, { from: periodRange(cur, sd).from, to: today })
  const m = lr.months[lr.months.length - 1]
  for (const l of m?.limits ?? []) if (l.usage > 1 && l.limitCents > 0) out.push({ id: 'lim_' + l.categoryId, level: 'bad', title: `${l.name}: Limit überschritten`, text: `${eur(l.actualCents)} von ${eur(l.limitCents)} (${Math.round(l.usage * 100)} %).`, score: 70 + Math.min(20, (l.usage - 1) * 50), page: 'household' })
  else if (l.usage > 0.85 && l.limitCents > 0 && !m!.partial === false) out.push({ id: 'lim_' + l.categoryId, level: 'warn', title: `${l.name}: ${Math.round(l.usage * 100)} % des Limits`, text: `${eur(l.actualCents)} von ${eur(l.limitCents)}.`, score: 50, page: 'household' })
  for (const d of m?.distribution ?? []) if (d.openCents > 100 && !m!.partial === false && d.role !== 'distribution') out.push({ id: 'dist_' + d.accountId, level: 'info', title: `Verteilung offen: ${d.name}`, text: `Soll ${eur(d.sollCents)}, bisher ${eur(d.istCents)}; offen ${eur(d.openCents)}.`, score: 45, page: 'household' })
  for (const a of anomalies(doc, { from: addDays(today, -60), to: today }).slice(0, 2)) out.push({ id: 'an_' + a.title, level: 'warn', title: a.title, text: a.text, score: 40 + Math.min(30, a.score) })
  for (const r of recurring(doc)) if (r.direction === 'out' && r.changePct > 0.1 && r.count >= 4) out.push({ id: 'rec_' + r.merchant, level: 'info', title: `${r.merchant}: Betrag gestiegen`, text: `Letzte Zahlung ${eur(r.lastCents)} statt üblich ${eur(r.avgCents)} (${r.period}).`, score: 35, page: 'analysis' })
  const unc = doc.transactions.filter((t) => t.kind === 'expense' && !t.categoryId).length
  if (unc > 0) out.push({ id: 'unc', level: 'info', title: `${unc} Ausgaben ohne Kategorie`, text: 'Im Posteingang der Umsätze mit einem Klick zuordnen; ATLAS lernt daraus Regeln.', score: 30 + Math.min(30, unc / 3), page: 'transactions' })
  const lastTx = doc.transactions.reduce((mx, t) => (t.date > mx ? t.date : mx), '')
  if (lastTx && diffDays(today, lastTx) > 10) out.push({ id: 'stale', level: 'warn', title: 'Daten sind nicht aktuell', text: `Letzte Buchung vom ${lastTx.split('-').reverse().join('.')}. Bankdaten aktualisieren.`, score: 55, page: 'accounts' })
  const rc = reconcile(doc); if (rc.length) out.push({ id: 'rec', level: 'warn', title: 'Kontoabgleich zeigt Lücken', text: `${rc.length} Abweichung(en) zwischen Salden und Umsätzen. Möglicherweise fehlen Buchungen.`, score: 50, page: 'accounts' })
  const reserve = doc.accounts.filter((a) => a.role === 'reserve'), plan = planFor(doc, cur)
  if (reserve.length && plan?.reserveTargetMonths) { const bal = makeBalanceFn(doc), res = sum(reserve.map((a) => bal(a.id, today).cents)), avg = overview(doc, { from: addDays(today, -180), to: today }).avgMonthlyExpense; if (avg > 0) { const months = res / avg; out.push({ id: 'reserve', level: months >= plan.reserveTargetMonths ? 'good' : 'info', title: `Reserve deckt ${months.toFixed(1)} Monatsausgaben`, text: `Ziel laut Plan: ${plan.reserveTargetMonths} Monate.`, score: months >= plan.reserveTargetMonths ? 15 : 40 }) } }
  const perf = performance(doc); if (perf && perf.stale > 45) out.push({ id: 'val', level: 'info', title: 'Depotbewertung veraltet', text: `Letzter Kursstand vor ${perf.stale} Tagen. Aktuellen Depotwert unter Depot eintragen.`, score: 38, page: 'portfolio' })
  void holdings
  return out.sort((a, b) => b.score - a.score)
}
