import './styles.css'
import { createRoot } from 'react-dom/client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { call, fmtDate, onEvent, todayISO } from './api'
import { AppCtx, Btn, Field, Range, useToast, errMsg } from './ui'
import Cockpit from './pages/Cockpit'
import Transactions from './pages/Transactions'
import Accounts from './pages/Accounts'
import Sync from './pages/Sync'
import Household from './pages/Household'
import Analysis from './pages/Analysis'
import Portfolio from './pages/Portfolio'
import Future from './pages/Future'
import Reports from './pages/Reports'
import Ask from './pages/Ask'
import Settings from './pages/Settings'

const NAV: [string, string, string][] = [['', 'Überblick', ''], ['cockpit', 'Cockpit', 'Überblick'], ['', 'Buchhaltung', ''], ['transactions', 'Umsätze', ''], ['accounts', 'Konten', ''], ['sync', 'Import & Bank', ''], ['', 'Haushalt', ''], ['household', 'Haushalt & Limits', ''], ['', 'Analyse', ''], ['analysis', 'Analyse', ''], ['portfolio', 'Depot', ''], ['', 'Planung', ''], ['future', 'Zukunft', ''], ['reports', 'Berichte', ''], ['', 'Assistent', ''], ['ask', 'Ask ATLAS', ''], ['settings', 'Einstellungen', '']]
const TITLES: Record<string, [string, string]> = { cockpit: ['Cockpit', 'Gesamtlage auf einen Blick'], transactions: ['Umsätze', 'Alle Buchungen, Zuordnung und Posteingang'], accounts: ['Konten', 'Konten, Rollen, Salden und Kontoabgleich'], sync: ['Import & Bank', 'Bankabruf, CSV-Import und Verlauf'], household: ['Haushalt & Limits', 'Verteilungsplan, Limits in Prozent der Einnahmen, ehrlicher Rückblick'], analysis: ['Analyse', 'Vergangenheit verstehen'], portfolio: ['Depot', 'Positionen, Bewertung, Rendite'], future: ['Zukunft', 'Zinseszins, Liquidität, Szenarien'], reports: ['Berichte', 'PDF-Berichte nach festem Muster'], ask: ['Ask ATLAS', 'Fragen an deine Finanzdaten'], settings: ['Einstellungen', 'Sicherheit, Anbindungen, Sicherung, Diagnose'] }
const PAGE: Record<string, () => JSX.Element> = { cockpit: Cockpit, transactions: Transactions, accounts: Accounts, sync: Sync, household: Household, analysis: Analysis, portfolio: Portfolio, future: Future, reports: Reports, ask: Ask, settings: Settings }

