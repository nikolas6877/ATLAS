import { useEffect, useState } from 'react'
import { call, eur, eurE, fmtDate, KINDS, parseNum, todayISO } from '../api'
import { AccSelect, Badge, Btn, CatSelect, Card, Empty, Field, Modal, useAction, useApp, useData } from '../ui'

function Drawer({ id, onClose, rows }: { id: string; onClose: () => void; rows: any[] }) {
  const { boot } = useApp(), { run } = useAction(), t = rows.find((r) => r.id === id)
  const [learn, setLearn] = useState(true), [note, setNote] = useState(t?.note ?? ''), [splits, setSplits] = useState<{ categoryId: string; eur: string }[]>((t?.splits ?? []).map((s: any) => ({ categoryId: s.categoryId, eur: String(Math.abs(s.cents) / 100) })))
  useEffect(() => { setNote(t?.note ?? ''); setSplits((t?.splits ?? []).map((s: any) => ({ categoryId: s.categoryId, eur: String(Math.abs(s.cents) / 100) }))) }, [id]) // eslint-disable-line
  if (!t) return null
  const upd = (patch: any, msg?: string) => run(() => call('tx.update', { id, patch, learn }), msg)
  const saveSplits = () => { const sign = t.amountCents < 0 ? -1 : 1, list = splits.filter((s) => s.categoryId && parseNum(s.eur) > 0).map((s) => ({ categoryId: s.categoryId, cents: sign * Math.round(parseNum(s.eur) * 100) })); void upd({ splits: list.length ? list : undefined }, 'Aufteilung gespeichert') }
  return <div className="drawer"><header><h3>Buchung</h3><button className="x" style={{ background: 'none', border: 0, fontSize: 24, cursor: 'pointer' }} onClick={onClose}>×</button></header><div className="b">
    <div className="kpi" style={{ border: 0, padding: 0, marginBottom: 12 }}><small>{fmtDate(t.date)} · {t.account}</small><b className={t.net < 0 ? 'neg' : 'pos'}>{eur(t.net)}</b>{(t.feeCents || t.taxCents) ? <i>davon Gebühr {eur(t.feeCents ?? 0)}, Steuer {eur(t.taxCents ?? 0)}</i> : null}</div>
    <p style={{ margin: '0 0 4px', color: 'var(--ink)', fontWeight: 600 }}>{t.counterparty || '(ohne Name)'}</p><p className="note" style={{ margin: '0 0 12px' }}>{t.purpose}</p>
    <div className="form">
      <Field label="Art"><select value={t.kind} onChange={(e) => void upd({ kind: e.target.value }, 'Art geändert')}>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
      {t.kind === 'expense' || t.kind === 'fee' ? <Field label="Kategorie"><CatSelect value={t.categoryId} boot={boot} onChange={(v) => void upd({ categoryId: v }, 'Kategorie gespeichert')} /></Field>
        : ['income', 'bonus', 'dividend', 'interest'].includes(t.kind) ? <Field label="Einkommensquelle"><select value={t.incomeSourceId ?? ''} onChange={(e) => void upd({ incomeSourceId: e.target.value || null }, 'Quelle gespeichert')}>{boot.incomeSources.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field> : <div />}
      {(t.kind === 'expense') && <label className="row c field wide" style={{ flexDirection: 'row', gap: 8 }}><input type="checkbox" checked={learn} onChange={(e) => setLearn(e.target.checked)} />Händler merken und künftig automatisch zuordnen</label>}
      {['income', 'bonus'].includes(t.kind) && <label className="row c field wide" style={{ flexDirection: 'row', gap: 8 }}><input type="checkbox" checked={!!t.oneOff} onChange={(e) => void upd({ oneOff: e.target.checked })} />Einmalige Einnahme (nicht in die Limit-Basis einrechnen)</label>}
      <Field label="Notiz" wide><input value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== (t.note ?? '') && void upd({ note })} /></Field></div>
    {t.kind === 'transfer' && <div className="note" style={{ marginTop: 10 }}>{t.toAccount ? <>Umbuchung {t.amountCents < 0 ? 'nach' : 'von'} <b>{t.toAccount}</b>. </> : 'Gegenkonto unbekannt (nicht in ATLAS). '}<a style={{ color: 'var(--gold)', cursor: 'pointer' }} onClick={() => run(() => call('tx.unpair', { id }), 'Verknüpfung gelöst')}>als normale Buchung behandeln</a></div>}
    {t.kind === 'expense' && <><div className="sep" /><h4>Auf Kategorien aufteilen</h4><p className="note">Teilbeträge in €; der Rest bleibt in der Hauptkategorie.</p>{splits.map((s, i) => <div key={i} className="row" style={{ marginBottom: 6 }}><CatSelect value={s.categoryId} boot={boot} onChange={(v) => setSplits(splits.map((x, j) => (j === i ? { ...x, categoryId: v ?? '' } : x)))} /><input style={{ width: 90 }} value={s.eur} onChange={(e) => setSplits(splits.map((x, j) => (j === i ? { ...x, eur: e.target.value } : x)))} /><Btn kind="ghost" small onClick={() => setSplits(splits.filter((_, j) => j !== i))}>×</Btn></div>)}
      <div className="row"><Btn kind="ghost" small onClick={() => setSplits([...splits, { categoryId: '', eur: '' }])}>+ Teilbetrag</Btn><Btn small onClick={saveSplits}>Speichern</Btn></div></>}
    <div className="sep" /><Btn kind="danger" small onClick={() => confirm('Diese Buchung löschen?') && run(async () => { await call('tx.delete', { ids: [id] }); onClose() }, 'Gelöscht')}>Buchung löschen</Btn>
  </div></div>
}
export default function Transactions() {
  const { boot, range, bump, nav } = useApp(), { run } = useAction()
  const [f, setF] = useState({ q: '', accountId: '', kind: '', categoryId: '', unclassified: false, useRange: true, page: 0 }), [sel, setSel] = useState<Set<string>>(new Set()), [open, setOpen] = useState<string | null>(null), [add, setAdd] = useState(false), [bulk, setBulk] = useState('')
  const q = { q: f.q, accountId: f.accountId || undefined, kind: f.kind || undefined, categoryId: f.categoryId || undefined, unclassified: f.unclassified, from: f.useRange ? range.from : undefined, to: f.useRange ? range.to : undefined, page: f.page, size: 100 }
  const list = useData<any>('tx.list', q), sug = useData<any[]>('tx.suggestions', {})
  const rows: any[] = list.data?.rows ?? [], set = (p: any) => setF({ ...f, page: 0, ...p })
  const toggle = (id: string) => { const n = new Set(sel); n.has(id) ? n.delete(id) : n.add(id); setSel(n) }
  return <>
    {(sug.data?.length ?? 0) > 0 && <Card title={`Vorgeschlagene Umbuchungen (${sug.data!.length})`}><p className="note" style={{ marginTop: 0 }}>Gleicher Betrag auf zwei deiner Konten innerhalb weniger Tage. Bestätigen macht daraus eine Umbuchung (zählt nicht als Ausgabe/Einnahme).</p>
      {sug.data!.slice(0, 4).map((s) => <div key={s.outId} className="row c" style={{ padding: '4px 0' }}><span style={{ width: 90 }}>{fmtDate(s.date)}</span><span style={{ flex: 1 }}>{s.from} → {s.to}</span><b>{eurE(s.eur)}</b><Btn small onClick={() => run(() => call('tx.pair', { outId: s.outId, inId: s.inId }), 'Als Umbuchung verknüpft')}>Bestätigen</Btn></div>)}</Card>}
    <Card pad={false}>
      <div className="row" style={{ padding: 14, borderBottom: '1px solid var(--line2)' }}>
        <Field label="Suche"><input style={{ width: 220 }} value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder="Empfänger, Zweck, Notiz …" /></Field>
        <Field label="Konto"><AccSelect value={f.accountId} onChange={(v) => set({ accountId: v })} boot={boot} all="Alle Konten" /></Field>
        <Field label="Art"><select value={f.kind} onChange={(e) => set({ kind: e.target.value })}><option value="">Alle</option>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Kategorie"><CatSelect value={f.categoryId} onChange={(v) => set({ categoryId: v ?? '' })} boot={boot} empty="Alle" /></Field>
        <label className="row c" style={{ gap: 6 }}><input type="checkbox" checked={f.unclassified} onChange={(e) => set({ unclassified: e.target.checked })} />Nur Posteingang (unzugeordnet)</label>
        <label className="row c" style={{ gap: 6 }}><input type="checkbox" checked={f.useRange} onChange={(e) => set({ useRange: e.target.checked })} />Gewählter Zeitraum</label>
        <div className="grow" /><Btn onClick={() => setAdd(true)}>+ Buchung</Btn></div>
      {sel.size > 0 && <div className="row c" style={{ padding: '8px 14px', background: '#f6f0dc' }}><b>{sel.size} ausgewählt</b><CatSelect value={bulk} onChange={(v) => setBulk(v ?? '')} boot={boot} empty="Kategorie wählen …" /><Btn small disabled={!bulk} onClick={() => run(async () => { await call('tx.bulk', { ids: [...sel], patch: { categoryId: bulk } }); setSel(new Set()) }, 'Kategorie gesetzt')}>Zuweisen</Btn><Btn small kind="ghost" onClick={() => setSel(new Set())}>Auswahl aufheben</Btn></div>}
      {rows.length ? <div style={{ maxHeight: 'calc(100vh - 330px)', overflow: 'auto' }}><table><thead><tr><th style={{ width: 28 }}><input type="checkbox" checked={rows.every((r) => sel.has(r.id))} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} /></th><th>Datum</th><th>Konto</th><th>Empfänger / Zweck</th><th>Art</th><th>Kategorie / Quelle</th><th className="r">Betrag</th></tr></thead><tbody>
        {rows.map((t) => <tr key={t.id} className={'clickable' + (open === t.id ? ' sel' : '')} onClick={() => setOpen(t.id)}>
          <td onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={sel.has(t.id)} onChange={() => toggle(t.id)} /></td><td style={{ whiteSpace: 'nowrap' }}>{fmtDate(t.date)}</td><td className="mute">{t.account}</td>
          <td><div style={{ color: 'var(--ink)' }}>{t.counterparty || <span className="mute">(ohne Name)</span>}</div><div className="mute" style={{ fontSize: 12, maxWidth: 420, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.purpose}</div></td>
          <td><Badge tone={t.kind === 'transfer' ? 'ink' : t.kind === 'income' ? 'pos' : 'mute'}>{KINDS[t.kind]}{t.toAccount ? ` → ${t.toAccount}` : ''}</Badge></td>
          <td onClick={(e) => e.stopPropagation()}>{t.kind === 'expense' ? <CatSelect value={t.categoryId} boot={boot} empty="⚠ zuordnen" onChange={(v) => run(() => call('tx.update', { id: t.id, patch: { categoryId: v }, learn: true }), undefined)} /> : ['income', 'bonus', 'dividend', 'interest'].includes(t.kind) ? <span className="mute">{boot.incomeSources.find((s: any) => s.id === t.incomeSourceId)?.name}</span> : <span className="mute">{t.sec?.name ?? ''}</span>}{t.splits?.length ? <Badge tone="gold">aufgeteilt</Badge> : null}</td>
          <td className={'r ' + (t.net < 0 ? 'neg' : 'pos')}>{eur(t.net)}</td></tr>)}</tbody></table></div> : <Empty>{list.loading ? 'Lade …' : 'Keine Buchungen für diese Auswahl.'} {!list.loading && !boot.accounts.length && <a style={{ color: 'var(--gold)', cursor: 'pointer' }} onClick={() => nav('accounts')}>Konto anlegen →</a>}</Empty>}
      <div className="row c" style={{ padding: '10px 14px', borderTop: '1px solid var(--line2)', justifyContent: 'space-between' }}><span className="mute">{list.data?.total ?? 0} Buchungen · Summe <b className={(list.data?.sumCents ?? 0) < 0 ? 'neg' : 'pos'}>{eur(list.data?.sumCents ?? 0)}</b></span>
        <span className="row c"><Btn small kind="ghost" disabled={f.page === 0} onClick={() => setF({ ...f, page: f.page - 1 })}>‹</Btn><span>Seite {f.page + 1} / {Math.max(1, Math.ceil((list.data?.total ?? 0) / 100))}</span><Btn small kind="ghost" disabled={(f.page + 1) * 100 >= (list.data?.total ?? 0)} onClick={() => setF({ ...f, page: f.page + 1 })}>›</Btn></span></div>
    </Card>
    {open && <Drawer id={open} rows={rows} onClose={() => setOpen(null)} />}
    {add && <AddTx onClose={() => setAdd(false)} onDone={() => { setAdd(false); bump() }} />}
  </>
}
function AddTx({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { boot } = useApp(), { run, busy } = useAction(), [v, setV] = useState({ accountId: boot.accounts.find((a: any) => !a.archived)?.id ?? '', date: todayISO(), eur: '', counterparty: '', purpose: '', kind: 'expense', categoryId: null as string | null, incomeSourceId: 'inc_sonstiges' })
  const val = parseNum(v.eur), signed = v.kind === 'expense' || v.kind === 'fee' ? -Math.abs(val) : Math.abs(val)
  return <Modal title="Buchung manuell erfassen" onClose={onClose} footer={<><Btn kind="ghost" onClick={onClose}>Abbrechen</Btn><Btn disabled={busy || !v.accountId || !isFinite(val) || val === 0} onClick={() => run(async () => { await call('tx.add', { accountId: v.accountId, date: v.date, eur: signed, counterparty: v.counterparty, purpose: v.purpose, kind: v.kind, categoryId: v.kind === 'expense' ? v.categoryId : undefined, incomeSourceId: v.kind === 'income' ? v.incomeSourceId : undefined }); onDone() }, 'Gespeichert')}>Speichern</Btn></>}>
    <div className="form"><Field label="Konto"><AccSelect value={v.accountId} onChange={(x) => setV({ ...v, accountId: x })} boot={boot} /></Field><Field label="Datum"><input type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></Field>
      <Field label="Art"><select value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })}>{['expense', 'income', 'transfer', 'fee', 'tax', 'bonus'].map((k) => <option key={k} value={k}>{KINDS[k]}</option>)}</select></Field><Field label="Betrag in € (positiv eingeben)"><input value={v.eur} onChange={(e) => setV({ ...v, eur: e.target.value })} placeholder="12,50" /></Field>
      <Field label="Empfänger / Absender" wide><input value={v.counterparty} onChange={(e) => setV({ ...v, counterparty: e.target.value })} /></Field><Field label="Verwendungszweck" wide><input value={v.purpose} onChange={(e) => setV({ ...v, purpose: e.target.value })} /></Field>
      {v.kind === 'expense' && <Field label="Kategorie (leer = automatisch)" wide><CatSelect value={v.categoryId} boot={boot} onChange={(x) => setV({ ...v, categoryId: x })} /></Field>}
      {v.kind === 'income' && <Field label="Einkommensquelle" wide><select value={v.incomeSourceId} onChange={(e) => setV({ ...v, incomeSourceId: e.target.value })}>{boot.incomeSources.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>}</div>
  </Modal>
}
