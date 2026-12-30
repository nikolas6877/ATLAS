import type { Doc } from '../shared/types'
import { Timing, deterministicPath, futureValue, monteCarlo, monthsToTarget, realReturn, requiredPmt } from './finmath'
import { addMonthKey, addMonths, monthLabel, todayISO, monthKey, periodKey } from './dates'
import { accountsSnapshot, isLiquid, mad, median, overview, periodList } from './analytics'
import { transferFlows } from './finance'

export interface CompoundParams { pv: number; pmt: number; rPa: number; sigmaPa: number; years: number; timing: Timing; pmtGrowthPa?: number; target?: number; inflPa?: number; terPa?: number; paths?: number; seed?: number }
/** Zinseszins-Rechner: exakte Formeln + Monte-Carlo-Bandbreite + Rückwärtsrechnung (alle Beträge in EUR) */
export function compoundReport(p: CompoundParams) {
  const months = Math.max(1, Math.round(p.years * 12)), rNet = p.rPa - (p.terPa ?? 0)
  const det = deterministicPath({ pv: p.pv, pmt: p.pmt, rPa: rNet, months, timing: p.timing, pmtGrowthPa: p.pmtGrowthPa ?? 0 })
  const fv = (p.pmtGrowthPa ?? 0) === 0 ? futureValue({ pv: p.pv, pmt: p.pmt, rPa: rNet, months, timing: p.timing }) : det[months]!.value
  const contributed = det[months]!.contributed, infl = p.inflPa ?? 0, real = infl ? fv / Math.pow(1 + infl, months / 12) : fv
  const mc = monteCarlo({ pv: p.pv, pmt: p.pmt, rPa: rNet, sigmaPa: p.sigmaPa, months, timing: p.timing, paths: p.paths ?? 4000, seed: p.seed ?? 42, target: p.target, pmtGrowthPa: p.pmtGrowthPa ?? 0 })
  const step = months > 240 ? 3 : months > 120 ? 2 : 1, idx: number[] = []; for (let m = 0; m <= months; m += step) idx.push(m); if (idx[idx.length - 1] !== months) idx.push(months)
  const pick = (a: number[]) => idx.map((m) => Math.round(a[m]! * 100) / 100)
  const out: any = {
    months, rNet, fv, fvReal: real, contributed, gain: fv - contributed, gainPct: contributed > 0 ? fv / contributed - 1 : 0, realReturnPa: realReturn(rNet, infl),
    series: { months: idx, labels: idx.map((m) => addMonths(todayISO(), m).slice(0, 7)), deterministic: pick(det.map((x) => x.value)), contributed: pick(det.map((x) => x.contributed)), p05: pick(mc.p05), p25: pick(mc.p25), p50: pick(mc.p50), p75: pick(mc.p75), p95: pick(mc.p95) },
    mc: { final: mc.final, probLoss: mc.probLoss, paths: mc.paths }
  }
  if (p.target != null) {
    out.target = p.target; out.requiredPmt = requiredPmt({ target: p.target, pv: p.pv, rPa: rNet, months, timing: p.timing })
    const mt = monthsToTarget({ target: p.target, pv: p.pv, pmt: p.pmt, rPa: rNet, timing: p.timing }); out.monthsToTarget = mt; out.targetDate = mt != null ? addMonths(todayISO(), Math.ceil(mt)) : null
    out.probTargetAtEnd = mc.probTargetAtEnd; out.probTargetEver = mc.probTargetEver
  }
  return out
}