function presets(today: string, epochs: any[]): Range[] {
  const y = +today.slice(0, 4), m = +today.slice(5, 7), iso = (yy: number, mm: number, dd: number) => `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
  const addM = (n: number) => { const t = y * 12 + (m - 1) + n; return [Math.floor(t / 12), (t % 12) + 1] as const }
  const mEnd = (yy: number, mm: number) => new Date(yy, mm, 0).getDate()
  const [py, pm] = addM(-1), [a3y, a3m] = addM(-2), [a6y, a6m] = addM(-5), [a12y, a12m] = addM(-11)
  return [
    { label: 'Dieser Monat', from: iso(y, m, 1), to: today }, { label: 'Letzter Monat', from: iso(py, pm, 1), to: iso(py, pm, mEnd(py, pm)) },
    { label: 'Letzte 3 Monate', from: iso(a3y, a3m, 1), to: today }, { label: 'Letzte 6 Monate', from: iso(a6y, a6m, 1), to: today }, { label: 'Letzte 12 Monate', from: iso(a12y, a12m, 1), to: today },
    { label: `Jahr ${y}`, from: iso(y, 1, 1), to: today }, { label: `Jahr ${y - 1}`, from: iso(y - 1, 1, 1), to: iso(y - 1, 12, 31) }, { label: 'Alles', from: '2000-01-01', to: today },
    ...epochs.map((e) => ({ label: `Epoche: ${e.name}`, from: e.from, to: e.to > today ? today : e.to }))
  ]
}
function RangeSelect({ range, setRange, boot }: { range: Range; setRange: (r: Range) => void; boot: any }) {
  const list = presets(boot.today ?? todayISO(), boot.epochs), [custom, setCustom] = useState(false)
  return <div className="row c" style={{ gap: 8 }}>
    <select value={custom ? 'custom' : list.find((p) => p.label === range.label)?.label ?? 'custom'} onChange={(e) => { if (e.target.value === 'custom') setCustom(true); else { setCustom(false); setRange(list.find((p) => p.label === e.target.value)!) } }}>
      {list.map((p) => <option key={p.label} value={p.label}>{p.label}</option>)}<option value="custom">Individueller Zeitraum …</option></select>
    {custom && <><input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value, label: 'Individuell' })} /><span className="mute">bis</span><input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value, label: 'Individuell' })} /></>}
    {!custom && <span className="mute" style={{ fontSize: 12 }}>{fmtDate(range.from)} – {fmtDate(range.to)}</span>}
  </div>
}
function Strength({ pw }: { pw: string }) {
  let s = 0; if (pw.length >= 10) s++; if (pw.length >= 14) s++; if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++; if (/\d/.test(pw)) s++; if (/[^A-Za-z0-9]/.test(pw) || pw.split(' ').length >= 4) s++; s = Math.min(4, s)
  return <div><div className="strength"><i style={{ width: `${s * 25}%`, background: ['#c24646', '#c24646', '#e0b030', '#3d9a6a', '#2f6b4f'][s] }} /></div><div className="note">{['Zu schwach', 'Schwach', 'Okay', 'Gut', 'Sehr gut'][s]} · mindestens 10 Zeichen, Passphrase aus mehreren Wörtern empfohlen</div></div>
}
function Auth({ status, onDone, toast }: { status: any; onDone: () => void; toast: (m: string, k?: 'ok' | 'err') => void }) {
  const [profile, setProfile] = useState<'real' | 'demo'>(status.lastProfile === 'demo' && status.profiles.demo ? 'demo' : 'real')
  const [mode, setMode] = useState<'login' | 'setup' | 'recover' | 'key'>(status.profiles.real ? 'login' : 'setup')
  const [pw, setPw] = useState(''), [pw2, setPw2] = useState(''), [rk, setRk] = useState(''), [key, setKey] = useState(''), [ack, setAck] = useState(false), [fails, setFails] = useState(0), [lockUntil, setLockUntil] = useState(0), [busy, setBusy] = useState(false), [, setNow] = useState(0)
  useEffect(() => { const t = setInterval(() => setNow((x) => x + 1), 500); return () => clearInterval(t) }, [])
  useEffect(() => { window.__demoLogin = () => { void call('auth.demo').then(onDone) } }, [onDone])
  const wait = Math.max(0, Math.ceil((lockUntil - Date.now()) / 1000))
  const go = async (fn: () => Promise<any>, fail?: boolean) => { setBusy(true); try { return await fn() } catch (e: any) { toast(errMsg(e), 'err'); if (fail) { const f = fails + 1; setFails(f); if (f >= 5) setLockUntil(Date.now() + Math.min(300, 2 ** (f - 4)) * 1000) } } finally { setBusy(false) } }
  const login = () => go(async () => { await call('auth.unlock', { profile, password: pw }); onDone() }, true)
  return <div className="auth"><div className="box">
    <img className="logo" src="logo.png" alt="ATLAS" />
    {mode === 'login' && <div className="panel"><h3>Anmelden {profile === 'demo' ? '· Demo-Profil' : ''}</h3>
      <Field label="Master-Passwort"><input type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && !wait && login()} placeholder={profile === 'demo' ? 'demo-passwort-123' : ''} /></Field>
      <div className="row" style={{ justifyContent: 'space-between' }}><Btn onClick={login} disabled={busy || !pw || wait > 0}>{wait ? `Gesperrt (${wait} s)` : 'Entsperren'}</Btn><button className="btn ghost sm" onClick={() => setMode('recover')}>Passwort vergessen</button></div>
      <div className="sep" /><div className="row" style={{ justifyContent: 'space-between' }}>
        {profile === 'real' ? <button className="btn ghost sm" onClick={() => go(async () => { await call('auth.demo'); onDone() })}>Demo-Profil öffnen (erfundene Daten)</button> : <button className="btn ghost sm" onClick={() => { setProfile('real'); if (!status.profiles.real) setMode('setup') }}>Zu meinem echten Profil</button>}
        {profile === 'demo' && <span className="note">Passwort: demo-passwort-123</span>}</div></div>}
    {mode === 'setup' && <div className="panel"><h3>Willkommen bei ATLAS – Einrichtung</h3><p className="note" style={{ marginTop: 0 }}>Lege ein Master-Passwort fest. Alle Daten, API-Schlüssel und Bankzugänge werden damit verschlüsselt auf diesem Rechner gespeichert.</p>
      <Field label="Master-Passwort (mind. 10 Zeichen)"><input type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} /></Field><Strength pw={pw} />
      <Field label="Passwort wiederholen"><input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && pw.length >= 10 && pw === pw2 && document.getElementById('setup-go')?.click()} /></Field>
      <div className="row" style={{ justifyContent: 'space-between' }}><span id="setup-go"><Btn disabled={busy || pw.length < 10 || pw !== pw2} onClick={() => go(async () => { const r = await call('auth.setup', { password: pw, profile: 'real' }); setKey(r.recoveryKey); setMode('key') })}>Weiter</Btn></span>
        <button className="btn ghost sm" onClick={() => go(async () => { await call('auth.demo'); onDone() })}>Erst Demo ansehen</button></div></div>}
    {mode === 'key' && <div className="panel"><h3>Dein Wiederherstellungsschlüssel</h3><p className="note" style={{ marginTop: 0 }}>Er ist die einzige Möglichkeit, bei vergessenem Passwort wieder an deine Daten zu kommen. Schreibe ihn auf oder drucke ihn aus und bewahre ihn getrennt vom Rechner auf. Er wird nur jetzt angezeigt.</p>
      <div className="recovery">{key}</div><div className="row" style={{ margin: '12px 0', justifyContent: 'space-between' }}><Btn kind="ghost" small onClick={() => { void navigator.clipboard?.writeText(key); toast('Kopiert') }}>Kopieren</Btn><Btn kind="ghost" small onClick={() => window.print()}>Drucken</Btn></div>
      <label className="row c" style={{ gap: 8, marginBottom: 12 }}><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />Ich habe den Schlüssel sicher notiert.</label><Btn disabled={!ack} onClick={onDone}>ATLAS starten</Btn></div>}
    {mode === 'recover' && <div className="panel"><h3>Passwort zurücksetzen</h3>
      <Field label="Wiederherstellungsschlüssel"><input value={rk} onChange={(e) => setRk(e.target.value)} placeholder="XXXX-XXXX-XXXX-…" /></Field>
      <Field label="Neues Master-Passwort (mind. 10 Zeichen)"><input type="password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
      <div className="row" style={{ justifyContent: 'space-between' }}><Btn disabled={busy || !rk || pw.length < 10} onClick={() => go(async () => { await call('auth.recover', { profile, recoveryKey: rk, newPassword: pw }); toast('Passwort neu gesetzt'); onDone() })}>Zurücksetzen</Btn><button className="btn ghost sm" onClick={() => setMode('login')}>Zurück</button></div></div>}
    <p className="note" style={{ marginTop: 16 }}>ATLAS Private Finance · Version {status.version} · Daten bleiben lokal und verschlüsselt</p>
  </div></div>
}
function App() {
  const { toast, node } = useToast()
  const [status, setStatus] = useState<any>(null), [boot, setBoot] = useState<any>(null), [page, setPage] = useState('cockpit'), [navArg, setNavArg] = useState<any>(null), [tick, setTick] = useState(0)
  const [range, setRangeS] = useState<Range>({ label: 'Letzte 12 Monate', from: '', to: '' }), rangeInit = useRef(false)
  const loadStatus = useCallback(async () => setStatus(await call('app.status')), [])
  const reload = useCallback(async () => { const b = await call('boot'); b.today = (await call('app.status')).today; setBoot(b) }, [])
  const bump = useCallback(() => { setTick((t) => t + 1); void reload() }, [reload])
  const enter = useCallback(async () => {
    try { const imp = await call('secrets.importEnv'); if (imp.imported) toast('YAXI-Schlüssel aus deiner alten Installation übernommen') } catch { /* optional */ }
    const b = await call('boot'); const st = await call('app.status'); b.today = st.today; setBoot(b)
    if (!rangeInit.current) { rangeInit.current = true; const p = presets(st.today, b.epochs).find((x) => x.label === 'Letzte 12 Monate')!; setRangeS(b.settings.ui?.range ?? p) }
  }, [toast])
  useEffect(() => { void loadStatus() }, [loadStatus])
  useEffect(() => onEvent((e) => { if (e.type === 'locked') { setBoot(null); void loadStatus() } }), [loadStatus])
  useEffect(() => { if (!boot) return; let last = 0; const f = () => { const n = Date.now(); if (n - last > 20000) { last = n; void call('ping') } }; window.addEventListener('mousemove', f); window.addEventListener('keydown', f); return () => { window.removeEventListener('mousemove', f); window.removeEventListener('keydown', f) } }, [boot])
  const nav = useCallback((p: string, arg?: any) => { setPage(p); setNavArg(arg ?? null) }, [])
  useEffect(() => { window.__nav = (p) => nav(p) }, [nav])
  const setRange = (r: Range) => { setRangeS(r); void call('settings.set', { ui: { range: r } }).catch(() => {}) }
  if (!status) return <div className="empty" style={{ paddingTop: 200 }}>Lade …</div>
  if (!boot) return <>{<Auth status={status} toast={toast} onDone={() => { void enter() }} />}{node}</>
  const Page = PAGE[page] ?? Cockpit, [title, sub] = TITLES[page] ?? ['', '']
  const ctx = { boot, reload, range, setRange, tick, bump, nav, toast, navArg }
  return <AppCtx.Provider value={ctx}><div className="app">
    <aside className="side"><div className="logo"><img src="logo.png" alt="ATLAS" /></div>
      <nav>{NAV.map(([k, l], i) => k === '' ? <div key={i} className="grp">{l}</div> : <a key={k} className={page === k ? 'on' : ''} onClick={() => nav(k)}>{l}</a>)}</nav>
      <footer>{boot.profile === 'demo' && <span className="badge gold">Demo-Profil · erfundene Daten</span>}<a style={{ padding: 0, border: 0, color: 'var(--ink)' }} onClick={async () => { await call('auth.lock'); setBoot(null); void loadStatus() }}>🔒 Sperren</a><span>Version {status.version}</span></footer></aside>
    <div className="main"><div className="topbar"><div><h1>{title}</h1><div className="sub">{sub}</div></div><div className="grow" />{!['ask', 'settings', 'reports', 'sync', 'accounts', 'future'].includes(page) && <RangeSelect range={range} setRange={setRange} boot={boot} />}</div>
      <div className="content"><Page key={page + tick * 0} /></div></div>{node}</div></AppCtx.Provider>
}
createRoot(document.getElementById('root')!).render(<App />)
void Btn
