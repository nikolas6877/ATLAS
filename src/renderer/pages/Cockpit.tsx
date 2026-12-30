import { Chart, axisCommon } from '../charts'
import { Card, Empty, Kpi, Loading, useApp, useData } from '../ui'
import { eur, eurE, pct, fmtDate } from '../api'
const kE = (v: number) => (Math.abs(v) >= 1000 ? (v / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' T€' : Math.round(v) + ' €')
export default function Cockpit() {
  const { range, nav, boot } = useApp(), r = { from: range.from, to: range.to }
  const ov = useData<any>('a.overview', r), nw = useData<any>('a.networth', r), fc = useData<any>('a.forecast', {}), ins = useData<any[]>('a.insights', {}), cat = useData<any>('a.categories', r), lim = useData<any>('a.limits', r)
  if (ov.loading && !ov.data) return <Loading />
  const o = ov.data; if (!o) return <Empty>{ov.error}</Empty>
  const hasData = boot.accounts.length > 0 && o.txCount > 0
  const f = fc.data, s = o.snapshot
  const lastLim = lim.data ? [...lim.data.months].reverse().find((m: any) => m.limits.length) : null
  return <>
    {!hasData && <Card title="Los geht’s"><div className="row" style={{ gap: 28 }}>{[['1', 'Konto anlegen', 'Konten → Neues Konto. Namen und Rolle (Verteilung, Konsum, Investition, Reserve) wählst du selbst.', 'accounts'], ['2', 'Daten laden', 'Import & Bank: Bank verbinden und „seit letztem Abruf aktualisieren“, oder CSV importieren.', 'sync'], ['3', 'Haushalt planen', 'Haushalt & Limits: Verteilung und Limits in Prozent der Einnahmen festlegen.', 'household']].map(([n, t, d, p]) => <div key={n} style={{ flex: 1, minWidth: 220 }}><h4>{n}. {t}</h4><p className="note">{d}</p><button className="btn ghost sm" onClick={() => nav(p!)}>Öffnen</button></div>)}</div></Card>}
    <div className="kpis">
      <Kpi label="Gesamtvermögen" value={eur(s.totalCents, { dec: 0 })} sub={`Depot ${eur(s.depotCents, { dec: 0 })}`} />
      <Kpi label="Liquidität" value={eur(s.liquidCents, { dec: 0 })} sub="liquide Konten" />
      <Kpi label="Einnahmen" value={eur(o.incomeCents, { dec: 0 })} sub={range.label} tone="pos" />
      <Kpi label="Ausgaben" value={eur(o.expenseCents, { dec: 0 })} sub={`Ø ${eur(o.avgMonthlyExpense, { dec: 0 })} pro Monat`} />
      <Kpi label="Cashflow" value={eur(o.netCents, { dec: 0, sign: true })} tone={o.netCents >= 0 ? 'pos' : 'neg'} sub={`investiert ${eur(o.investedCents, { dec: 0 })}`} />
      <Kpi label="Sparquote" value={pct(o.savingsRate, 0)} sub="(Einnahmen − Ausgaben) / Einnahmen" />
    </div>
    <div className="grid g3">
      <Card title="Vermögensverlauf" right={<span className="note">Depot: Kurse bekannt oder geschätzt</span>}>
        {nw.data && nw.data.points.length > 1 ? <Chart height={290} option={{ legend: { top: 0, type: 'scroll', textStyle: { fontSize: 11 } }, xAxis: { type: 'time', ...axisCommon }, yAxis: { type: 'value', ...axisCommon, axisLabel: { ...axisCommon.axisLabel, formatter: kE } }, tooltip: { trigger: 'axis', valueFormatter: (v: number) => eurE(v, 0) }, series: nw.data.accounts.map((a: any, i: number) => ({ name: a.name, type: 'line', stack: 'w', areaStyle: { opacity: 0.55 }, showSymbol: false, lineStyle: { width: 1.2 }, data: nw.data.points.map((p: any) => [p.date, (p.per[a.id] ?? 0) / 100]) })) }} /> : <Empty>Noch zu wenig Daten.</Empty>}
      </Card>
      <Card title={f ? `Monatsende · ${f.label}` : 'Monatsende'}>
        {f && <><div style={{ fontSize: 15, marginBottom: 6 }}><span className={'light ' + f.light} />{f.message}</div>
          <div className="kpi" style={{ border: 0, padding: '4px 0' }}><small>Hochrechnung Ausgaben</small><b>{eur(f.projectedCents, { dec: 0 })}</b><i>Bandbreite {eur(f.lowCents, { dec: 0 })} bis {eur(f.highCents, { dec: 0 })}</i></div>
          {f.allowanceCents > 0 && <><div className="bar" style={{ marginTop: 10 }}><i className={f.soFarCents > f.allowanceCents ? 'over' : f.soFarCents > f.allowanceCents * 0.85 ? 'warn' : ''} style={{ width: Math.min(100, (f.soFarCents / f.allowanceCents) * 100) + '%' }} /></div><div className="note">Bisher {eur(f.soFarCents, { dec: 0 })} von {eur(f.allowanceCents, { dec: 0 })} Konsumbudget · Tag {f.day}/{f.days}{f.dailyAllowanceCents != null ? ` · noch ca. ${eur(f.dailyAllowanceCents, { dec: 0 })} pro Tag` : ''}</div></>}
          <div className="note">Methode: {f.method}</div></>}
      </Card>
    </div>
    <div className="grid g3">
      <Card title="Einnahmen und Ausgaben je Monat">
        <Chart height={250} option={{ legend: { top: 0, textStyle: { fontSize: 11 } }, xAxis: { type: 'category', data: o.months.map((m: any) => m.key), ...axisCommon, axisLabel: { ...axisCommon.axisLabel, formatter: (v: string) => v.slice(2) } }, yAxis: { type: 'value', ...axisCommon, axisLabel: { ...axisCommon.axisLabel, formatter: kE } }, tooltip: { trigger: 'axis', valueFormatter: (v: number) => eurE(v, 0) }, series: [{ name: 'Einnahmen', type: 'bar', data: o.months.map((m: any) => m.income / 100), itemStyle: { color: '#2f6b4f' }, barMaxWidth: 22 }, { name: 'Ausgaben', type: 'bar', data: o.months.map((m: any) => m.expense / 100), itemStyle: { color: '#9b2c2c' }, barMaxWidth: 22 }, { name: 'Netto', type: 'line', data: o.months.map((m: any) => m.net / 100), itemStyle: { color: '#b99a4a' }, symbolSize: 5 }] }} />
      </Card>
      <Card title="Erkenntnisse" right={<span className="note">{ins.data?.length ?? 0} Hinweise</span>}>
        {(ins.data ?? []).slice(0, 6).map((i: any) => <div key={i.id} className={'insight ' + i.level}><div className="ic" /><div><b>{i.title}</b><span>{i.text}</span>{i.page && <> <a onClick={() => nav(i.page)}>öffnen →</a></>}</div></div>)}
        {!ins.data?.length && <Empty>Keine Hinweise.</Empty>}
      </Card>
    </div>
    <div className="grid g2">
      <Card title="Ausgaben nach Kategorie" right={<a className="note" style={{ cursor: 'pointer' }} onClick={() => nav('analysis')}>Details →</a>}>
        {cat.data?.items.length ? <Chart height={270} option={{ grid: { left: 130, right: 60, top: 6, bottom: 6 }, tooltip: { valueFormatter: (v: number) => eurE(v, 0) }, xAxis: { type: 'value', show: false }, yAxis: { type: 'category', inverse: true, data: cat.data.items.slice(0, 9).map((c: any) => c.name), axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: '#33405a', fontSize: 12 } }, series: [{ type: 'bar', barWidth: 13, itemStyle: { color: '#14213d' }, data: cat.data.items.slice(0, 9).map((c: any) => c.cents / 100), label: { show: true, position: 'right', fontSize: 11, formatter: (p: any) => eurE(p.value, 0) } }] }} /> : <Empty>Keine Ausgaben im Zeitraum.</Empty>}
      </Card>
      <Card title={lastLim ? `Limits · ${lastLim.label}${lastLim.partial ? ' (laufend)' : ''}` : 'Limits'} right={<a className="note" style={{ cursor: 'pointer' }} onClick={() => nav('household')}>Haushalt →</a>}>
        {lastLim ? <table><thead><tr><th>Kategorie</th><th className="r">Limit</th><th className="r">Ist</th><th style={{ width: 120 }}>Auslastung</th></tr></thead><tbody>{lastLim.limits.map((l: any) => <tr key={l.categoryId}><td>{l.name}</td><td className="r">{eur(l.limitCents, { dec: 0 })}</td><td className="r">{eur(l.actualCents, { dec: 0 })}</td><td><div className="bar"><i className={l.usage > 1 ? 'over' : l.usage > 0.85 ? 'warn' : ''} style={{ width: Math.min(100, l.usage * 100) + '%' }} /></div><span className={'note ' + (l.usage > 1 ? 'neg' : '')}>{Math.round(l.usage * 100)} %</span></td></tr>)}</tbody></table> : <Empty>Noch kein Haushaltsplan. Lege ihn unter „Haushalt & Limits“ an.</Empty>}
      </Card>
    </div>
    {o.unclassified > 0 && <p className="note">{o.unclassified} Buchungen warten im Posteingang auf eine Zuordnung · Datenstand letzte Buchung: {fmtDate(boot.accounts.length ? s.rows.reduce((m: string, r: any) => (r.lastTxDate > m ? r.lastTxDate : m), '') : '')}</p>}
  </>
}
