import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compoundReport, projectLiquidity, affordability } from '../src/core/future.ts'
import { futureValue } from '../src/core/finmath.ts'
import { buildDemo } from '../src/core/demo.ts'
test('Zinseszins-Rechner = Formel; Rückwärtsrechnung konsistent', () => {
  const r = compoundReport({ pv: 10000, pmt: 300, rPa: 0.07, sigmaPa: 0.15, years: 10, timing: 'end', target: 60000, paths: 2000 })
  assert.ok(Math.abs(r.fv - futureValue({ pv: 10000, pmt: 300, rPa: 0.07, months: 120 })) < 1e-6)
  assert.ok(Math.abs(futureValue({ pv: 10000, pmt: r.requiredPmt, rPa: 0.07, months: 120 }) - 60000) < 1e-4)
  assert.ok(r.series.p50.length === r.series.labels.length && r.probTargetAtEnd > 0)
  const t = compoundReport({ pv: 0, pmt: 100, rPa: 0.05, sigmaPa: 0.1, years: 5, timing: 'begin', terPa: 0.002, inflPa: 0.02, paths: 500 })
  assert.ok(t.fvReal < t.fv && t.rNet === 0.048)
})
test('Liquiditätszeitstrahl und Leistbarkeit mit Demodaten', () => {
  const doc = buildDemo(); const p = projectLiquidity(doc, { months: 18 })
  assert.equal(p.points.length, 18); assert.ok(p.points.some((x) => x.events.includes('Urlaub')))
  const a = affordability(doc, { amountCents: 100000000, date: '2027-01-01' }); assert.equal(a.verdict, 'red')
  const b = affordability(doc, { amountCents: 1000, date: '2027-01-01' }); assert.notEqual(b.verdict, 'red')
})
