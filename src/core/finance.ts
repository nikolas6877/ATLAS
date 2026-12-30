import type { Account, Doc, Kind, Plan, ReportTemplate, Settings, Tx } from '../shared/types'
import { DEFAULT_CATEGORIES, DEFAULT_INCOME_SOURCES, DEFAULT_RULES, classify, norm, normMerchant, sortRules } from './categorize'
import { ParsedRow, fingerprint, planImport } from './importers'
import { addDays, diffDays, monthKey, monthStart } from './dates'

export const uid = (): string => (globalThis as any).crypto.randomUUID()
export const SCHEMA_VERSION = 1
export const APP_VERSION = '0.1.0'
export const net = (t: Tx) => t.amountCents + (t.feeCents ?? 0) + (t.taxCents ?? 0)

export const DEFAULT_SETTINGS: Settings = {
  periodStartDay: 1, taxes: { allowanceCents: 100000, ratePct: 26.375 },
  ai: { provider: 'anthropic', model: 'claude-haiku-4-5-20251001', maxTokens: 1500, historyTurns: 6, shareMerchants: true },
  autolockMin: 10, backupDir: '', ui: {}, incomeBaseDefault: 'avg3'
}
export function defaultTemplates(): ReportTemplate[] {
  const S = (ids: [string, string][]) => ids.map(([id, title]) => ({ id, title, enabled: true }))
  return [
    { id: 'tpl_week', name: 'Wochenbericht', kind: 'week', subtitle: 'Kurzüberblick der Woche', sections: S([['kpi', 'Kennzahlen'], ['categories', 'Ausgaben nach Kategorie'], ['topTx', 'Größte Buchungen']]) },
    { id: 'tpl_month', name: 'Monatsbericht', kind: 'month', subtitle: 'Finanzbericht des Monats', sections: S([['kpi', 'Kennzahlen'], ['cashflow', 'Einnahmen und Ausgaben'], ['categories', 'Ausgaben nach Kategorie'], ['limits', 'Limits: Plan gegen Ist'], ['household', 'Haushalt: Verteilung'], ['networth', 'Vermögensentwicklung'], ['insights', 'Erkenntnisse'], ['topTx', 'Größte Buchungen']]) },
    { id: 'tpl_quarter', name: 'Quartalsbericht', kind: 'quarter', subtitle: 'Finanzbericht des Quartals', sections: S([['kpi', 'Kennzahlen'], ['cashflow', 'Einnahmen und Ausgaben'], ['categories', 'Ausgaben nach Kategorie'], ['limits', 'Limits: Plan gegen Ist'], ['household', 'Haushalt: Verteilung'], ['networth', 'Vermögensentwicklung'], ['portfolio', 'Depot'], ['recurring', 'Wiederkehrende Zahlungen'], ['insights', 'Erkenntnisse']]) },
    { id: 'tpl_year', name: 'Jahresbericht', kind: 'year', subtitle: 'Finanzbericht des Jahres', sections: S([['kpi', 'Kennzahlen'], ['cashflow', 'Einnahmen und Ausgaben'], ['categories', 'Ausgaben nach Kategorie'], ['limits', 'Limits: Plan gegen Ist'], ['household', 'Haushalt: Verteilung'], ['networth', 'Vermögensentwicklung'], ['portfolio', 'Depot und Rendite'], ['recurring', 'Wiederkehrende Zahlungen'], ['insights', 'Erkenntnisse']]) }
  ]
}
export function newDoc(profile: 'real' | 'demo'): Doc {
  return {
    schema: SCHEMA_VERSION, meta: { id: uid(), createdAt: new Date().toISOString(), appVersion: APP_VERSION, profile },
    settings: structuredClone(DEFAULT_SETTINGS), secrets: { aiKeys: {}, logins: {} },
    accounts: [], categories: structuredClone(DEFAULT_CATEGORIES), incomeSources: structuredClone(DEFAULT_INCOME_SOURCES), rules: structuredClone(DEFAULT_RULES),
    transactions: [], imports: [], balances: [], plans: [], epochs: [], events: [], valuations: [], securities: [], scenarios: [], connections: [], chats: [],
    reportTemplates: defaultTemplates(), reports: [], importProfiles: {}, audit: []
  }
}
export function audit(doc: Doc, a: string, d: any) { doc.audit.push({ t: new Date().toISOString(), a, d }); if (doc.audit.length > 4000) doc.audit.splice(0, doc.audit.length - 4000) }