/** Liquiditäts-Zeitstrahl: Ausgangsbestand + typischer monatlicher Zufluss (Median der letzten Perioden) + geplante Ereignisse; Bandbreite aus der Streuung */
export function projectLiquidity(doc: Doc, o: { months: number; startCents?: number; monthlyNetCents?: number; extraEvents?: { name: string; cents: number; date: string; everyMonths?: number; endDate?: string }[]; reserveCents?: number }) {
  const today = todayISO(), snap = accountsSnapshot(doc), start = o.startCents ?? snap.liquidCents
  const cur = periodKey(today, doc.settings.periodStartDay || 1), keys = periodList(doc, { from: addMonths(today, -9), to: today }).filter((k) => k < cur).slice(-6)
  const ov = overview(doc, { from: addMonths(today, -9), to: today }), by = new Map(ov.months.map((m) => [m.key, m]))
  const liquid = new Set(doc.accounts.filter(isLiquid).map((a) => a.id)), flows = transferFlows(doc)
  const nets = keys.map((k) => {
    const m = by.get(k); if (!m) return 0
    const out = flows.filter((f) => periodKey(f.date, doc.settings.periodStartDay || 1) === k)
    const toIlliquid = out.filter((f) => liquid.has(f.from) && !liquid.has(f.to)).reduce((s, f) => s + f.cents, 0) - out.filter((f) => !liquid.has(f.from) && liquid.has(f.to)).reduce((s, f) => s + f.cents, 0)
    return m.income - m.expense - toIlliquid
  })
  const base = o.monthlyNetCents ?? median(nets), sd = Math.max(nets.length >= 3 ? mad(nets) * 1.4826 : Math.abs(base) * 0.25, Math.abs(base) * 0.05)
  const evs = [...doc.events.map((e) => ({ name: e.name, cents: e.kind === 'income' ? e.cents : -e.cents, date: e.date, everyMonths: e.everyMonths, endDate: e.endDate })), ...(o.extraEvents ?? [])]
  const pts: any[] = []; let v = start, minV = start, minAt = cur
  for (let i = 1; i <= o.months; i++) {
    const key = addMonthKey(cur, i), partialStart = key
    let ev = 0; const names: string[] = []
    for (const e of evs) {
      const first = monthKey(e.date); let hit = false
      if (e.everyMonths && e.everyMonths > 0) { const diff = (+key.slice(0, 4) - +first.slice(0, 4)) * 12 + (+key.slice(5, 7) - +first.slice(5, 7)); hit = diff >= 0 && diff % e.everyMonths === 0 && (!e.endDate || key <= monthKey(e.endDate)) } else hit = key === first
      if (hit) { ev += e.cents; names.push(e.name) }
    }
    v += base + ev
    const band = 1.2816 * sd * Math.sqrt(i)
    pts.push({ key, label: monthLabel(partialStart), expected: Math.round(v), low: Math.round(v - band), high: Math.round(v + band), eventCents: Math.round(ev), events: names })
    if (v < minV) { minV = v; minAt = key }
  }
  const Phi = (z: number) => 0.5 * (1 + erf(z / Math.SQRT2))
  const lowest = pts.reduce((m, p) => (p.expected < m.expected ? p : m), pts[0] ?? { expected: start, key: cur })
  const k = Math.max(1, pts.indexOf(lowest) + 1), sdAt = sd * Math.sqrt(k)
  return { startCents: Math.round(start), monthlyNetCents: Math.round(base), monthlySdCents: Math.round(sd), basisMonths: nets.length, points: pts, lowestCents: Math.round(lowest.expected), lowestAt: lowest.key, probBelowZero: sdAt > 0 ? Phi(-lowest.expected / sdAt) : (lowest.expected < 0 ? 1 : 0), probBelowReserve: o.reserveCents != null && sdAt > 0 ? Phi((o.reserveCents - lowest.expected) / sdAt) : null, minAt }
}
function erf(x: number) { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y }

/** „Kann ich mir das leisten?“ – testet eine einmalige Ausgabe gegen Liquiditätszeitstrahl und Reserve */
export function affordability(doc: Doc, p: { amountCents: number; date: string; months?: number }) {
  const months = p.months ?? 24, reserve = Math.round(doc.accounts.filter((a) => a.role === 'reserve').length ? 0 : 0)
  const without = projectLiquidity(doc, { months }), withIt = projectLiquidity(doc, { months, extraEvents: [{ name: 'Geplante Ausgabe', cents: -Math.abs(p.amountCents), date: p.date }], reserveCents: reserve })
  const verdict = withIt.lowestCents < 0 ? 'red' : withIt.probBelowZero > 0.15 ? 'yellow' : 'green'
  return { verdict, without: { lowestCents: without.lowestCents, probBelowZero: without.probBelowZero }, withIt: { lowestCents: withIt.lowestCents, lowestAt: withIt.lowestAt, probBelowZero: withIt.probBelowZero }, points: withIt.points }
}
