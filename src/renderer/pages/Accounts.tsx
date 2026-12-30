import { useState } from 'react'
import { call, eur, fmtDate, parseNum, ROLES, TYPES, todayISO } from '../api'
import { Badge, Btn, Card, Empty, Field, Modal, useAction, useApp, useData } from '../ui'

function AccountForm({ acc, onClose }: { acc?: any; onClose: () => void }) {
  const { run, busy } = useAction(), { reload } = useApp()
  const [v, setV] = useState({ name: acc?.name ?? '', type: acc?.type ?? 'checking', role: acc?.role ?? 'other', iban: acc?.iban ?? '', liquid: acc?.liquid ?? undefined as boolean | undefined })
  return <Modal title={acc ? 'Konto bearbeiten' : 'Neues Konto'} onClose={onClose} footer={<><Btn kind="ghost" onClick={onClose}>Abbrechen</Btn><Btn disabled={busy || !v.name.trim()} onClick={() => run(async () => { await call('accounts.save', { id: acc?.id, ...v, iban: v.iban.replace(/\s/g, '') || undefined }); await reload(); onClose() }, 'Gespeichert')}>Speichern</Btn></>}>
    <div className="form"><Field label="Name (frei wählbar)" wide><input autoFocus value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="z. B. Konsumkonto" /></Field>
      <Field label="Typ"><select value={v.type} onChange={(e) => setV({ ...v, type: e.target.value })}>{Object.entries(TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      <Field label="Rolle im Haushalt" hint="Verteilung = hier kommen die Einnahmen an und werden verteilt"><select value={v.role} onChange={(e) => setV({ ...v, role: e.target.value })}>{Object.entries(ROLES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      <Field label="IBAN (hilft beim Erkennen von Umbuchungen)" wide><input value={v.iban} onChange={(e) => setV({ ...v, iban: e.target.value })} placeholder="DE…" /></Field>
      <label className="row c field wide" style={{ flexDirection: 'row', gap: 8 }}><input type="checkbox" checked={v.liquid ?? (v.role !== 'investment' && v.type !== 'broker')} onChange={(e) => setV({ ...v, liquid: e.target.checked })} />Zählt zur Liquidität (sofort verfügbar)</label></div>
    {acc && <><div className="sep" /><Btn kind="danger" small onClick={() => run(async () => { await call('accounts.archive', { id: acc.id }); await reload(); onClose() }, acc.archived ? 'Reaktiviert' : 'Archiviert')}>{acc.archived ? 'Konto reaktivieren' : 'Konto archivieren (Daten bleiben erhalten)'}</Btn></>}
  </Modal>
}
function BalanceForm({ acc, onClose }: { acc: any; onClose: () => void }) {
  const { run } = useAction(), [date, setDate] = useState(todayISO()), [val, setVal] = useState(''), list = useData<any[]>('accounts.balances', { accountId: acc.id })
  return <Modal title={`Kontostand eintragen · ${acc.name}`} onClose={onClose} footer={<><Btn kind="ghost" onClick={onClose}>Schließen</Btn><Btn disabled={!isFinite(parseNum(val))} onClick={() => run(async () => { await call('accounts.balance', { accountId: acc.id, date, eur: parseNum(val) }); setVal(''); list.reload() }, 'Kontostand gespeichert')}>Speichern</Btn></>}>
    <p className="note" style={{ marginTop: 0 }}>Ein bekannter Kontostand an einem Tag verankert den Saldoverlauf. Bei Bankkonten kommt er automatisch beim Abruf, bei Depot-Verrechnungskonten oder Bargeld trägst du ihn selbst ein.</p>
    <div className="form"><Field label="Datum"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field><Field label="Kontostand in €"><input value={val} onChange={(e) => setVal(e.target.value)} placeholder="1.234,56" /></Field></div>
    {(list.data?.length ?? 0) > 0 && <><div className="sep" /><table><thead><tr><th>Datum</th><th>Quelle</th><th className="r">Stand</th></tr></thead><tbody>{list.data!.slice(0, 8).map((b) => <tr key={b.id}><td>{fmtDate(b.date)}</td><td>{b.source === 'bank' ? 'Bank' : 'manuell'}</td><td className="r">{eur(b.cents)}</td></tr>)}</tbody></table></>}
  </Modal>
}
export default function Accounts() {
  const { nav } = useApp(), snap = useData<any>('a.accounts', {}), [edit, setEdit] = useState<any>(null), [bal, setBal] = useState<any>(null), [showArch, setShowArch] = useState(false)
  const { boot } = useApp(), rows = snap.data?.rows ?? []
  const archived = boot.accounts.filter((a: any) => a.archived)
  return <>
    <Card title="Konten" right={<Btn onClick={() => setEdit({})}>+ Neues Konto</Btn>} pad={false}>
      {rows.length ? <table><thead><tr><th>Konto</th><th>Rolle</th><th>Typ</th><th>IBAN</th><th>Letzte Buchung</th><th className="r">Bestand</th><th className="r">Depot</th><th className="r">Gesamt</th><th /></tr></thead><tbody>{rows.map((r: any) => <tr key={r.id}><td><b style={{ color: 'var(--ink)' }}>{r.name}</b> {r.needsSetup && <Badge tone="warn">neu · Rolle festlegen</Badge>}</td><td><Badge tone="ink">{ROLES[r.role]}</Badge></td><td className="mute">{TYPES[r.type]}</td><td className="mute">{r.iban ? r.iban.slice(0, 4) + ' … ' + r.iban.slice(-4) : '–'}</td><td className="mute">{fmtDate(r.lastTxDate) || '–'}</td><td className="r">{eur(r.cashCents)}{!r.anchored && r.txCount > 0 && <span className="note" title="Kein bekannter Kontostand: Saldo nur aus Umsätzen"> *</span>}</td><td className="r">{r.depotCents ? eur(r.depotCents) : '–'}</td><td className="r"><b>{eur(r.totalCents)}</b></td><td className="r" style={{ whiteSpace: 'nowrap' }}><Btn small kind="ghost" onClick={() => setBal(r)}>Kontostand</Btn> <Btn small kind="ghost" onClick={() => setEdit(boot.accounts.find((a: any) => a.id === r.id))}>Bearbeiten</Btn></td></tr>)}
        <tr><td colSpan={7} className="r"><b>Gesamtvermögen</b> <span className="mute">(davon liquide {eur(snap.data.liquidCents)})</span></td><td className="r"><b>{eur(snap.data.totalCents)}</b></td><td /></tr></tbody></table> : <Empty>Noch keine Konten. Lege dein erstes Konto an oder verbinde eine Bank unter <a style={{ color: 'var(--gold)', cursor: 'pointer' }} onClick={() => nav('sync')}>Import & Bank</a>.</Empty>}
      <p className="note" style={{ padding: '0 16px 12px' }}>* Ohne bekannten Kontostand rechnet ATLAS den Saldo nur aus den importierten Umsätzen (Start bei 0). Mit „Kontostand“ verankerst du den Verlauf.</p>
    </Card>
    {(snap.data?.reconcile?.length ?? 0) > 0 && <Card title="Kontoabgleich: Lücken gefunden"><p className="note" style={{ marginTop: 0 }}>Zwischen zwei bekannten Kontoständen weichen die Umsätze von der Salden-Änderung ab. Meist fehlen Buchungen (z. B. nicht importierter Zeitraum).</p><table><thead><tr><th>Konto</th><th>Zeitraum</th><th className="r">Laut Umsätzen</th><th className="r">Laut Kontoständen</th><th className="r">Differenz</th></tr></thead><tbody>{snap.data.reconcile.map((x: any, i: number) => <tr key={i}><td>{x.account}</td><td>{fmtDate(x.from)} – {fmtDate(x.to)}</td><td className="r">{eur(x.expectedCents)}</td><td className="r">{eur(x.actualCents)}</td><td className="r neg">{eur(x.diffCents, { sign: true })}</td></tr>)}</tbody></table></Card>}
    <Card title="So funktioniert dein Haushalt"><div className="grid g4">{[['Verteilung', 'Hier landen die Einnahmen. Von hier fließt Geld nach Plan auf die anderen Konten.'], ['Konsum', 'Hier wird ausgegeben. Es bekommt ein Budget in Prozent der Einnahmen.'], ['Investition', 'Depot oder Broker. Einzahlungen zählen als Investition, nicht als Ausgabe.'], ['Reserve', 'Rücklagen mit Ziel in Monatsausgaben.']].map(([t, d]) => <div key={t}><h4>{t}</h4><p className="note">{d}</p></div>)}</div></Card>
    {archived.length > 0 && <p className="note"><a style={{ cursor: 'pointer', color: 'var(--gold)' }} onClick={() => setShowArch(!showArch)}>{archived.length} archivierte Konten {showArch ? 'ausblenden' : 'anzeigen'}</a>{showArch && archived.map((a: any) => <span key={a.id}> · <a style={{ cursor: 'pointer' }} onClick={() => setEdit(a)}>{a.name}</a></span>)}</p>}
    {edit && <AccountForm acc={edit.id ? edit : undefined} onClose={() => setEdit(null)} />}{bal && <BalanceForm acc={bal} onClose={() => { setBal(null); snap.reload() }} />}
  </>
}