// ---------- Buchungs-Beine (Legs): trennt Hauptbetrag, Gebühr und Steuer sowie Splits ----------
export interface Leg { txId: string; accountId: string; date: string; cents: number; kind: Kind; categoryId?: string | null; incomeSourceId?: string | null; oneOff?: boolean; merchant: string }
export function legsOf(t: Tx): Leg[] {
  const out: Leg[] = []
  const base = { txId: t.id, accountId: t.accountId, date: t.date, oneOff: t.oneOff, merchant: normMerchant(t.counterparty, t.purpose) }
  if (t.amountCents !== 0) {
    if (t.splits?.length) {
      let rest = t.amountCents
      for (const s of t.splits) { out.push({ ...base, cents: s.cents, kind: t.kind, categoryId: s.categoryId, incomeSourceId: t.incomeSourceId }); rest -= s.cents }
      if (rest !== 0) out.push({ ...base, cents: rest, kind: t.kind, categoryId: t.categoryId, incomeSourceId: t.incomeSourceId })
    } else out.push({ ...base, cents: t.amountCents, kind: t.kind, categoryId: t.categoryId, incomeSourceId: t.incomeSourceId })
  }
  if (t.feeCents) out.push({ ...base, cents: t.feeCents, kind: 'fee', categoryId: 'c_gebuehren' })
  if (t.taxCents) out.push({ ...base, cents: t.taxCents, kind: 'tax', categoryId: 'c_gebuehren' })
  return out
}
export const isIncomeKind = (k: Kind) => k === 'income' || k === 'bonus' || k === 'dividend' || k === 'interest'
export const isCostKind = (k: Kind) => k === 'expense' || k === 'fee' || k === 'tax'

// ---------- Salden ----------
export interface BalanceFn { (accountId: string, date: string): { cents: number; anchored: boolean } }
export function makeBalanceFn(doc: Doc): BalanceFn {
  const byAcc = new Map<string, { dates: string[]; prefix: number[] }>()
  const txs = [...doc.transactions].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  const tmp = new Map<string, Tx[]>()
  for (const t of txs) { if (!tmp.has(t.accountId)) tmp.set(t.accountId, []); tmp.get(t.accountId)!.push(t) }
  for (const [id, list] of tmp) { let s = 0; byAcc.set(id, { dates: list.map((t) => t.date), prefix: list.map((t) => (s += net(t))) }) }
  const upto = (id: string, date: string): number => { // Summe aller Buchungen mit Datum <= date
    const e = byAcc.get(id); if (!e) return 0
    let lo = 0, hi = e.dates.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (e.dates[mid]! <= date) lo = mid + 1; else hi = mid }
    return lo === 0 ? 0 : e.prefix[lo - 1]!
  }
  const snaps = new Map<string, { date: string; cents: number }[]>()
  for (const b of doc.balances) { if (!snaps.has(b.accountId)) snaps.set(b.accountId, []); snaps.get(b.accountId)!.push(b) }
  for (const l of snaps.values()) l.sort((a, b) => (a.date < b.date ? -1 : 1))
  return (accountId, date) => {
    const l = snaps.get(accountId)
    if (!l?.length) return { cents: upto(accountId, date), anchored: false }
    let best = l[0]!, bd = Math.abs(diffDays(best.date, date))
    for (const s of l) { const dd = Math.abs(diffDays(s.date, date)); if (dd <= bd) { best = s; bd = dd } }
    return { cents: best.cents + (upto(accountId, date) - upto(accountId, best.date)), anchored: true }
  }
}
export function reconcile(doc: Doc): { accountId: string; from: string; to: string; expectedCents: number; actualCents: number; diffCents: number }[] {
  const out: any[] = []
  const bal = (id: string, d: string) => makeBalanceFn({ ...doc, balances: [] })(id, d).cents
  for (const a of doc.accounts) {
    const l = doc.balances.filter((b) => b.accountId === a.id).sort((x, y) => (x.date < y.date ? -1 : 1))
    for (let i = 1; i < l.length; i++) {
      const exp = bal(a.id, l[i]!.date) - bal(a.id, l[i - 1]!.date), act = l[i]!.cents - l[i - 1]!.cents
      if (Math.abs(exp - act) > 1) out.push({ accountId: a.id, from: l[i - 1]!.date, to: l[i]!.date, expectedCents: exp, actualCents: act, diffCents: act - exp })
    }
  }
  return out
}

