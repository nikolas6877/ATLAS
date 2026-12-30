import * as fs from 'node:fs'
import * as path from 'node:path'
import type { Doc, Range } from '../shared/types'
import { AtlasError } from '../shared/errors'
import { Store } from './store'
import { checkPasswordStrength } from './vault'
import * as C from '../core/finance'
import * as A from '../core/analytics'
import * as P from '../core/portfolio'
import * as F from '../core/future'
import { analyzeCsv, mapRows, parseTradeRepublic, ParsedRow } from '../core/importers'
import { buildDemo } from '../core/demo'
import { addMonths, todayISO } from '../core/dates'
import { runSync, searchBanks, mapError } from './yaxi'
import { chatTurn } from './ai'
import { buildReport, defaultKey } from './reports'

export interface Host { dir: string; send(ch: string, payload: any): void; pickOpen(opts: any): Promise<{ path: string } | null>; pickSave(opts: any): Promise<string | null>; printPdf(html: string): Promise<Buffer>; open(p: string): void; assets: { logo: string; fontCss: string }; docsDir: string; version: string }
export function createApi(host: Host) {
  const cfgFile = path.join(host.dir, 'config.json')
  const readCfg = (): any => { try { return JSON.parse(fs.readFileSync(cfgFile, 'utf8')) } catch { return {} } }
  const writeCfg = (c: any) => { fs.mkdirSync(host.dir, { recursive: true }); fs.writeFileSync(cfgFile, JSON.stringify(c, null, 2)) }
  const stores = { real: new Store(host.dir, 'real', () => readCfg().backupDir ?? ''), demo: new Store(host.dir, 'demo', () => readCfg().backupDir ? path.join(readCfg().backupDir, 'demo') : '') }
  let active: 'real' | 'demo' | null = null, last = Date.now()
  const pending = new Map<string, { filename: string; text: string; analysis: ReturnType<typeof analyzeCsv> }>()
  const jobs = new Map<string, { cancel: boolean; resolver?: (v: string) => void }>()
  const logLines: string[] = []
  const log = (m: string) => { logLines.push(`${new Date().toISOString()} ${m}`); if (logLines.length > 300) logLines.shift(); try { fs.appendFileSync(path.join(host.dir, 'atlas.log'), m + '\n') } catch { /* egal */ } }
  const st = () => { if (!active || !stores[active].doc) throw new AtlasError('ATL-1006'); return stores[active] }
  const doc = (): Doc => st().doc!
  const save = () => st().touch()
  const rng = (a: any): Range => ({ from: a?.from ?? addMonths(todayISO(), -12), to: a?.to ?? todayISO() })
  const euro = (c: number) => Math.round(c) / 100
  const decode = (buf: Buffer) => { const u = buf.toString('utf8'); return u.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(buf) : u }
  const strip = (d: Doc) => ({ accounts: d.accounts, categories: d.categories, incomeSources: d.incomeSources, settings: d.settings, plans: d.plans, epochs: d.epochs, events: d.events, securities: d.securities, templates: d.reportTemplates, profile: d.meta.profile, connections: d.connections.map((c) => ({ ...c, hasLogin: !!d.secrets.logins[c.id] })), scenarios: d.scenarios, rulesCount: d.rules.length })

  const h: Record<string, (a: any) => any | Promise<any>> = {
    'app.status': () => ({ version: host.version, dataDir: host.dir, profiles: { real: stores.real.exists(), demo: stores.demo.exists() }, active, today: todayISO(), lastProfile: readCfg().lastProfile ?? 'real' }),
    'ping': () => ({ ok: true }),
    'auth.setup': (a) => { const s = stores[a.profile ?? 'real' as 'real']; if (s.exists()) throw new AtlasError('ATL-9001', 'Profil existiert bereits'); const rec = s.create(a.password); active = a.profile ?? 'real'; writeCfg({ ...readCfg(), lastProfile: active }); return { recoveryKey: rec } },
    'auth.unlock': (a) => { const s = stores[a.profile as 'real' | 'demo']; s.unlock(a.password); active = a.profile; writeCfg({ ...readCfg(), lastProfile: active }); last = Date.now(); return { ok: true } },
    'auth.recover': (a) => { const s = stores[a.profile as 'real' | 'demo']; s.unlockWithRecovery(a.recoveryKey, a.newPassword); active = a.profile; return { ok: true } },
    'auth.demo': () => { const s = stores.demo; if (!s.exists()) s.create('demo-passwort-123', () => buildDemo()); else s.unlock('demo-passwort-123'); active = 'demo'; return { ok: true } },
    'auth.lock': () => { if (active) stores[active].lock(); active = null; return { ok: true } },
    'auth.change': (a) => { st().changePassword(a.oldPw, a.newPw); return { ok: true } },
    'auth.newRecovery': (a) => ({ recoveryKey: st().newRecovery(a.password) }),
    'auth.strength': (a) => ({ score: checkPasswordStrength(a.password ?? '') }),
    'boot': () => strip(doc()),
    'settings.set': (a) => { const d = doc(); d.settings = { ...d.settings, ...a, ai: { ...d.settings.ai, ...(a.ai ?? {}) }, taxes: { ...d.settings.taxes, ...(a.taxes ?? {}) } }; if (a.backupDir !== undefined) writeCfg({ ...readCfg(), backupDir: a.backupDir }); save(); return d.settings },
    'secrets.status': () => { const s = doc().secrets; return { yaxi: !!(s.yaxiKeyId && s.yaxiSecret), yaxiKeyId: s.yaxiKeyId ? s.yaxiKeyId.slice(0, 6) + '…' : '', anthropic: !!s.aiKeys.anthropic, openai: !!s.aiKeys.openai } },
    'secrets.set': (a) => { const s = doc().secrets; if (a.yaxiKeyId !== undefined && a.yaxiKeyId !== '') s.yaxiKeyId = a.yaxiKeyId.trim(); if (a.yaxiSecret) s.yaxiSecret = a.yaxiSecret.trim(); if (a.anthropic !== undefined) s.aiKeys.anthropic = a.anthropic.trim() || undefined; if (a.openai !== undefined) s.aiKeys.openai = a.openai.trim() || undefined; save(); return h['secrets.status']!({}) },
    'secrets.importEnv': () => { const f = path.join(host.dir, 'import.env'); if (!fs.existsSync(f)) return { found: false }; const kv: Record<string, string> = {}; for (const l of fs.readFileSync(f, 'utf8').split(/\r?\n/)) { const m = /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(l); if (m) kv[m[1]!] = m[2]!.replace(/^["']|["']$/g, '') } if (kv.YAXI_KEY_ID && kv.YAXI_SECRET_KEY) { const s = doc().secrets; s.yaxiKeyId = kv.YAXI_KEY_ID; s.yaxiSecret = kv.YAXI_SECRET_KEY; save(); fs.rmSync(f, { force: true }); return { found: true, imported: true } } return { found: true, imported: false } },
    // Konten
    'accounts.save': (a) => { const d = doc(); const i = d.accounts.findIndex((x) => x.id === a.id); const acc = { type: 'checking', role: 'other', currency: 'EUR', createdAt: new Date().toISOString(), ...(i >= 0 ? d.accounts[i] : {}), ...a, id: a.id ?? C.uid(), needsSetup: false }; if (i >= 0) d.accounts[i] = acc; else d.accounts.push(acc); C.detectTransfers(d); C.audit(d, 'account.save', { id: acc.id }); save(); return acc },
    'accounts.archive': (a) => { const x = doc().accounts.find((c) => c.id === a.id); if (x) x.archived = !x.archived; save(); return { ok: true } },
    'accounts.balance': (a) => { const d = doc(); d.balances = d.balances.filter((b) => !(b.accountId === a.accountId && b.date === a.date)); d.balances.push({ id: C.uid(), accountId: a.accountId, date: a.date, cents: Math.round(a.eur * 100), source: 'manual' }); save(); return { ok: true } },
    'accounts.balances': (a) => doc().balances.filter((b) => b.accountId === a.accountId).sort((x, y) => (x.date < y.date ? 1 : -1)),
    // Buchungen
    'tx.list': (a) => {
      const d = doc(), q = (a.q ?? '').toLowerCase(), cats = a.categoryId ? new Set(C.childrenOf(d, a.categoryId)) : null
      let rows = d.transactions.filter((t) => (!a.accountId || t.accountId === a.accountId) && (!a.kind || t.kind === a.kind) && (!a.from || t.date >= a.from) && (!a.to || t.date <= a.to) && (!cats || (t.categoryId && cats.has(t.categoryId))) && (!a.unclassified || (t.kind === 'expense' && !t.categoryId) || (t.kind === 'transfer' && !t.transferToAccountId && !t.sec)) && (!q || `${t.counterparty} ${t.purpose} ${t.note ?? ''}`.toLowerCase().includes(q)))
      if (a.sort === 'amount') rows = [...rows].sort((x, y) => Math.abs(y.amountCents) - Math.abs(x.amountCents))
      const size = a.size ?? 100, page = a.page ?? 0
      return { total: rows.length, sumCents: rows.reduce((s, t) => s + C.net(t), 0), rows: rows.slice(page * size, (page + 1) * size).map((t) => ({ ...t, net: C.net(t), account: C.accountName(d, t.accountId), toAccount: t.transferToAccountId ? C.accountName(d, t.transferToAccountId) : null })) }
    },
    'tx.update': (a) => { const d = doc(), t = d.transactions.find((x) => x.id === a.id); if (!t) return { ok: false }; const p = a.patch ?? {}; let learned = 0
      if ('categoryId' in p) { t.categoryId = p.categoryId; t.manual = { ...t.manual, category: true }; if (a.learn && p.categoryId) learned = C.learnRule(d, t.id, p.categoryId) }
      if ('kind' in p) { t.kind = p.kind; t.manual = { ...t.manual, kind: true } }
      for (const k of ['incomeSourceId', 'note', 'oneOff', 'splits', 'tags', 'counterparty', 'purpose'] as const) if (k in p) (t as any)[k] = p[k]
      C.audit(d, 'tx.update', { id: t.id, p }); save(); return { ok: true, learned } },
    'tx.bulk': (a) => { const d = doc(), ids = new Set<string>(a.ids); let n = 0; for (const t of d.transactions) if (ids.has(t.id)) { if ('categoryId' in a.patch) { t.categoryId = a.patch.categoryId; t.manual = { ...t.manual, category: true } } if ('kind' in a.patch) { t.kind = a.patch.kind; t.manual = { ...t.manual, kind: true } } if ('incomeSourceId' in a.patch) t.incomeSourceId = a.patch.incomeSourceId; n++ } C.audit(d, 'tx.bulk', { n }); save(); return { n } },
    'tx.add': (a) => { const t = C.addManualTx(doc(), { accountId: a.accountId, date: a.date, cents: Math.round(a.eur * 100), counterparty: a.counterparty ?? '', purpose: a.purpose, kind: a.kind, categoryId: a.categoryId, incomeSourceId: a.incomeSourceId, note: a.note }); save(); return t },
    'tx.delete': (a) => { const d = doc(), ids = new Set<string>(a.ids); const n = d.transactions.length; d.transactions = d.transactions.filter((t) => !ids.has(t.id)); C.audit(d, 'tx.delete', { n: n - d.transactions.length }); save(); return { n: n - d.transactions.length } },
    'tx.unpair': (a) => { C.unpair(doc(), a.id); save(); return { ok: true } },
    'tx.pair': (a) => { C.pairTransfer(doc(), a.outId, a.inId); save(); return { ok: true } },
    'tx.suggestions': () => { const d = doc(); return C.suggestTransfers(d).slice(0, 30).map((s) => ({ ...s, from: C.accountName(d, s.fromAccountId), to: C.accountName(d, s.toAccountId), eur: euro(s.cents) })) },
    // Kategorien / Regeln
    'cat.save': (a) => { const d = doc(), i = d.categories.findIndex((c) => c.id === a.id); const c = { id: a.id ?? 'c_' + C.uid().slice(0, 8), name: a.name, parentId: a.parentId ?? null }; if (i >= 0) d.categories[i] = { ...d.categories[i]!, ...c }; else d.categories.push(c); save(); return c },
    'cat.delete': (a) => { const d = doc(); const ids = new Set(C.childrenOf(d, a.id)); d.categories = d.categories.filter((c) => !ids.has(c.id)); for (const t of d.transactions) if (t.categoryId && ids.has(t.categoryId)) t.categoryId = null; d.rules = d.rules.filter((r) => !r.categoryId || !ids.has(r.categoryId)); save(); return { ok: true } },
    'src.save': (a) => { const d = doc(), i = d.incomeSources.findIndex((s) => s.id === a.id); const s = { id: a.id ?? 'inc_' + C.uid().slice(0, 8), name: a.name, countsForBase: !!a.countsForBase }; if (i >= 0) d.incomeSources[i] = s; else d.incomeSources.push(s); save(); return s },
    'rules.list': () => doc().rules.filter((r) => r.learned || !r.id.startsWith('r_def_')).concat(doc().rules.filter((r) => r.id.startsWith('r_def_') && !r.learned)).slice(0, 600),
    'rules.save': (a) => { const d = doc(), i = d.rules.findIndex((r) => r.id === a.id); const r = { priority: 50, field: 'any', op: 'contains', ...a, id: a.id ?? C.uid() }; if (i >= 0) d.rules[i] = r; else d.rules.push(r); save(); return r },
    'rules.delete': (a) => { const d = doc(); d.rules = d.rules.filter((r) => r.id !== a.id); save(); return { ok: true } },
    'rules.reapply': (a) => { const n = C.reapplyRules(doc(), !a?.all); save(); return { n } },
    // Import
    'import.pick': async () => { const f = await host.pickOpen({ title: 'CSV-Datei wählen', filters: [{ name: 'CSV', extensions: ['csv', 'txt'] }] }); if (!f) return null; const text = decode(fs.readFileSync(f.path)), analysis = analyzeCsv(text), id = C.uid(); pending.set(id, { filename: path.basename(f.path), text, analysis })
      return { id, filename: path.basename(f.path), profile: analysis.profile, header: analysis.header, sample: analysis.body.slice(0, 8), rows: analysis.body.length, mapping: doc().importProfiles[analysis.signature] ?? analysis.mapping, signature: analysis.signature } },
    'import.preview': (a) => { const p = pending.get(a.id); if (!p) throw new AtlasError('ATL-2001'); if (!a.accountId) throw new AtlasError('ATL-2004'); const r: { parsed: ParsedRow[]; bad: number; pending?: number } = p.analysis.profile === 'trade_republic' ? parseTradeRepublic(p.analysis.header, p.analysis.body) : mapRows(p.analysis.body, a.mapping); const c = C.previewImport(doc(), a.accountId, r.parsed); return { ...c, bad: r.bad, pending: r.pending ?? 0, total: r.parsed.length, first: r.parsed.slice(0, 6).map((x) => ({ date: x.date, eur: euro(x.cents), who: x.counterparty, why: x.purpose.slice(0, 50) })) } },
    'import.commit': (a) => { const p = pending.get(a.id); if (!p) throw new AtlasError('ATL-2001'); if (!a.accountId) throw new AtlasError('ATL-2004'); const d = doc(), r = p.analysis.profile === 'trade_republic' ? parseTradeRepublic(p.analysis.header, p.analysis.body) : mapRows(p.analysis.body, a.mapping); if (p.analysis.profile === 'generic') d.importProfiles[p.analysis.signature] = a.mapping; const res = C.commitImport(d, a.accountId, r.parsed, { source: 'csv', filename: p.filename, profile: p.analysis.profile }); pending.delete(a.id); save(); return res },
    'import.undo': (a) => { const n = C.undoImport(doc(), a.batchId); save(); return { n } },
    'import.history': () => doc().imports.slice().reverse().map((b) => ({ ...b, txIds: undefined, account: C.accountName(doc(), b.accountId) })),
    // Bank
    'conn.save': (a) => { const d = doc(), i = d.connections.findIndex((c) => c.id === a.id); const c = { id: a.id ?? C.uid(), name: a.name ?? a.displayName, yaxiId: a.yaxiId, displayName: a.displayName, userLabel: a.userLabel, passLabel: a.passLabel, saveCredentials: a.saveCredentials !== false, lastSyncAt: i >= 0 ? d.connections[i]!.lastSyncAt : undefined }; if (i >= 0) d.connections[i] = c; else d.connections.push(c); if (a.userId && a.password && c.saveCredentials) d.secrets.logins[c.id] = { userId: a.userId, password: a.password }; save(); return { ...c, hasLogin: !!d.secrets.logins[c.id] } },
    'conn.delete': (a) => { const d = doc(); d.connections = d.connections.filter((c) => c.id !== a.id); delete d.secrets.logins[a.id]; save(); return { ok: true } },
    'conn.search': (a) => searchBanks(doc(), a.term),
    'sync.start': (a) => {
      const d = doc(), jobId = C.uid(), job: { cancel: boolean; resolver?: (v: string) => void } = { cancel: false }; jobs.set(jobId, job)
      const emit = (e: any) => host.send('evt', { type: 'sync', jobId, ...e })
      const creds = d.secrets.logins[a.connId] ?? (a.userId ? { userId: a.userId, password: a.password } : null)
      if (!creds) { setTimeout(() => emit({ phase: 'error', code: 'ATL-3101', message: 'Keine Zugangsdaten hinterlegt.' }), 50); return { jobId } }
      if (a.save && a.userId) { d.secrets.logins[a.connId] = { userId: a.userId, password: a.password }; save() }
      const ui = { prompt: (p: any) => new Promise<string>((res) => { job.resolver = res; emit({ phase: 'prompt', prompt: p }) }), notice: (n: any) => emit({ phase: 'notice', notice: n }), log: (m: string) => emit({ phase: 'log', message: m }), cancelled: () => job.cancel }
      runSync(d, a.connId, a.mode ?? { type: 'since' }, ui, creds).then((s) => { save(); emit({ phase: 'done', summary: s }) }).catch((e) => { const m = mapError(e); log(`${m.code} ${m.message}`); save(); emit({ phase: 'error', code: m.code, message: m.message, hint: m.hint }) }).finally(() => jobs.delete(jobId))
      return { jobId }
    },
    'sync.respond': (a) => { jobs.get(a.jobId)?.resolver?.(String(a.value ?? '')); return { ok: true } },
    'sync.cancel': (a) => { const j = jobs.get(a.jobId); if (j) { j.cancel = true; j.resolver?.('') } return { ok: true } },
    // Analysen
    'a.overview': (a) => A.overview(doc(), rng(a)), 'a.categories': (a) => A.categoryBreakdown(doc(), rng(a)), 'a.merchants': (a) => A.merchants(doc(), rng(a), a?.limit ?? 25),
    'a.calendar': (a) => A.calendarData(doc(), rng(a)), 'a.weekday': (a) => A.weekdayMatrix(doc(), rng(a)), 'a.sankey': (a) => A.sankey(doc(), rng(a)),
    'a.networth': (a) => A.netWorthSeries(doc(), rng(a), a?.points ?? 60), 'a.limits': (a) => A.limitsReport(doc(), rng(a)), 'a.forecast': () => A.forecastPeriod(doc()),
    'a.recurring': () => A.recurring(doc()), 'a.anomalies': (a) => A.anomalies(doc(), rng(a)), 'a.insights': () => A.insights(doc()), 'a.accounts': () => A.accountsSnapshot(doc()), 'a.topTx': (a) => A.topTransactions(doc(), rng(a), a?.n ?? 10),
    // Haushalt
    'plan.save': (a) => { const d = doc(), i = d.plans.findIndex((p) => p.id === a.id); const p = { reserveTargetMonths: 6, baseMode: d.settings.incomeBaseDefault, distribution: [], limits: [], ...a, id: a.id ?? C.uid() }; if (i >= 0) d.plans[i] = p; else d.plans.push(p); d.plans.sort((x, y) => (x.validFrom < y.validFrom ? -1 : 1)); C.audit(d, 'plan.save', { id: p.id }); save(); return p },
    'plan.delete': (a) => { const d = doc(); d.plans = d.plans.filter((p) => p.id !== a.id); save(); return { ok: true } },
    'epoch.save': (a) => { const d = doc(), i = d.epochs.findIndex((e) => e.id === a.id); const e = { ...a, id: a.id ?? C.uid() }; if (i >= 0) d.epochs[i] = e; else d.epochs.push(e); save(); return e },
    'epoch.delete': (a) => { const d = doc(); d.epochs = d.epochs.filter((e) => e.id !== a.id); save(); return { ok: true } },
    'event.save': (a) => { const d = doc(), i = d.events.findIndex((e) => e.id === a.id); const e = { ...a, cents: Math.round((a.eur ?? a.cents / 100) * 100), id: a.id ?? C.uid() }; delete (e as any).eur; if (i >= 0) d.events[i] = e; else d.events.push(e); save(); return e },
    'event.delete': (a) => { const d = doc(); d.events = d.events.filter((e) => e.id !== a.id); save(); return { ok: true } },
    // Depot
    'pf.holdings': (a) => P.holdings(doc(), a?.asOf ?? todayISO(), a?.accountId), 'pf.perf': (a) => P.performance(doc(), a?.accountId),
    'pf.series': (a) => { const r = rng(a), step = Math.max(1, Math.ceil((new Date(r.to).getTime() - new Date(r.from).getTime()) / 86400000 / 50)), dates: string[] = []; for (let t = new Date(r.from + 'T00:00:00Z').getTime(); t < new Date(r.to + 'T00:00:00Z').getTime(); t += step * 86400000) dates.push(new Date(t).toISOString().slice(0, 10)); dates.push(r.to); return P.depotSeries(doc(), dates) },
    'pf.valuations': () => doc().valuations.slice().sort((a, b) => (a.date < b.date ? 1 : -1)).map((v) => ({ ...v, name: v.isin === 'TOTAL' ? 'Gesamtdepot' : doc().securities.find((s) => s.isin === v.isin)?.name ?? v.isin })),
    'pf.valuation.add': (a) => { const d = doc(); d.valuations.push({ id: C.uid(), date: a.date, isin: a.isin, valueCents: a.valueEur != null ? Math.round(a.valueEur * 100) : undefined, price: a.price }); save(); return { ok: true } },
    'pf.valuation.delete': (a) => { const d = doc(); d.valuations = d.valuations.filter((v) => v.id !== a.id); save(); return { ok: true } },
    'pf.security.save': (a) => { const d = doc(), s = d.securities.find((x) => x.isin === a.isin); if (s) Object.assign(s, a); else d.securities.push(a); save(); return { ok: true } },
    // Zukunft
    'fx.compound': (a) => F.compoundReport(a), 'fx.liquidity': (a) => F.projectLiquidity(doc(), a), 'fx.afford': (a) => F.affordability(doc(), a),
    'scn.save': (a) => { const d = doc(), i = d.scenarios.findIndex((s) => s.id === a.id); const s = { id: a.id ?? C.uid(), name: a.name, params: a.params, createdAt: new Date().toISOString() }; if (i >= 0) d.scenarios[i] = s; else d.scenarios.push(s); save(); return s },
    'scn.delete': (a) => { const d = doc(); d.scenarios = d.scenarios.filter((s) => s.id !== a.id); save(); return { ok: true } },
    // Berichte
    'rep.defaultKey': (a) => defaultKey(a.kind, todayISO(), doc().settings.periodStartDay || 1),
    'rep.saveTemplate': (a) => { const d = doc(), i = d.reportTemplates.findIndex((t) => t.id === a.id); if (i >= 0) d.reportTemplates[i] = a; else d.reportTemplates.push({ ...a, id: C.uid() }); save(); return { ok: true } },
    'rep.generate': async (a) => { const d = doc(); try { const r = buildReport(d, a.templateId, a.key, host.assets), pdf = await host.printPdf(r.html), dir = path.join(host.docsDir, 'Berichte'); fs.mkdirSync(dir, { recursive: true }); const file = path.join(dir, `${r.title.replace(/[^\p{L}\p{N}\- ]/gu, '').replace(/\s+/g, '_')}.pdf`); fs.writeFileSync(file, pdf); d.reports.unshift({ id: C.uid(), templateId: a.templateId, kind: d.reportTemplates.find((t) => t.id === a.templateId)!.kind, label: r.label, file, createdAt: new Date().toISOString() }); d.reports = d.reports.slice(0, 200); save(); if (a.open !== false) host.open(file); return { file, label: r.label } } catch (e: any) { if (e instanceof AtlasError) throw e; throw new AtlasError('ATL-5001', e?.message) } },
    'rep.list': () => doc().reports.filter((r) => fs.existsSync(r.file)), 'rep.open': (a) => { const r = doc().reports.find((x) => x.id === a.id); if (r) host.open(r.file); return { ok: !!r } }, 'rep.folder': () => { host.open(path.join(host.docsDir, 'Berichte')); return { ok: true } },
    // KI
    'ai.chat': async (a) => { const d = doc(); const c = await chatTurn(d, a.chatId ?? null, a.text, { progress: (e) => host.send('evt', { type: 'ai', ...e }) }); save(); return c },
    'ai.chats': () => doc().chats.map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt, n: c.messages.length })), 'ai.chat.get': (a) => doc().chats.find((c) => c.id === a.id) ?? null,
    'ai.chat.delete': (a) => { const d = doc(); d.chats = d.chats.filter((c) => c.id !== a.id); save(); return { ok: true } }, 'ai.chat.deleteAll': () => { doc().chats = []; save(); return { ok: true } },
    // Sicherung, Export, Diagnose
    'bak.list': () => st().listBackups(), 'bak.now': () => { st().saveNow(); return { file: st().backup(`manuell-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}`) } },
    'bak.restore': (a) => { const s = st(); s.restore(a.file); active = null; return { ok: true } },
    'bak.pickDir': async () => { const f = await host.pickOpen({ title: 'Sicherungsordner wählen', properties: ['openDirectory', 'createDirectory'] }); if (f) { writeCfg({ ...readCfg(), backupDir: f.path }); doc().settings.backupDir = f.path; save() } return f?.path ?? null },
    'data.export': async () => { const d = doc(), f = await host.pickSave({ title: 'Export speichern', defaultPath: `ATLAS-Export-${todayISO()}.json` }); if (!f) return null; const { secrets, chats, ...rest } = d as any; void secrets; fs.writeFileSync(f, JSON.stringify({ exportedAt: new Date().toISOString(), note: 'ATLAS Vollexport ohne Zugangsdaten und Schlüssel', ...rest }, null, 1)); return f },
    'diag.info': () => ({ version: host.version, dataDir: host.dir, node: process.versions.node, electron: process.versions.electron, memoryMB: Math.round(process.memoryUsage().rss / 1048576), schema: active ? doc().schema : null, tx: active ? doc().transactions.length : null, log: logLines.slice(-60) })
  }
  return {
    async call(method: string, args: any) {
      last = Date.now()
      try { const fn = h[method]; if (!fn) throw new Error('Unbekannte Methode ' + method); return { ok: true, data: await fn(args ?? {}) } }
      catch (e: any) { const err = e instanceof AtlasError ? e : (e?.code && /^ATL-/.test(e.code) ? e : new AtlasError('ATL-9001', e?.message ?? String(e))); log(`${err.code} ${method}: ${err.message}`); return { ok: false, code: err.code, message: err.message, hint: err.hint } }
    },
    idleCheck() { if (active && stores[active].doc) { const mins = stores[active].doc!.settings.autolockMin; if (mins > 0 && Date.now() - last > mins * 60000) { stores[active].lock(); active = null; host.send('evt', { type: 'locked' }); return true } } return false },
    shutdown() { for (const s of Object.values(stores)) { try { if (s.doc) s.lock() } catch { /* egal */ } } },
    handlers: h
  }
}
