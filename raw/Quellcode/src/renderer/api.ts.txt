export interface ApiError extends Error { code: string; hint: string }
declare global { interface Window { atlas: { call(m: string, a?: any): Promise<any>; on(cb: (p: any) => void): () => void }; __nav?: (p: string) => void; __demoLogin?: () => void } }
export async function call<T = any>(method: string, args?: any): Promise<T> {
  const r = await window.atlas.call(method, args)
  if (!r.ok) { const e = new Error(r.message) as ApiError; e.code = r.code; e.hint = r.hint; throw e }
  return r.data as T
}
export const onEvent = (cb: (p: any) => void) => window.atlas.on(cb)
export const eur = (cents: number | null | undefined, opts: { sign?: boolean; dec?: number } = {}) => cents == null ? '–' : (opts.sign && cents > 0 ? '+' : '') + (cents / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR', minimumFractionDigits: opts.dec ?? 2, maximumFractionDigits: opts.dec ?? 2 })
export const eurE = (e: number | null | undefined, dec = 2) => e == null ? '–' : e.toLocaleString('de-DE', { style: 'currency', currency: 'EUR', minimumFractionDigits: dec, maximumFractionDigits: dec })
export const pct = (x: number | null | undefined, d = 1) => x == null ? '–' : (x * 100).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d }) + ' %'
export const fmtDate = (s: string) => s ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}` : ''
export const num = (x: number, d = 2) => x.toLocaleString('de-DE', { maximumFractionDigits: d })
export const parseNum = (s: string) => { const v = parseFloat(String(s).replace(/\./g, '').replace(',', '.')); return isFinite(v) ? v : NaN }
export const ROLES: Record<string, string> = { distribution: 'Verteilung (Einnahmen)', consumption: 'Konsum', investment: 'Investition', reserve: 'Reserve', cash: 'Bargeld', other: 'Sonstiges' }
export const TYPES: Record<string, string> = { checking: 'Girokonto', savings: 'Tagesgeld / Sparen', broker: 'Depot / Broker', cash: 'Bargeld', credit: 'Kreditkarte', other: 'Sonstiges' }
export const KINDS: Record<string, string> = { income: 'Einnahme', expense: 'Ausgabe', transfer: 'Umbuchung', trade: 'Handel', dividend: 'Dividende', interest: 'Zinsen', bonus: 'Prämie', tax: 'Steuer', fee: 'Gebühr' }
export const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