// ---------- Umbuchungen ----------
export interface TransferSuggestion { outId: string; inId: string; cents: number; date: string; fromAccountId: string; toAccountId: string }
function transferCandidates(doc: Doc, onlyAuto: boolean) {
  const ownIban = new Map<string, string>(); for (const a of doc.accounts) if (a.iban) ownIban.set(a.iban.replace(/\s/g, '').toUpperCase(), a.id)
  const free = doc.transactions.filter((t) => !t.manual?.kind && !t.transferPairId && (t.kind === 'expense' || t.kind === 'income' || t.kind === 'transfer'))
  const ibanOf = (t: Tx) => (t.counterIban ? ownIban.get(t.counterIban.toUpperCase()) : undefined)
  const outs = free.filter((t) => t.amountCents < 0), ins = free.filter((t) => t.amountCents > 0)
  const byAbs = new Map<number, Tx[]>(); for (const t of ins) { const k = t.amountCents; if (!byAbs.has(k)) byAbs.set(k, []); byAbs.get(k)!.push(t) }
  const pairs: TransferSuggestion[] = [], used = new Set<string>()
  for (const o of outs) {
    const cands = (byAbs.get(-o.amountCents) ?? []).filter((i) => i.accountId !== o.accountId && !used.has(i.id) && Math.abs(diffDays(i.date, o.date)) <= 3)
    if (!cands.length) continue
    const evidence = (i: Tx) => ibanOf(o) === i.accountId || ibanOf(i) === o.accountId
    const ev = cands.filter(evidence)
    const pick = ev.length ? ev.sort((a, b) => Math.abs(diffDays(a.date, o.date)) - Math.abs(diffDays(b.date, o.date)))[0]! : (cands.length === 1 && -o.amountCents >= 500 ? cands[0]! : null)
    if (!pick) continue
    const sure = ev.length > 0 || (-o.amountCents >= 2000 && Math.abs(diffDays(pick.date, o.date)) <= 2)
    if (onlyAuto && !sure) continue
    used.add(pick.id)
    pairs.push({ outId: o.id, inId: pick.id, cents: -o.amountCents, date: o.date, fromAccountId: o.accountId, toAccountId: pick.accountId })
  }
  return { pairs, ownIban, free, ibanOf }
}
export function pairTransfer(doc: Doc, outId: string, inId: string) {
  const o = doc.transactions.find((t) => t.id === outId), i = doc.transactions.find((t) => t.id === inId)
  if (!o || !i) return
  const pid = uid()
  for (const t of [o, i]) { t.kind = 'transfer'; t.transferPairId = pid; t.categoryId = null; t.incomeSourceId = null }
  o.transferToAccountId = i.accountId; i.transferToAccountId = o.accountId
}
export function detectTransfers(doc: Doc): number {
  const { pairs, free, ibanOf } = transferCandidates(doc, true)
  for (const p of pairs) pairTransfer(doc, p.outId, p.inId)
  let n = pairs.length
  for (const t of free) { // einseitig: Gegen-IBAN gehört zu eigenem Konto
    if (t.transferPairId) continue
    const to = ibanOf(t)
    if (to && to !== t.accountId && t.kind !== 'transfer') { t.kind = 'transfer'; t.transferToAccountId = to; t.categoryId = null; t.incomeSourceId = null; n++ }
    else if (to && to !== t.accountId) t.transferToAccountId = to
  }
  return n
}
export const suggestTransfers = (doc: Doc): TransferSuggestion[] => {
  const auto = new Set(transferCandidates(doc, true).pairs.map((p) => p.outId))
  return transferCandidates(doc, false).pairs.filter((p) => !auto.has(p.outId))
}
export function unpair(doc: Doc, txId: string) {
  const t = doc.transactions.find((x) => x.id === txId); if (!t) return
  const pid = t.transferPairId
  for (const x of doc.transactions) if (pid && x.transferPairId === pid || x.id === txId) { x.transferPairId = null; x.transferToAccountId = null; x.kind = x.amountCents < 0 ? 'expense' : 'income'; x.manual = { ...(x.manual ?? {}), kind: true } }
}
/** Geldflüsse zwischen eigenen Konten: from → to → Summe */
export function transferFlows(doc: Doc, range?: { from: string; to: string }): { from: string; to: string; cents: number; date: string; txId: string }[] {
  const out: any[] = [], seen = new Set<string>()
  for (const t of doc.transactions) {
    if (t.kind !== 'transfer') continue
    if (range && (t.date < range.from || t.date > range.to)) continue
    if (t.transferPairId) { if (seen.has(t.transferPairId)) continue; seen.add(t.transferPairId); const o = t.amountCents < 0 ? t : doc.transactions.find((x) => x.transferPairId === t.transferPairId && x.amountCents < 0); if (!o) continue; out.push({ from: o.accountId, to: o.transferToAccountId, cents: -o.amountCents, date: o.date, txId: o.id }) }
    else if (t.transferToAccountId) out.push(t.amountCents < 0 ? { from: t.accountId, to: t.transferToAccountId, cents: -t.amountCents, date: t.date, txId: t.id } : { from: t.transferToAccountId, to: t.accountId, cents: t.amountCents, date: t.date, txId: t.id })
  }
  return out
}

