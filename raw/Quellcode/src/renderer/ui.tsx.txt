import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { call } from './api'

export interface Range { from: string; to: string; label: string }
export interface Ctx { boot: any; reload: () => Promise<void>; range: Range; setRange: (r: Range) => void; tick: number; bump: () => void; nav: (p: string, arg?: any) => void; toast: (m: string, kind?: 'ok' | 'err') => void; navArg: any }
export const AppCtx = createContext<Ctx>(null as any)
export const useApp = () => useContext(AppCtx)

/** Lädt Daten über die API; lädt neu, wenn sich Abhängigkeiten oder der globale Zähler ändern */
export function useData<T = any>(method: string, args: any, deps: any[] = []): { data: T | null; loading: boolean; error: string; reload: () => void } {
  const { tick } = useApp()
  const [s, set] = useState<{ data: T | null; loading: boolean; error: string }>({ data: null, loading: true, error: '' }), [n, setN] = useState(0)
  useEffect(() => {
    let live = true; set((p) => ({ ...p, loading: true }))
    call<T>(method, args).then((d) => live && set({ data: d, loading: false, error: '' })).catch((e) => live && set({ data: null, loading: false, error: e.message + (e.code ? ` (${e.code})` : '') }))
    return () => { live = false }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [method, JSON.stringify(args), tick, n, ...deps])
  return { ...s, reload: () => setN((x) => x + 1) }
}
export function Card({ title, right, children, pad = true, className = '' }: { title?: ReactNode; right?: ReactNode; children: ReactNode; pad?: boolean; className?: string }) {
  return <section className={'card ' + className}>{(title || right) && <header className="card-h"><h3>{title}</h3><div className="grow" />{right}</header>}<div className={pad ? 'card-b' : ''}>{children}</div></section>
}
export function Kpi({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'pos' | 'neg' | 'warn' }) {
  return <div className="kpi"><small>{label}</small><b className={tone ?? ''}>{value}</b>{sub && <i>{sub}</i>}</div>
}
export const Btn = ({ children, onClick, kind = 'primary', disabled, title, small }: { children: ReactNode; onClick?: () => void; kind?: 'primary' | 'ghost' | 'danger' | 'gold'; disabled?: boolean; title?: string; small?: boolean }) =>
  <button className={`btn ${kind} ${small ? 'sm' : ''}`} onClick={onClick} disabled={disabled} title={title}>{children}</button>
export const Field = ({ label, children, hint, wide }: { label: string; children: ReactNode; hint?: string; wide?: boolean }) =>
  <label className={'field' + (wide ? ' wide' : '')}><span>{label}</span>{children}{hint && <em>{hint}</em>}</label>
export const Badge = ({ children, tone = 'mute' }: { children: ReactNode; tone?: 'pos' | 'neg' | 'warn' | 'mute' | 'ink' | 'gold' }) => <span className={'badge ' + tone}>{children}</span>
export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>
export const Loading = () => <div className="empty">Lade …</div>
export function Tabs({ tabs, value, onChange }: { tabs: [string, string][]; value: string; onChange: (v: string) => void }) {
  return <div className="tabs">{tabs.map(([k, l]) => <button key={k} className={k === value ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>)}</div>
}
export function Modal({ title, onClose, children, wide, footer }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  useEffect(() => { const f = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f) }, [onClose])
  return <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}><div className={'modal' + (wide ? ' wide' : '')}><header><h3>{title}</h3><button className="x" onClick={onClose}>×</button></header><div className="modal-b">{children}</div>{footer && <footer>{footer}</footer>}</div></div>
}
export function useToast() {
  const [t, set] = useState<{ m: string; kind: string } | null>(null), timer = useRef<any>(null)
  const toast = useCallback((m: string, kind: 'ok' | 'err' = 'ok') => { set({ m, kind }); clearTimeout(timer.current); timer.current = setTimeout(() => set(null), kind === 'err' ? 9000 : 3500) }, [])
  return { toast, node: t ? <div className={'toast ' + t.kind} onClick={() => set(null)}>{t.m}</div> : null }
}
export function errMsg(e: any) { return e?.message ? `${e.message}${e.code ? ` [${e.code}]` : ''}${e.hint ? ` – ${e.hint}` : ''}` : String(e) }
export function useAction() {
  const { toast, bump } = useApp(), [busy, setBusy] = useState(false)
  const run = useCallback(async <T,>(fn: () => Promise<T>, okMsg?: string, refresh = true): Promise<T | undefined> => {
    setBusy(true)
    try { const r = await fn(); if (okMsg) toast(okMsg); if (refresh) bump(); return r } catch (e) { toast(errMsg(e), 'err') } finally { setBusy(false) }
  }, [toast, bump])
  return { run, busy }
}
export function CatSelect({ value, onChange, boot, empty = '— keine —', cls = '' }: { value?: string | null; onChange: (v: string | null) => void; boot: any; empty?: string; cls?: string }) {
  const cats: any[] = boot.categories, tops = cats.filter((c) => !c.parentId)
  return <select className={cls} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}><option value="">{empty}</option>{tops.map((t) => <optgroup key={t.id} label={t.name}><option value={t.id}>{t.name} (allgemein)</option>{cats.filter((c) => c.parentId === t.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>)}</select>
}
export function AccSelect({ value, onChange, boot, all }: { value: string; onChange: (v: string) => void; boot: any; all?: string }) {
  return <select value={value} onChange={(e) => onChange(e.target.value)}>{all !== undefined && <option value="">{all}</option>}{boot.accounts.filter((a: any) => !a.archived).map((a: any) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
}
export function Md({ text }: { text: string }) {
  const inline = (s: string) => s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p, i) => p.startsWith('**') ? <b key={i}>{p.slice(2, -2)}</b> : p.startsWith('`') ? <code key={i}>{p.slice(1, -1)}</code> : p)
  const blocks: ReactNode[] = []; let list: string[] = [], tbl: string[][] = []
  const flush = () => { if (list.length) { blocks.push(<ul key={blocks.length}>{list.map((l, i) => <li key={i}>{inline(l)}</li>)}</ul>); list = [] } if (tbl.length) { blocks.push(<table key={blocks.length} className="md"><tbody>{tbl.map((r, i) => <tr key={i}>{r.map((c, j) => i === 0 ? <th key={j}>{inline(c)}</th> : <td key={j}>{inline(c)}</td>)}</tr>)}</tbody></table>); tbl = [] } }
  for (const line of text.split('\n')) {
    if (/^\s*[-*•]\s+/.test(line)) { if (tbl.length) flush(); list.push(line.replace(/^\s*[-*•]\s+/, '')) }
    else if (/^\s*\|.*\|\s*$/.test(line)) { if (list.length) flush(); if (!/^\s*\|[\s:|-]+\|\s*$/.test(line)) tbl.push(line.trim().slice(1, -1).split('|').map((c) => c.trim())) }
    else { flush(); if (line.trim()) blocks.push(/^#{1,4}\s/.test(line) ? <h4 key={blocks.length}>{inline(line.replace(/^#+\s*/, ''))}</h4> : <p key={blocks.length}>{inline(line)}</p>) }
  }
  flush(); return <div className="md">{blocks}</div>
}
