import { useState } from 'react'
import { call, eur, eurE, fmtDate, num, parseNum, pct, todayISO } from '../api'
import { Chart, axisCommon } from '../charts'
import { Badge, Btn, Card, Empty, Field, Kpi, Loading, useAction, useApp, useData } from '../ui'
const kE = (v: number) => (Math.abs(v) >= 1000 ? (v / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' T€' : Math.round(v) + ' €')
export default function Portfolio() {
  const { range, boot } = useApp(), { run, busy } = useAction(), r = { from: range.from, to: range.to }
  const h = useData<any[]>('pf.holdings', {}), p = useData<any>('pf.perf', {}), s = useData<any[]>('pf.series', r), vals = useData<any[]>('pf.valuations', {})
  const [v, setV] = useState({ isin: 'TOTAL', date: todayISO(), mode: 'value', amount: '' })
  if (h.loading && !h.data) return <Loading />
  const pos = (h.data ?? []).filter((x) => x.shares > 0), perf = p.data, closed = (h.data ?? []).filter((x) => x.shares === 0 && (x.realizedCents || x.dividendsCents))
  if (!(h.data ?? []).length) return <Card><Empty>Noch keine Wertpapierdaten. Importiere unter Import & Bank → CSV die Transaktionshistorie deines Brokers (z. B. Trade-Republic-Export) in ein Konto vom Typ „Depot / Broker“.</Empty></Card>
  const stale = perf?.stale ?? 0
  return <>
    <div className="kpis">
      <Kpi label="Depotwert" value={eur(perf?.valueCents ?? 0, { dec: 0 })} sub={`Datenstand ${fmtDate(perf?.asOf ?? '')}`} tone={stale > 45 ? 'warn' : undefined} />
      <Kpi label="Eingezahlt (Käufe)" value={eur(perf?.investedCents ?? 0, { dec: 0 })} sub={`Verkäufe ${eur(perf?.withdrawnCents ?? 0, { dec: 0 })}${perf?.giftCents ? ` · Gratis-Aktien ${eur(perf.giftCents, { dec: 0 })} als Zugang gewertet` : ''}`} />
      <Kpi label="Gewinn gesamt" value={eur(perf?.gainCents ?? 0, { dec: 0, sign: true })} tone={(perf?.gainCents ?? 0) >= 0 ? 'pos' : 'neg'} sub={`${pct(perf?.gainPct)} auf Einzahlungen · Dividenden ${eur(perf?.dividendsCents ?? 0, { dec: 0 })}`} />
      <Kpi label="Rendite p. a. (XIRR)" value={perf?.xirr != null ? pct(perf.xirr) : '–'} sub="zahlungsgewichtet, exakt" />
    </div>
    {stale > 45 && <Card><span className="warn"><b>Bewertung veraltet:</b></span> letzter bekannter Kurs vor {stale} Tagen. Trage unten den aktuellen Depotwert ein, dann stimmen Verlauf und Gewinn wieder.</Card>}
    <div className="grid g3">
      <Card title="Wertentwicklung" right={<span className="note">durchgezogen = Kurs bekannt, gestrichelt = geschätzt (gleichmäßig zwischen bekannten Kursen)</span>}>
        {(s.data?.length ?? 0) > 1 ? <Chart height={290} option={{ legend: { top: 0, textStyle: { fontSize: 11 } }, xAxis: { type: 'time', ...axisCommon }, yAxis: { type: 'value', scale: true, ...axisCommon, axisLabel: { ...axisCommon.axisLabel, formatter: kE } }, tooltip: { trigger: 'axis', valueFormatter: (x: number) => eurE(x, 0) }, series: [{ name: 'Geschätzt', type: 'line', showSymbol: false, data: s.data!.map((x) => [x.date, x.valueCents / 100]), lineStyle: { type: 'dashed', color: '#b99a4a', width: 1.6 }, areaStyle: { color: 'rgba(185,154,74,.10)' } }, { name: 'Kurs bekannt', type: 'line', showSymbol: true, symbolSize: 5, data: s.data!.filter((x) => x.exactShare >= 0.9).map((x) => [x.date, x.valueCents / 100]), lineStyle: { color: '#14213d', width: 2 }, itemStyle: { color: '#14213d' } }] }} /> : <Empty>Zu wenig Daten im Zeitraum.</Empty>}</Card>
      <Card title="Aufteilung"><Chart height={290} option={{ tooltip: { trigger: 'item', valueFormatter: (x: number) => eurE(x, 0) }, legend: { type: 'scroll', orient: 'vertical', left: 0, bottom: 0, textStyle: { fontSize: 11 } }, series: [{ type: 'pie', center: ['50%', '38%'], radius: ['38%', '62%'], itemStyle: { borderColor: '#fffefb', borderWidth: 2 }, label: { show: false }, data: pos.filter((x) => x.valueCents).map((x) => ({ name: x.name.length > 24 ? x.name.slice(0, 22) + '…' : x.name, value: (x.valueCents ?? 0) / 100 })) }] }} /></Card>
    </div>
    <Card title="Positionen" pad={false}><table><thead><tr><th>Position</th><th className="r">Stück</th><th className="r">Ø Einstand</th><th className="r">Kurs</th><th className="r">Einstand gesamt</th><th className="r">Wert</th><th className="r">Gewinn/Verlust</th><th className="r">Anteil</th><th>Kursstand</th></tr></thead><tbody>
      {pos.map((x) => <tr key={x.isin}><td><b style={{ color: 'var(--ink)' }}>{x.name}</b><div className="note" style={{ margin: 0 }}>{x.isin}</div></td><td className="r">{num(x.shares, 4)}</td><td className="r">{x.avgCostCents ? eur(x.avgCostCents) : <span className="mute" title="Gratis-Zugang: Einstand 0">0,00 €</span>}</td><td className="r">{x.price ? eurE(x.price, 3) : '–'}</td><td className="r">{eur(x.costCents)}</td><td className="r"><b>{eur(x.valueCents)}</b></td><td className={'r ' + ((x.plCents ?? 0) >= 0 ? 'pos' : 'neg')}>{x.plCents != null ? eur(x.plCents, { sign: true }) : '–'} <span className="mute">{x.plPct != null ? `(${pct(x.plPct, 1)})` : ''}</span></td><td className="r">{pct(x.weight)}</td><td>{x.quality === 'exact' ? <Badge tone="pos">bekannt</Badge> : x.quality === 'stale' ? <Badge tone="warn">{x.ageDays} Tage alt</Badge> : <Badge>{x.quality}</Badge>}</td></tr>)}</tbody></table>
      {closed.length > 0 && <><p className="note" style={{ padding: '8px 16px 0' }}>Geschlossene Positionen: {closed.map((x) => `${x.name} (realisiert ${eur(x.realizedCents)})`).join(' · ')}</p></>}</Card>
    <Card title="Bewertung eintragen" right={<span className="note">Statt Kurs-Schnittstelle: du gibst den Wert an, ATLAS rechnet den Rest</span>}>
      <div className="row"><Field label="Gegenstand"><select value={v.isin} onChange={(e) => setV({ ...v, isin: e.target.value })}><option value="TOTAL">Gesamtes Depot (wird anteilig verteilt)</option>{pos.map((x) => <option key={x.isin} value={x.isin}>{x.name}</option>)}</select></Field>
        <Field label="Datum"><input type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></Field>
        {v.isin !== 'TOTAL' && <Field label="Angabe"><select value={v.mode} onChange={(e) => setV({ ...v, mode: e.target.value })}><option value="value">Gesamtwert der Position (€)</option><option value="price">Kurs je Anteil (€)</option></select></Field>}
        <Field label={v.isin !== 'TOTAL' && v.mode === 'price' ? 'Kurs in €' : 'Wert in €'}><input value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} placeholder="12.345,67" /></Field>
        <Btn disabled={busy || !isFinite(parseNum(v.amount))} onClick={() => run(async () => { const a = parseNum(v.amount); await call('pf.valuation.add', { isin: v.isin, date: v.date, ...(v.isin !== 'TOTAL' && v.mode === 'price' ? { price: a } : { valueEur: a }) }); setV({ ...v, amount: '' }) }, 'Bewertung gespeichert')}>Speichern</Btn></div>
      {(vals.data?.length ?? 0) > 0 && <table style={{ marginTop: 12 }}><thead><tr><th>Datum</th><th>Gegenstand</th><th className="r">Angabe</th><th /></tr></thead><tbody>{vals.data!.slice(0, 8).map((x) => <tr key={x.id}><td>{fmtDate(x.date)}</td><td>{x.name}</td><td className="r">{x.valueCents != null ? eur(x.valueCents) : `${eurE(x.price, 3)} je Anteil`}</td><td className="r"><Btn small kind="ghost" onClick={() => run(() => call('pf.valuation.delete', { id: x.id }))}>×</Btn></td></tr>)}</tbody></table>}
      <p className="note">Gratis-Aktien oder Boni haben als Einstand 0 €. Zwischen bekannten Kursen (Käufe, deine Bewertungen) interpoliert ATLAS gleichmäßig; die Rendite (XIRR) hängt nur von deinen Zahlungen und dem letzten Wert ab und ist deshalb exakt.</p></Card>
  </>
}
void boot0
function boot0() {}
