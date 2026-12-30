import * as crypto from 'node:crypto'
import jwt from 'jsonwebtoken'
import { RoutexClient } from 'routex-client'
import type { Doc } from '../shared/types'
import { AtlasError } from '../shared/errors'
import { addDays, todayISO } from '../core/dates'
import { commitImport, uid, audit } from '../core/finance'
import type { ParsedRow } from '../core/importers'

export interface PromptSpec { kind: 'select' | 'field'; message: string; options?: { key: string; label: string; explanation?: string }[]; secret?: boolean; image?: string }
export interface SyncUI { prompt(p: PromptSpec): Promise<string>; notice(n: { message: string; image?: string } | null): void; log(m: string): void; cancelled(): boolean }
export type SyncMode = { type: 'since' } | { type: 'all' } | { type: 'days'; days: number } | { type: 'from'; from: string }
export interface SyncSummary { accounts: { id: string; name: string; added: number; skipped: number; error?: string }[]; balances: number; newAccounts: number }

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
export function mapError(e: any): AtlasError {
  if (e instanceof AtlasError) return e
  const n = String(e?.constructor?.name ?? ''), m = String(e?.message ?? e)
  if (/InvalidCredentials|Unauthorized/i.test(n) || /invalid credentials/i.test(m)) return new AtlasError('ATL-3101')
  if (/Cancel|Expired|Timeout/i.test(n) || /abgebrochen|timed out|zeit/i.test(m)) return new AtlasError('ATL-3102')
  if (/Network|fetch failed|ENOTFOUND|ECONN|EAI_AGAIN|certificate/i.test(n + m)) return new AtlasError('ATL-3104', m)
  return new AtlasError('ATL-3106', `${n ? n + ': ' : ''}${m}`.slice(0, 300))
}
function ticketFactory(doc: Doc) {
  const kid = doc.secrets.yaxiKeyId, sec = doc.secrets.yaxiSecret
  if (!kid || !sec) throw new AtlasError('ATL-3001')
  return (service: string, data: any) => jwt.sign({ data: { service, id: crypto.randomUUID(), data } }, Buffer.from(sec, 'base64'), { expiresIn: '10m', keyid: kid })
}
function openJwt(doc: Doc, token: string): { payload: any; verified: boolean } {
  try { return { payload: jwt.verify(token, Buffer.from(doc.secrets.yaxiSecret!, 'base64')), verified: true } } catch { return { payload: jwt.decode(token), verified: false } }
}
export async function searchBanks(doc: Doc, term: string, client: any = new RoutexClient()) {
  const t = ticketFactory(doc)('Accounts', null)
  try {
    const banks: any[] = await client.search({ ticket: t, filters: [{ term }], ibanDetection: true, limit: 20 })
    return banks.map((b) => ({ id: b.id, displayName: b.displayName, userId: b.userId, password: b.password, advice: b.advice }))
  } catch (e) { throw mapError(e) }
}
const cents = (v: any) => { const x = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.')); return isFinite(x) ? Math.round(x * 100 + (x < 0 ? -1e-9 : 1e-9)) : 0 }
function normTx(t: any): ParsedRow | null {
  const status = String(t.status ?? '')
  if (/pend|prebook|vorgemerkt|information/i.test(status)) return null
  const c = cents(t.amount?.amount ?? 0), party = c < 0 ? t.creditor : t.debtor
  const date = String(t.bookingDate ?? t.valueDate ?? t.transactionDate ?? '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  const purpose = Array.isArray(t.remittanceInformation) ? t.remittanceInformation.join(' ') : String(t.remittanceInformation ?? t.additionalInformation ?? '')
  return { date, cents: c, currency: t.amount?.currency ?? 'EUR', counterparty: String(party?.name ?? '').trim(), counterIban: party?.iban ? String(party.iban).replace(/\s/g, '') : undefined, purpose: purpose.replace(/\s+/g, ' ').trim(), raw: '' }
}

/** Bankabruf: Konten → Salden → Umsätze (ab letztem Datenübertrag, komplett oder Zeitraum). Zugangsdaten stammen aus dem verschlüsselten Tresor. */
export async function runSync(doc: Doc, connId: string, mode: SyncMode, ui: SyncUI, creds: { userId: string; password: string }, client: any = new RoutexClient()): Promise<SyncSummary> {
  const conn = doc.connections.find((c) => c.id === connId); if (!conn) throw new AtlasError('ATL-9001', 'Verbindung unbekannt')
  const issue = ticketFactory(doc)
  const api: any = {
    Accounts: { respond: (o: any) => client.respondAccounts(o), confirm: (o: any) => client.confirmAccounts(o) },
    Balances: { respond: (o: any) => client.respondBalances(o), confirm: (o: any) => client.confirmBalances(o) },
    Transactions: { respond: (o: any) => client.respondTransactions(o), confirm: (o: any) => client.confirmTransactions(o) }
  }
  const drive = async (svc: string, ticket: string, first: () => Promise<any>): Promise<any> => {
    let res = await first(); const started = Date.now()
    for (;;) {
      if (ui.cancelled()) throw new AtlasError('ATL-3102', 'abgebrochen')
      if (res && typeof res.jwt === 'string') { ui.notice(null); return res }
      if (res?.url || res?.handle) throw new AtlasError('ATL-3103')
      const input = res?.input; if (!input) throw new AtlasError('ATL-3106', 'Antwort ohne Eingabeaufforderung')
      const image = res.image ? 'data:' + res.image.mimeType + ';base64,' + Buffer.from(res.image.data).toString('base64') : undefined
      if (Array.isArray(input.options)) { ui.notice(null); const key = await ui.prompt({ kind: 'select', message: res.message ?? 'Bitte auswählen', options: input.options, image }); res = await api[svc].respond({ ticket, context: input.context, response: key }) }
      else if (input.secrecyLevel) { ui.notice(null); const v = await ui.prompt({ kind: 'field', message: res.message ?? 'Bitte eingeben', secret: input.secrecyLevel === 'PASSWORD', image }); res = await api[svc].respond({ ticket, context: input.context, response: v }) }
      else {
        if (Date.now() - started > 5 * 60_000) throw new AtlasError('ATL-3102', 'Zeitüberschreitung (5 Minuten)')
        ui.notice({ message: res.message ?? 'Bitte bestätige die Anmeldung in deiner Bank-App.', image })
        await wait((Number(input.pollingDelaySecs) || 1) * 1000)
        res = await api[svc].confirm({ ticket, context: input.context })
      }
    }
  }
  let session: any, connectionData: any
  const take = (r: any) => { session = r.session ?? session; connectionData = r.connectionData ?? connectionData }
  const access = (): any => (connectionData ? { connectionData, session } : { credentials: { connectionId: conn.yaxiId, userId: creds.userId, password: creds.password }, session })
  try {
    // 1) Konten
    ui.log(`Verbinde mit ${conn.displayName} …`)
    const tAcc = issue('Accounts', null)
    const r1 = await drive('Accounts', tAcc, () => client.accounts({ ticket: tAcc, credentials: { connectionId: conn.yaxiId, userId: creds.userId, password: creds.password }, fields: [], filter: undefined }))
    take(r1)
    const acc = openJwt(doc, r1.jwt), raw = acc.payload?.data?.data, list: any[] = Array.isArray(raw) ? raw : raw?.accounts ?? []
    ui.log(`${list.length} Konto/Konten gefunden.`)
    const summary: SyncSummary = { accounts: [], balances: 0, newAccounts: 0 }
    const mine: { id: string; iban: string; currency: string; name: string }[] = []
    for (const a of list) {
      const iban = String(a.iban ?? '').replace(/\s/g, ''), num = String(a.number ?? '')
      let acct = doc.accounts.find((x) => (iban && x.iban?.replace(/\s/g, '') === iban))
      if (!acct) {
        acct = { id: uid(), name: a.displayName ?? a.name ?? a.productName ?? `Konto ${(iban || num).slice(-4)}`, type: /spar|saving/i.test(String(a.type ?? a.productName ?? '')) ? 'savings' : 'checking', role: 'other', iban: iban || undefined, currency: a.currency ?? 'EUR', connectionId: conn.id, needsSetup: true, createdAt: new Date().toISOString() }
        doc.accounts.push(acct); summary.newAccounts++
      } else if (!acct.connectionId) acct.connectionId = conn.id
      mine.push({ id: acct.id, iban, currency: acct.currency, name: acct.name })
    }
    // 2) Salden
    try {
      ui.log('Lade Salden …')
      const refs = mine.filter((m) => m.iban).map((m) => ({ iban: m.iban, ...(m.currency ? { currency: m.currency } : {}) }))
      const tB = issue('Balances', null), rb = await drive('Balances', tB, () => client.balances({ ticket: tB, ...access(), accounts: refs }))
      take(rb)
      for (const entry of openJwt(doc, rb.jwt).payload?.data?.data?.balances ?? []) {
        const m = mine.find((x) => x.iban && x.iban === String(entry.account?.iban ?? '').replace(/\s/g, '')); if (!m) continue
        const list2: any[] = entry.balances ?? [], pref = ['booked', 'closingbooked', 'interimbooked', 'available', 'expected']
        const pick = pref.map((p) => list2.find((b) => String(b.balanceType ?? '').toLowerCase() === p)).find(Boolean) ?? list2[0]
        if (!pick) continue
        const d = String(pick.dateTime ?? '').slice(0, 10), date = /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= todayISO() ? d : todayISO()
        doc.balances = doc.balances.filter((b) => !(b.accountId === m.id && b.date === date && b.source === 'bank'))
        doc.balances.push({ id: uid(), accountId: m.id, date, cents: cents(pick.amount), source: 'bank' }); summary.balances++
      }
    } catch (e: any) { if (e instanceof AtlasError && ['ATL-3101', 'ATL-3102'].includes(e.code)) throw e; ui.log('Salden nicht geladen: ' + mapError(e).message) }
    // 3) Umsätze
    for (const m of mine) {
      if (!m.iban) continue
      if (ui.cancelled()) throw new AtlasError('ATL-3102', 'abgebrochen')
      const last = doc.transactions.filter((t) => t.accountId === m.id && t.source === 'bank').reduce((mx, t) => (t.date > mx ? t.date : mx), '')
      const ladder: string[] = mode.type === 'all' || (mode.type === 'since' && !last) ? ['2000-01-01', '2020-01-01', '2023-01-01', addDays(todayISO(), -500), addDays(todayISO(), -365), addDays(todayISO(), -180), addDays(todayISO(), -90)]
        : mode.type === 'from' ? [mode.from] : mode.type === 'days' ? [addDays(todayISO(), -mode.days)] : [addDays(last, -14)]
      let rows: ParsedRow[] | null = null, lastErr: any = null
      for (const from of ladder) {
        try {
          ui.log(`Lade Umsätze ${m.iban.slice(0, 4)} … ${m.iban.slice(-4)} (ab ${from})`)
          const tT = issue('Transactions', { account: { iban: m.iban, ...(m.currency ? { currency: m.currency } : {}) }, range: { from } })
          const rt = await drive('Transactions', tT, () => client.transactions({ ticket: tT, ...access() })); take(rt)
          const txs = openJwt(doc, rt.jwt).payload?.data?.data ?? []
          rows = (Array.isArray(txs) ? txs : []).map(normTx).filter((x): x is ParsedRow => !!x); break
        } catch (e: any) { lastErr = e; const me = mapError(e); if (['ATL-3101', 'ATL-3102', 'ATL-3104', 'ATL-3103'].includes(me.code)) throw me; ui.log('Zeitraum abgelehnt, versuche kürzeren …') }
      }
      if (!rows) { summary.accounts.push({ id: m.id, name: m.name, added: 0, skipped: 0, error: mapError(lastErr).message }); continue }
      const r = commitImport(doc, m.id, rows, { source: 'bank', filename: conn.displayName })
      ui.log(`${r.added} neue Umsätze, ${r.skipped} bereits vorhanden.`)
      summary.accounts.push({ id: m.id, name: m.name, added: r.added, skipped: r.skipped })
    }
    conn.lastSyncAt = new Date().toISOString(); audit(doc, 'sync', { conn: conn.displayName, accounts: summary.accounts.length })
    return summary
  } catch (e) { throw mapError(e) }
}
