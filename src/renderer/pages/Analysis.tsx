import { useState } from 'react'
import { call, eur, eurE, fmtDate, pct } from '../api'
import { Chart, axisCommon } from '../charts'
import { Badge, Card, Empty, Loading, Tabs, useApp, useData } from '../ui'
const kE = (v: number) => (Math.abs(v) >= 1000 ? (v / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' T€' : Math.round(v) + ' €')

function Categories({ r }: { r: any }) {
  const d = useData<any>('a.categories', r), [open, setOpen] = useState<string | null>(null)
  if (d.loading && !d.data) return <Loading />
  const b = d.data; if (!b?.items.length) return <Empty>Keine Ausgaben im Zeitraum.</Empty>
  return <div className="grid g3b"><Card title="Verteilung"><Chart height={330} option={{ tooltip: { trigger: 'item', valueFormatter: (v: number) => eurE(v, 0) }, legend: { type: 'scroll', orient: 'vertical', left: 0, bottom: 0, textStyle: { fontSize: 11 } }, series: [{ type: 'pie', center: ['50%', '36%'], radius: ['36%', '60%'], itemStyle: { borderColor: '#fffefb', borderWidth: 2 }, label: { show: false }, data: b.items.slice(0, 12).map((c: any) => ({ name: c.name, value: c.cents / 100 })) }] }} /></Card>
    <Card title={`Ausgaben nach Kategorie · gesamt ${eur(b.total, { dec: 0 })}`} pad={false}><table><thead><tr><th>Kategorie</th><th className="r">Betrag</th><th className="r">Anteil</th><th className="r">Buchungen</th><th>Verlauf</th></tr></thead><tbody>{b.items.map((c: any) => <>
      <tr key={c.id} className="clickable" onClick={() => setOpen(open === c.id ? null : c.id)}><td><b style={{ color: 'var(--ink)' }}>{open === c.id ? '▾' : '▸'} {c.name}</b></td><td className="r">{eur(c.cents)}</td><td className="r">{pct(c.share)}</td><td className="r mute">{c.count}</td><td style={{ width: 130 }}><Chart height={26} option={{ grid: { left: 0, right: 0, top: 2, bottom: 2 }, tooltip: { show: false }, xAxis: { type: 'category', show: false, data: b.keys }, yAxis: { type: 'value', show: false }, series: [{ type: 'bar', data: c.monthly, itemStyle: { color: '#b99a4a' } }] }} /></td></tr>
      {open === c.id && c.children.map((s: any) => <tr key={s.id}><td style={{ paddingLeft: 32 }} className="mute">{s.name}</td><td className="r mute">{eur(s.cents)}</td><td className="r mute">{pct(s.cents / b.total)}</td><td colSpan={2} /></tr>)}</>)}</tbody></table></Card></div>
}
function Merchants({ r }: { r: any }) {
  const d = useData<any[]>('a.merchants', { ...r, limit: 40 })
  return <Card title="Wohin das Geld fließt" pad={false}>{d.data?.length ? <table><thead><tr><th>Händler</th><th>Hauptkategorie</th><th className="r">Käufe</th><th className="r">Ø Betrag</th><th className="r">Summe</th><th>Zuletzt</th></tr></thead><tbody>{d.data.map((m) => <tr key={m.merchant}><td><b style={{ color: 'var(--ink)' }}>{m.merchant}</b></td><td className="mute">{m.category}</td><td className="r">{m.count}</td><td className="r">{eur(m.avgCents)}</td><td className="r"><b>{eur(m.cents)}</b></td><td className="mute">{fmtDate(m.last)}</td></tr>)}</tbody></table> : <Empty>{d.loading ? 'Lade …' : 'Keine Daten.'}</Empty>}</Card>
}
function Calendar({ r }: { r: any }) {
  const d = useData<any[]>('a.calendar', r), [mode, setMode] = useState<'expense' | 'income'>('expense')
  if (!d.data) return <Loading />
  const max = Math.max(1, ...d.data.map((x) => x[mode])) / 100, years = [...new Set(d.data.map((x) => x.date.slice(0, 4)))].slice(-2)
  return <Card title="Einnahmen- und Ausgabenkalender" right={<select value={mode} onChange={(e) => setMode(e.target.value as any)}><option value="expense">Ausgaben</option><option value="income">Einnahmen</option></select>}>
    {years.map((y, i) => <Chart key={y} height={i === 0 && years.length === 1 ? 190 : 170} option={{ tooltip: { trigger: 'item', formatter: (p: any) => `${fmtDate(p.value[0])}<br><b>${eurE(p.value[1], 2)}</b>` }, visualMap: { show: i === 0, min: 0, max, calculable: false, orient: 'horizontal', right: 10, top: 0, itemWidth: 10, itemHeight: 90, inRange: { color: mode === 'expense' ? ['#f5f1e4', '#d9b4a6', '#9b2c2c'] : ['#f5f1e4', '#a9cdb9', '#2f6b4f'] }, textStyle: { fontSize: 10 } }, calendar: { top: 34, left: 40, right: 20, range: y, cellSize: ['auto', 16], itemStyle: { borderWidth: 2, borderColor: '#fffefb' }, yearLabel: { show: true, color: '#7a8396' }, monthLabel: { nameMap: 'cn' === 'x' ? 'EN' : ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'], fontSize: 10 }, dayLabel: { firstDay: 1, nameMap: ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'], fontSize: 10 }, splitLine: { show: false } }, series: [{ type: 'heatmap', coordinateSystem: 'calendar', data: d.data!.filter((x) => x.date.startsWith(y) && x[mode] > 0).map((x) => [x.date, x[mode] / 100]) }] }} />)}
    <p className="note">Dunklere Felder = höhere Beträge an diesem Tag. Umbuchungen und Handel zählen nicht mit.</p></Card>
}
function Weekdays({ r }: { r: any }) {
  const d = useData<any>('a.weekday', r)
  if (!d.data) return <Loading />
  const w = d.data, max = Math.max(1, ...w.categories.flatMap((c: any) => c.avg)) / 100
  return <><Card title="Wann gibst du wie viel für was aus? (Ø pro Wochentag)" pad={false}><table className="heat"><thead><tr><th style={{ textAlign: 'left' }}>Kategorie</th>{w.weekdays.map((x: string) => <th key={x} className="c">{x}</th>)}</tr></thead><tbody>{w.categories.map((c: any) => <tr key={c.id}><td style={{ textAlign: 'left', border: 0 }}>{c.name}</td>{c.avg.map((v: number, i: number) => <td key={i} style={{ background: v > 0 ? `rgba(20,33,61,${Math.min(0.85, 0.07 + (v / 100 / max) * 0.8)})` : '#f6f3ea', color: v / 100 / max > 0.45 ? '#fff' : '#14213d' }}>{v > 0 ? eurE(v / 100, 0) : ''}</td>)}</tr>)}</tbody></table><p className="note" style={{ padding: '6px 16px 12px' }}>Durchschnittliche Ausgaben an diesem Wochentag im gewählten Zeitraum.</p></Card>
    <Card title="Verlauf im Monat (Ø Ausgaben je Tag des Monats)"><Chart height={220} option={{ xAxis: { type: 'category', data: Array.from({ length: 31 }, (_, i) => i + 1), ...axisCommon }, yAxis: { type: 'value', ...axisCommon, axisLabel: { ...axisCommon.axisLabel, formatter: kE } }, tooltip: { trigger: 'axis', valueFormatter: (v: number) => eurE(v, 0) }, series: [{ type: 'bar', data: w.dayOfMonth.map((v: number) => v / 100), itemStyle: { color: '#14213d' }, barMaxWidth: 14 }] }} /></Card></>
}
function Flow({ r }: { r: any }) {
  const d = useData<any>('a.sankey', r)
  if (!d.data) return <Loading />
  return <Card title="Geldfluss: von den Einnahmen zu Ausgaben, Investition und Reserve">{d.data.links.length ? <Chart height={420} option={{ tooltip: { trigger: 'item', valueFormatter: (v: number) => eurE(v, 0) }, series: [{ type: 'sankey', left: 20, right: 110, top: 10, bottom: 10, nodeGap: 10, nodeWidth: 14, emphasis: { focus: 'adjacency' }, lineStyle: { color: 'gradient', curveness: 0.5, opacity: 0.45 }, label: { fontSize: 12, color: '#14213d' }, data: d.data.nodes, links: d.data.links }] }} /> : <Empty>Keine Daten.</Empty>}{d.data.deficitCents > 0 && <p className="note neg">Im Zeitraum wurde mehr verwendet als eingenommen (Fehlbetrag {eur(d.data.deficitCents, { dec: 0 })}); er kam aus dem Bestand.</p>}</Card>
}
function Patterns({ r }: { r: any }) {
  const rec = useData<any[]>('a.recurring', {}), an = useData<any[]>('a.anomalies', r)
  const mo = (rec.data ?? []).filter((x) => x.direction === 'out').reduce((s, x) => s + x.monthlyCents, 0)
  return <><Card title={`Wiederkehrende Zahlungen · ca. ${eur(mo, { dec: 0 })} pro Monat gebunden`} pad={false}>{rec.data?.length ? <table><thead><tr><th>Zahlung</th><th>Richtung</th><th>Rhythmus</th><th className="r">Betrag</th><th className="r">Pro Monat</th><th>Nächste erwartet</th><th>Veränderung</th><th className="r">Sicherheit</th></tr></thead><tbody>{rec.data.map((x) => <tr key={x.merchant + x.direction}><td><b style={{ color: 'var(--ink)' }}>{x.merchant}</b></td><td>{x.direction === 'out' ? 'Ausgabe' : 'Einnahme'}</td><td>{x.period}</td><td className="r">{eur(x.avgCents)}</td><td className="r">{eur(x.monthlyCents)}</td><td>{fmtDate(x.nextDate)}</td><td>{Math.abs(x.changePct) > 0.05 ? <Badge tone={x.changePct > 0 ? 'warn' : 'pos'}>{x.changePct > 0 ? '+' : ''}{Math.round(x.changePct * 100)} %</Badge> : <span className="mute">stabil</span>}</td><td className="r mute">{Math.round(x.confidence * 100)} %</td></tr>)}</tbody></table> : <Empty>Noch keine wiederkehrenden Zahlungen erkannt (mind. 3 Wiederholungen nötig).</Empty>}</Card>
    <Card title="Auffälligkeiten (robuste Statistik, kein Alarm)">{an.data?.length ? an.data.map((a, i) => <div key={i} className="insight warn"><div className="ic" /><div><b>{a.title}</b><span>{a.text}</span></div></div>) : <Empty>Nichts Ungewöhnliches im Zeitraum.</Empty>}</Card></>
}
function Compare() {
  const { boot } = useApp(), opts = [...boot.epochs.map((e: any) => ({ label: e.name, from: e.from, to: e.to })), { label: 'Letzte 6 Monate', from: new Date(Date.now() - 182 * 864e5).toISOString().slice(0, 10), to: boot.today }, { label: 'Davor (6 Monate)', from: new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10), to: new Date(Date.now() - 183 * 864e5).toISOString().slice(0, 10) }]
  const [ai, setAi] = useState(0), [bi, setBi] = useState(Math.min(1, opts.length - 1)), A = opts[ai]!, B = opts[bi]!
  const a = useData<any>('a.categories', { from: A.from, to: A.to }), b = useData<any>('a.categories', { from: B.from, to: B.to }), oa = useData<any>('a.overview', { from: A.from, to: A.to }), ob = useData<any>('a.overview', { from: B.from, to: B.to })
  const nA = Math.max(1, a.data?.keys.length ?? 1), nB = Math.max(1, b.data?.keys.length ?? 1)
  const names = [...new Set([...(a.data?.items ?? []).map((x: any) => x.name), ...(b.data?.items ?? []).map((x: any) => x.name)])]
  const avg = (d: any, n: number, name: string) => (d?.items.find((x: any) => x.name === name)?.cents ?? 0) / n
  const mi = (o: any, k: string) => o ? o[k] / Math.max(1, o.months.filter((m: any) => !m.partial).length || o.months.length) : 0
  return <Card title="Zeiträume vergleichen (Ø pro Monat)" right={<div className="row c"><select value={ai} onChange={(e) => setAi(+e.target.value)}>{opts.map((o, i) => <option key={i} value={i}>{o.label}</option>)}</select><span className="mute">gegen</span><select value={bi} onChange={(e) => setBi(+e.target.value)}>{opts.map((o, i) => <option key={i} value={i}>{o.label}</option>)}</select></div>} pad={false}>
    <table><thead><tr><th /><th className="r">{A.label}</th><th className="r">{B.label}</th><th className="r">Veränderung</th></tr></thead><tbody>
      {[['Einnahmen', 'incomeCents'], ['Ausgaben', 'expenseCents'], ['Cashflow', 'netCents']].map(([l, k]) => { const x = mi(oa.data, k!), y = mi(ob.data, k!); return <tr key={l}><td><b>{l}</b></td><td className="r">{eur(x, { dec: 0 })}</td><td className="r">{eur(y, { dec: 0 })}</td><td className="r">{y ? <span className={(k === 'expenseCents' ? x > y : x < y) ? 'neg' : 'pos'}>{(((x - y) / Math.abs(y)) * 100).toFixed(0)} %</span> : '–'}</td></tr> })}
      <tr><td colSpan={4} style={{ background: '#f6f3ea', fontSize: 11, letterSpacing: '.08em' }}>KATEGORIEN · Ø PRO MONAT</td></tr>
      {names.map((n) => { const x = avg(a.data, nA, n), y = avg(b.data, nB, n); return <tr key={n}><td>{n}</td><td className="r">{eur(x, { dec: 0 })}</td><td className="r">{eur(y, { dec: 0 })}</td><td className="r">{y ? <span className={x > y ? 'neg' : 'pos'}>{(((x - y) / y) * 100).toFixed(0)} %</span> : <span className="mute">neu</span>}</td></tr> })}</tbody></table>
    <p className="note" style={{ padding: '6px 16px 12px' }}>So misst du Phasen mit unterschiedlichem Einkommen fair gegeneinander. Die Limits werden in der Haushaltsauswertung ohnehin je Periode am damals gültigen Plan gemessen.</p></Card>
}
export default function Analysis() {
  const { range } = useApp(), [tab, setTab] = useState('cat'), r = { from: range.from, to: range.to }
  return <><Tabs tabs={[['cat', 'Kategorien'], ['mer', 'Händler'], ['cal', 'Kalender'], ['wd', 'Wochentage'], ['flow', 'Geldfluss'], ['pat', 'Muster'], ['cmp', 'Zeiträume vergleichen']]} value={tab} onChange={setTab} />
    {tab === 'cat' ? <Categories r={r} /> : tab === 'mer' ? <Merchants r={r} /> : tab === 'cal' ? <Calendar r={r} /> : tab === 'wd' ? <Weekdays r={r} /> : tab === 'flow' ? <Flow r={r} /> : tab === 'pat' ? <Patterns r={r} /> : <Compare />}</>
}
void call
