import type { Chat, ChatMsg, Doc } from '../shared/types'
import { AtlasError } from '../shared/errors'
import { addDays, addMonths, todayISO } from '../core/dates'
import { accountsSnapshot, anomalies, categoryBreakdown, forecastPeriod, insights, limitsReport, netWorthSeries, overview, recurring } from '../core/analytics'
import { holdings, performance } from '../core/portfolio'
import { affordability, compoundReport, projectLiquidity } from '../core/future'
import { uid } from '../core/finance'
import { norm } from '../core/categorize'

const E = (c: number) => Math.round(c) / 100
const range = (i: any) => ({ from: i?.from ?? addMonths(todayISO(), -12), to: i?.to ?? todayISO() })
const obj = (props: Record<string, any>, req: string[] = []) => ({ type: 'object', properties: props, required: req })
const R = { from: { type: 'string', description: 'Start YYYY-MM-DD' }, to: { type: 'string', description: 'Ende YYYY-MM-DD' } }
export const TOOLS = [
  { name: 'get_overview', description: 'Kennzahlen je Periode: Einnahmen, Ausgaben, Netto, Sparquote, investiert, Salden/Vermögen. Standard: letzte 12 Monate.', input_schema: obj(R) },
  { name: 'get_categories', description: 'Ausgaben nach Kategorie (mit Unterkategorien und Monatsverlauf) im Zeitraum.', input_schema: obj(R) },
  { name: 'search_transactions', description: 'Buchungen suchen/filtern. Gibt höchstens 40 Zeilen zurück; nutze Filter statt alles zu laden.', input_schema: obj({ ...R, text: { type: 'string' }, category: { type: 'string', description: 'Kategoriename (Teilstring)' }, account: { type: 'string', description: 'Kontoname (Teilstring)' }, kind: { type: 'string', enum: ['income', 'expense', 'transfer', 'trade', 'dividend', 'interest', 'bonus', 'tax', 'fee'] }, min_eur: { type: 'number' }, max_eur: { type: 'number' }, limit: { type: 'number' } }) },
  { name: 'get_limits', description: 'Haushalts-Limits (Prozent der Einnahmen), Ist, Abweichung, Verteilungsplan Soll/Ist je Periode sowie ehrlicher Rückblick (Trefferquote).', input_schema: obj(R) },
  { name: 'get_net_worth', description: 'Vermögensverlauf (Konten + Depot) mit Punkten über die Zeit.', input_schema: obj({ ...R, points: { type: 'number' } }) },
  { name: 'get_portfolio', description: 'Depot: Positionen, Einstand, Wert, Gewinn, XIRR-Rendite, Datenstand der Kurse.', input_schema: obj({}) },
  { name: 'forecast_period', description: 'Hochrechnung der laufenden Periode (Monatsende) mit Bandbreite und Ampel gegen das Konsumbudget.', input_schema: obj({}) },
  { name: 'compound', description: 'Zinseszins-/Sparplan-Rechner mit exakten Formeln, Monte-Carlo-Bandbreite, Rückwärtsrechnung (Zielbetrag). Raten als Dezimalzahl (0.07 = 7 %).', input_schema: obj({ pv: { type: 'number', description: 'Startkapital €' }, pmt: { type: 'number', description: 'Monatliche Sparrate €' }, rPa: { type: 'number' }, sigmaPa: { type: 'number', description: 'Jährliche Schwankung, z. B. 0.15' }, years: { type: 'number' }, timing: { type: 'string', enum: ['end', 'begin'] }, target: { type: 'number' }, inflPa: { type: 'number' }, terPa: { type: 'number' }, pmtGrowthPa: { type: 'number' } }, ['pv', 'pmt', 'rPa', 'years']) },
  { name: 'project_liquidity', description: 'Liquiditätszeitstrahl in die Zukunft inkl. geplanter Ereignisse und Bandbreite.', input_schema: obj({ months: { type: 'number' } }) },
  { name: 'affordability', description: 'Kann ich mir eine einmalige Ausgabe leisten? Ampel + Liquiditätsminimum.', input_schema: obj({ amount_eur: { type: 'number' }, date: { type: 'string' } }, ['amount_eur', 'date']) },
  { name: 'get_recurring', description: 'Erkannte wiederkehrende Zahlungen (Abos, Verträge, Gehalt).', input_schema: obj({}) },
  { name: 'get_anomalies', description: 'Ungewöhnliche Kategorien/Zahlungen (robuste Statistik).', input_schema: obj(R) },
  { name: 'get_insights', description: 'Wichtigste aktuelle Erkenntnisse und Warnungen.', input_schema: obj({}) },
  { name: 'get_accounts', description: 'Konten mit Rolle, Saldo, Depotwert, Datenstand, Kontoabgleich.', input_schema: obj({}) },
  { name: 'get_plan', description: 'Haushaltspläne (Versionen), Epochen und geplante Ereignisse.', input_schema: obj({}) },
  { name: 'list_report_templates', description: 'PDF-Berichtsvorlagen und ihre Abschnitte.', input_schema: obj({}) }
]
export function runTool(doc: Doc, name: string, i: any): any {
  const share = doc.settings.ai.shareMerchants
  switch (name) {
    case 'get_overview': { const o = overview(doc, range(i)); return { range: o.range, income: E(o.incomeCents), expense: E(o.expenseCents), net: E(o.netCents), savingsRate: o.savingsRate, invested: E(o.investedCents), reserve: E(o.reserveCents), avgMonthlyExpense: E(o.avgMonthlyExpense), unclassified: o.unclassified, netWorth: E(o.snapshot.totalCents), liquid: E(o.snapshot.liquidCents), months: o.months.map((m) => ({ k: m.key, in: E(m.income), out: E(m.expense), net: E(m.net), partial: m.partial || undefined })) } }
    case 'get_categories': { const b = categoryBreakdown(doc, range(i)); return { total: E(b.total), months: b.keys, items: b.items.slice(0, 14).map((c) => ({ name: c.name, eur: E(c.cents), share: Math.round(c.share * 1000) / 10, n: c.count, monthly: c.monthly.map(E), sub: c.children.slice(0, 5).map((s) => ({ name: s.name, eur: E(s.cents) })) })) } }
    case 'search_transactions': {
      const r = range(i), q = norm(i?.text ?? ''), cat = norm(i?.category ?? ''), acc = norm(i?.account ?? ''), lim = Math.min(40, i?.limit ?? 25)
      const rows = doc.transactions.filter((t) => t.date >= r.from && t.date <= r.to && (!i?.kind || t.kind === i.kind) && (!q || norm(t.counterparty + ' ' + t.purpose).includes(q)) && (!acc || norm(doc.accounts.find((a) => a.id === t.accountId)?.name ?? '').includes(acc)) && (!cat || norm(doc.categories.find((c) => c.id === t.categoryId)?.name ?? '').includes(cat)) && (i?.min_eur == null || Math.abs(t.amountCents) >= i.min_eur * 100) && (i?.max_eur == null || Math.abs(t.amountCents) <= i.max_eur * 100))
      return { matches: rows.length, sum: E(rows.reduce((s, t) => s + t.amountCents, 0)), rows: rows.slice(0, lim).map((t) => ({ d: t.date, who: share ? t.counterparty.slice(0, 40) : '(ausgeblendet)', why: share ? t.purpose.slice(0, 60) : '', eur: E(t.amountCents), cat: doc.categories.find((c) => c.id === t.categoryId)?.name, kind: t.kind })) }
    }
    case 'get_limits': { const l = limitsReport(doc, range(i)); return { months: l.months.slice(-12).map((m) => ({ k: m.key, plan: m.plan?.name, base: E(m.baseCents), partial: m.partial || undefined, limits: m.limits.map((x) => ({ n: x.name, pct: x.pct, limit: E(x.limitCents), actual: E(x.actualCents), ok: x.ok })), dist: m.distribution.map((d) => ({ n: d.name, pct: d.pct, soll: E(d.sollCents), ist: E(d.istCents) })) })), review: l.review.map((r) => ({ n: r.name, hit: Math.round(r.hitRate * 100), avgPct: r.avgActualPct && Math.round(r.avgActualPct * 10) / 10, planPct: r.avgPlanPct, medianDiff: E(r.medianDiffCents), trend: r.trend })) } }
    case 'get_net_worth': { const s = netWorthSeries(doc, range(i), Math.min(36, i?.points ?? 18)); return { accounts: s.accounts.map((a) => a.name), points: s.points.map((p) => ({ d: p.date, total: E(p.totalCents), depot: E(p.depotCents), depotExact: Math.round(p.depotExactShare * 100) })) } }
    case 'get_portfolio': { const h = holdings(doc), p = performance(doc); return { perf: p && { asOf: p.asOf, value: E(p.valueCents), invested: E(p.investedCents), gain: E(p.gainCents), gainPct: p.gainPct, xirr: p.xirr, staleDays: p.stale }, holdings: h.filter((x) => x.shares > 0).map((x) => ({ n: x.name, shares: Math.round(x.shares * 1e4) / 1e4, cost: E(x.costCents), value: x.valueCents && E(x.valueCents), plPct: x.plPct, w: Math.round(x.weight * 1000) / 10, priceQuality: x.quality })) } }
    case 'forecast_period': { const f = forecastPeriod(doc); return { period: f.label, day: f.day, days: f.days, soFar: E(f.soFarCents), projected: E(f.projectedCents), low: E(f.lowCents), high: E(f.highCents), budget: E(f.allowanceCents), light: f.light, dailyAllowance: f.dailyAllowanceCents && E(f.dailyAllowanceCents), method: f.method } }
    case 'compound': { const c = compoundReport({ pv: i.pv, pmt: i.pmt, rPa: i.rPa, sigmaPa: i.sigmaPa ?? 0.15, years: i.years, timing: i.timing ?? 'end', target: i.target, inflPa: i.inflPa, terPa: i.terPa, pmtGrowthPa: i.pmtGrowthPa, paths: 3000 }); const keep = (a: number[]) => a.filter((_, k) => k % Math.max(1, Math.floor(a.length / 8)) === 0 || k === a.length - 1); return { fv: Math.round(c.fv), fvReal: Math.round(c.fvReal), contributed: Math.round(c.contributed), gain: Math.round(c.gain), requiredPmt: c.requiredPmt && Math.round(c.requiredPmt * 100) / 100, monthsToTarget: c.monthsToTarget, targetDate: c.targetDate, probTargetAtEnd: c.probTargetAtEnd, mc: { p05: Math.round(c.mc.final.p05), p25: Math.round(c.mc.final.p25), p50: Math.round(c.mc.final.p50), p75: Math.round(c.mc.final.p75), p95: Math.round(c.mc.final.p95), probLoss: c.mc.probLoss }, years: keep(c.series.labels), det: keep(c.series.deterministic).map(Math.round) } }
    case 'project_liquidity': { const p = projectLiquidity(doc, { months: Math.min(60, i?.months ?? 12) }); return { start: E(p.startCents), monthlyNet: E(p.monthlyNetCents), sd: E(p.monthlySdCents), lowest: E(p.lowestCents), lowestAt: p.lowestAt, probBelowZero: p.probBelowZero, points: p.points.filter((_, k) => k % 2 === 1 || k === p.points.length - 1).map((x) => ({ k: x.key, exp: E(x.expected), lo: E(x.low), hi: E(x.high), ev: x.events.join(',') || undefined })) } }
    case 'affordability': { const a = affordability(doc, { amountCents: Math.round(i.amount_eur * 100), date: i.date }); return { verdict: a.verdict, lowestWith: E(a.withIt.lowestCents), lowestAt: a.withIt.lowestAt, probBelowZero: a.withIt.probBelowZero, lowestWithout: E(a.without.lowestCents) } }
    case 'get_recurring': return recurring(doc).slice(0, 25).map((r) => ({ who: share ? r.merchant : '(ausgeblendet)', dir: r.direction, avg: E(r.avgCents), period: r.period, monthly: E(r.monthlyCents), next: r.nextDate, change: Math.round(r.changePct * 100) }))
    case 'get_anomalies': return anomalies(doc, range(i)).map((a) => ({ title: a.title, text: a.text }))
    case 'get_insights': return insights(doc).slice(0, 8).map((x) => ({ level: x.level, title: x.title, text: x.text }))
    case 'get_accounts': { const s = accountsSnapshot(doc); return { total: E(s.totalCents), liquid: E(s.liquidCents), accounts: s.rows.map((r) => ({ name: r.name, role: r.role, type: r.type, cash: E(r.cashCents), depot: E(r.depotCents), lastTx: r.lastTxDate })), gaps: s.reconcile.length } }
    case 'get_plan': return { plans: doc.plans.map((p) => ({ name: p.name, from: p.validFrom, base: p.baseMode, reserveMonths: p.reserveTargetMonths, dist: p.distribution.map((d) => ({ acc: doc.accounts.find((a) => a.id === d.accountId)?.name, pct: d.pct })), limits: p.limits.map((l) => ({ cat: doc.categories.find((c) => c.id === l.categoryId)?.name, pct: l.pct })) })), epochs: doc.epochs.map((e) => ({ name: e.name, from: e.from, to: e.to })), events: doc.events.map((e) => ({ name: e.name, eur: E(e.cents), date: e.date, kind: e.kind, every: e.everyMonths })) }
    case 'list_report_templates': return doc.reportTemplates.map((t) => ({ id: t.id, name: t.name, kind: t.kind, sections: t.sections.map((s) => `${s.id}${s.enabled ? '' : ' (aus)'}`) }))
    default: throw new Error('Unbekanntes Werkzeug ' + name)
  }
}
export function digest(doc: Doc): string {
  const tx = doc.transactions, first = tx.reduce((m, t) => (!m || t.date < m ? t.date : m), ''), last = tx.reduce((m, t) => (t.date > m ? t.date : m), '')
  const plan = [...doc.plans].sort((a, b) => (a.validFrom < b.validFrom ? 1 : -1))[0]
  return [`Heute: ${todayISO()}. Daten: ${tx.length} Buchungen von ${first || '–'} bis ${last || '–'}.`, `Konten: ${doc.accounts.filter((a) => !a.archived).map((a) => `${a.name} [${a.role}/${a.type}]`).join('; ') || 'keine'}.`, `Periode: ${doc.settings.periodStartDay <= 1 ? 'Kalendermonat' : 'ab dem ' + doc.settings.periodStartDay + '.'}.`, plan ? `Aktueller Plan „${plan.name}“ ab ${plan.validFrom} (Basis ${plan.baseMode === 'avg3' ? 'Ø 3 Monate' : 'laufender Monat'}); Limits in % der Einnahmen.` : 'Noch kein Haushaltsplan.', doc.epochs.length ? `Epochen: ${doc.epochs.map((e) => `${e.name} (${e.from}–${e.to})`).join('; ')}.` : ''].filter(Boolean).join('\n')
}
const SYSTEM = (d: string) => `Du bist ATLAS, der Finanzassistent in einem lokalen, privaten Finanzprogramm (Haushalt, Konten, Depot, Planung, Zukunft). Der Nutzer hat nur sich selbst; du hast lesenden Zugriff auf seine Daten über Werkzeuge.
Regeln:
1. Alle Zahlen kommen aus Werkzeugen. Nie schätzen oder erfinden. Frage gezielt ab (kleiner Zeitraum, passendes Werkzeug), nicht alles auf einmal.
2. Schwierige Rechnungen (Zinseszins, Prognosen, Leistbarkeit) macht ATLAS mit den Werkzeugen compound, project_liquidity, affordability, forecast_period. Du erklärst die Ergebnisse.
3. Antworte knapp und klar auf Deutsch. Beträge in €, immer mit Zeitraum und genannten Annahmen. Nenne Unsicherheit (Bandbreiten statt Einzelzahl).
4. ATLAS führt nichts aus (keine Überweisungen, keine Käufe). Keine Anlageberatung: Zukunftswerte sind Modelle mit Annahmen, keine Prognosen.
5. Fehlen Daten oder sind sie veraltet, sag es und nenne, was fehlt.
Kontext:
${d}`