// ---------- Import ----------
export function applyAuto(doc: Doc, t: Tx) {
  if (t.manual?.category) return
  const rule = classify(t, sortRules(doc.rules))
  if (rule?.kind && !t.manual?.kind) t.kind = rule.kind
  if (isIncomeKind(t.kind)) {
    t.incomeSourceId = rule?.incomeSourceId ?? t.incomeSourceId ?? (t.kind === 'income' ? 'inc_sonstiges' : t.kind === 'bonus' ? 'inc_praemie' : 'inc_kapital')
  } else if (t.kind === 'expense') { if (rule?.categoryId) t.categoryId = rule.categoryId }
}
function existingIndex(doc: Doc, accountId: string) {
  const existingKeys = new Set<string>(), fpCount = new Map<string, number>()
  for (const t of doc.transactions) {
    if (t.accountId !== accountId) continue
    existingKeys.add(t.key)
    if (!t.key.includes('|x|') && !t.key.startsWith('m|')) { const fp = t.key.slice(0, t.key.lastIndexOf('#')); fpCount.set(fp, (fpCount.get(fp) ?? 0) + 1) }
  }
  return { existingKeys, fpCount }
}
export function previewImport(doc: Doc, accountId: string, rows: ParsedRow[]): { added: number; skipped: number } {
  const { existingKeys, fpCount } = existingIndex(doc, accountId), r = planImport(existingKeys, fpCount, accountId, rows)
  return { added: r.add.length, skipped: r.skipped }
}
export function commitImport(doc: Doc, accountId: string, rows: ParsedRow[], meta: { source: 'csv' | 'bank'; filename?: string; profile?: string }): { added: number; skipped: number; batchId: string } {
  const acc = doc.accounts.find((a) => a.id === accountId)
  const { existingKeys, fpCount } = existingIndex(doc, accountId)
  const { add, skipped } = planImport(existingKeys, fpCount, accountId, rows)
  const batchId = uid(), ids: string[] = []
  for (const { row, key } of add) {
    const kind: Kind = row.kind ?? (row.cents < 0 ? 'expense' : 'income')
    const t: Tx = { id: uid(), accountId, date: row.date, ts: row.ts, amountCents: row.cents, feeCents: row.feeCents, taxCents: row.taxCents, currency: row.currency ?? acc?.currency ?? 'EUR', counterparty: row.counterparty, counterIban: row.counterIban, purpose: row.purpose, kind, sec: row.sec, extId: row.extId, key, source: meta.source, batchId, createdAt: new Date().toISOString() }
    applyAuto(doc, t); doc.transactions.push(t); ids.push(t.id)
    if (row.sec?.isin && !doc.securities.find((s) => s.isin === row.sec!.isin)) doc.securities.push({ isin: row.sec.isin, name: row.sec.name ?? row.sec.isin, assetClass: row.sec.assetClass })
  }
  doc.imports.push({ id: batchId, at: new Date().toISOString(), source: meta.source, filename: meta.filename, accountId, added: add.length, skipped, txIds: ids, profile: meta.profile })
  detectTransfers(doc)
  doc.transactions.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.ts ?? '') < (a.ts ?? '') ? -1 : 1))
  audit(doc, 'import', { batchId, added: add.length, skipped, source: meta.source })
  return { added: add.length, skipped, batchId }
}
export function undoImport(doc: Doc, batchId: string): number {
  const b = doc.imports.find((x) => x.id === batchId); if (!b) return 0
  const ids = new Set(b.txIds), before = doc.transactions.length
  doc.transactions = doc.transactions.filter((t) => !ids.has(t.id))
  for (const t of doc.transactions) if (t.transferPairId && !doc.transactions.some((x) => x.id !== t.id && x.transferPairId === t.transferPairId)) { t.transferPairId = null; if (!t.transferToAccountId) t.kind = t.amountCents < 0 ? 'expense' : 'income' }
  doc.imports = doc.imports.filter((x) => x.id !== batchId)
  audit(doc, 'import.undo', { batchId })
  return before - doc.transactions.length
}
export function addManualTx(doc: Doc, p: { accountId: string; date: string; cents: number; counterparty: string; purpose?: string; kind?: Kind; categoryId?: string | null; incomeSourceId?: string | null; note?: string }): Tx {
  const acc = doc.accounts.find((a) => a.id === p.accountId)
  const id = uid()
  const t: Tx = { id, accountId: p.accountId, date: p.date, amountCents: p.cents, currency: acc?.currency ?? 'EUR', counterparty: p.counterparty, purpose: p.purpose ?? '', kind: p.kind ?? (p.cents < 0 ? 'expense' : 'income'), categoryId: p.categoryId ?? null, incomeSourceId: p.incomeSourceId ?? null, key: `m|${id}`, source: 'manual', note: p.note, manual: p.categoryId || p.kind ? { category: !!p.categoryId, kind: !!p.kind } : undefined, createdAt: new Date().toISOString() }
  if (!t.categoryId) applyAuto(doc, t)
  doc.transactions.push(t); doc.transactions.sort((a, b) => (a.date < b.date ? 1 : -1))
  audit(doc, 'tx.add', { id }); detectTransfers(doc)
  return t
}
/** Lernen: Händler → Kategorie als Regel anlegen und auf alle nicht manuell gesetzten Buchungen anwenden */
export function learnRule(doc: Doc, txId: string, categoryId: string): number {
  const t = doc.transactions.find((x) => x.id === txId); if (!t) return 0
  const value = normMerchant(t.counterparty, t.purpose); if (value.length < 3) return 0
  doc.rules = doc.rules.filter((r) => !(r.learned && r.field === 'counterparty' && r.value === value))
  doc.rules.push({ id: uid(), field: 'counterparty', op: 'contains', value, categoryId, priority: 100, learned: true })
  let n = 0
  for (const x of doc.transactions) if (x.kind === 'expense' && !x.manual?.category && norm(x.counterparty).includes(value) && x.categoryId !== categoryId) { x.categoryId = categoryId; n++ }
  return n
}
export function reapplyRules(doc: Doc, onlyEmpty = true): number {
  let n = 0; const sorted = sortRules(doc.rules)
  for (const t of doc.transactions) {
    if (t.manual?.category || (t.kind !== 'expense' && !isIncomeKind(t.kind))) continue
    const r = classify(t, sorted); if (!r) continue
    if (t.kind === 'expense' && r.categoryId && (!onlyEmpty || !t.categoryId) && t.categoryId !== r.categoryId) { t.categoryId = r.categoryId; n++ }
    if (isIncomeKind(t.kind) && r.incomeSourceId && t.incomeSourceId !== r.incomeSourceId && !onlyEmpty) { t.incomeSourceId = r.incomeSourceId; n++ }
  }
  return n
}
export const planFor = (doc: Doc, key: string): Plan | null => {
  const list = doc.plans.filter((p) => p.validFrom <= monthStart(key)).sort((a, b) => (a.validFrom < b.validFrom ? 1 : -1))
  return list[0] ?? null
}
export const childrenOf = (doc: Doc, id: string): string[] => { const out = [id]; for (const c of doc.categories) if (c.parentId === id) out.push(...childrenOf(doc, c.id)); return out }
export const topCategoryOf = (doc: Doc, id: string | null | undefined): string => {
  if (!id) return 'c_none'
  let c = doc.categories.find((x) => x.id === id), guard = 0
  while (c?.parentId && guard++ < 5) c = doc.categories.find((x) => x.id === c!.parentId)
  return c?.id ?? 'c_none'
}
export const accountName = (doc: Doc, id: string | null | undefined) => doc.accounts.find((a) => a.id === id)?.name ?? '—'
export { fingerprint, addDays, monthKey }