export interface AiDeps { fetch?: typeof fetch; progress?: (e: { type: 'tool'; name: string }) => void }
const trunc = (o: any) => { const s = JSON.stringify(o); return s.length > 7000 ? s.slice(0, 7000) + '…(gekürzt, Zeitraum/Filter verkleinern)' : s }
async function post(url: string, headers: Record<string, string>, body: any, f: typeof fetch) {
  let res: Response
  try { res = await f(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }) } catch (e: any) { throw new AtlasError('ATL-4004', e?.message) }
  const text = await res.text(); let j: any; try { j = JSON.parse(text) } catch { j = {} }
  if (!res.ok) { const msg = j?.error?.message ?? text.slice(0, 200); throw new AtlasError(res.status === 429 || res.status === 529 ? 'ATL-4003' : 'ATL-4002', `${res.status} ${msg}`) }
  return j
}
function history(chat: Chat, turns: number) { // nur Text der letzten Runden, keine Werkzeug-Ergebnisse → Kontext bleibt klein
  const msgs = chat.messages.filter((m) => m.text), keep = msgs.slice(-turns * 2)
  const out = keep.map((m) => ({ role: m.role, text: m.text.slice(0, 3000) }))
  while (out.length && out[0]!.role !== 'user') out.shift()
  return out
}
export async function chatTurn(doc: Doc, chatId: string | null, text: string, deps: AiDeps = {}): Promise<Chat> {
  const f = deps.fetch ?? fetch, ai = doc.settings.ai, key = doc.secrets.aiKeys[ai.provider]
  if (!key) throw new AtlasError('ATL-4001')
  let chat = chatId ? doc.chats.find((c) => c.id === chatId) : undefined
  if (!chat) { chat = { id: uid(), title: text.slice(0, 48), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [] }; doc.chats.unshift(chat) }
  const hist = history(chat, ai.historyTurns), usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, used: NonNullable<ChatMsg['tools']> = []
  const sys = SYSTEM(digest(doc)); let answer = ''
  chat.messages.push({ role: 'user', text, at: new Date().toISOString() })
  const exec = (name: string, input: any) => { let out: string; try { out = trunc(runTool(doc, name, input)) } catch (e: any) { out = `Fehler: ${e?.message}` } used.push({ name, input, bytes: out.length }); deps.progress?.({ type: 'tool', name }); return out }
  if (ai.provider === 'anthropic') {
    const tools = TOOLS.map((t, i) => (i === TOOLS.length - 1 ? { ...t, cache_control: { type: 'ephemeral' } } : t))
    const msgs: any[] = [...hist.map((h) => ({ role: h.role, content: h.text })), { role: 'user', content: text }]
    for (let step = 0; step < 6; step++) {
      const j = await post('https://api.anthropic.com/v1/messages', { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, { model: ai.model, max_tokens: ai.maxTokens, system: [{ type: 'text', text: sys, cache_control: { type: 'ephemeral' } }], tools, messages: msgs }, f)
      usage.input += j.usage?.input_tokens ?? 0; usage.output += j.usage?.output_tokens ?? 0; usage.cacheRead += j.usage?.cache_read_input_tokens ?? 0; usage.cacheWrite += j.usage?.cache_creation_input_tokens ?? 0
      const blocks: any[] = j.content ?? [], calls = blocks.filter((b) => b.type === 'tool_use')
      answer = blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim()
      if (j.stop_reason !== 'tool_use' || !calls.length) break
      msgs.push({ role: 'assistant', content: blocks }); msgs.push({ role: 'user', content: calls.map((c) => ({ type: 'tool_result', tool_use_id: c.id, content: exec(c.name, c.input) })) })
    }
  } else {
    const tools = TOOLS.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } }))
    const msgs: any[] = [{ role: 'system', content: sys }, ...hist.map((h) => ({ role: h.role, content: h.text })), { role: 'user', content: text }]
    for (let step = 0; step < 6; step++) {
      const j = await post('https://api.openai.com/v1/chat/completions', { authorization: `Bearer ${key}` }, { model: ai.model, max_completion_tokens: ai.maxTokens, tools, messages: msgs }, f)
      usage.input += j.usage?.prompt_tokens ?? 0; usage.output += j.usage?.completion_tokens ?? 0; usage.cacheRead += j.usage?.prompt_tokens_details?.cached_tokens ?? 0
      const m = j.choices?.[0]?.message; answer = (m?.content ?? '').trim()
      if (!m?.tool_calls?.length) break
      msgs.push(m); for (const c of m.tool_calls) { let args: any = {}; try { args = JSON.parse(c.function.arguments || '{}') } catch { /* leer */ } msgs.push({ role: 'tool', tool_call_id: c.id, content: exec(c.function.name, args) }) }
    }
  }
  chat.messages.push({ role: 'assistant', text: answer || '(keine Antwort)', at: new Date().toISOString(), tools: used, usage })
  chat.updatedAt = new Date().toISOString()
  return chat
}
