import { test } from 'node:test'
import assert from 'node:assert/strict'
import { futureValue, monthlyRate, annuityFactor, requiredPmt, monthsToTarget, deterministicPath, xirr, monteCarlo } from '../src/core/finmath.ts'
const close = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`)

test('monatlicher Effektivzins', () => { close(monthlyRate(0.07), Math.pow(1.07, 1 / 12) - 1, 1e-15); close(Math.pow(1 + monthlyRate(0.09), 12), 1.09, 1e-12) })
test('Rentenendwertfaktor und Sonderfall i=0', () => { close(annuityFactor(12, 0), 12); close(annuityFactor(120, 0.005), (Math.pow(1.005, 120) - 1) / 0.005, 1e-9) })
test('FV nachschüssig == Monatsschleife', () => {
  const p = { pv: 10000, pmt: 300, rPa: 0.07, months: 120 }
  close(futureValue({ ...p, timing: 'end' }), deterministicPath({ ...p, timing: 'end' })[120]!.value, 1e-6)
})
test('FV vorschüssig == Monatsschleife; Differenz = PMT·i·A(n,i)', () => {
  const p = { pv: 5000, pmt: 250, rPa: 0.09, months: 96 }
  close(futureValue({ ...p, timing: 'begin' }), deterministicPath({ ...p, timing: 'begin' })[96]!.value, 1e-6)
  const i = monthlyRate(0.09)
  close(futureValue({ ...p, timing: 'begin' }) - futureValue({ ...p, timing: 'end' }), 250 * i * annuityFactor(96, i), 1e-6)
})
test('0 % Rendite: FV = PV + PMT·n', () => { close(futureValue({ pv: 1000, pmt: 100, rPa: 0, months: 24 }), 3400); close(futureValue({ pv: 1000, pmt: 100, rPa: 0, months: 24, timing: 'begin' }), 3400) })
test('Rückwärtsrechnung: requiredPmt und monthsToTarget sind Umkehrfunktionen', () => {
  const target = 50000, pv = 4000, rPa = 0.06, months = 84
  for (const timing of ['end', 'begin'] as const) {
    const pmt = requiredPmt({ target, pv, rPa, months, timing })
    close(futureValue({ pv, pmt, rPa, months, timing }), target, 1e-5)
    close(monthsToTarget({ target, pv, pmt, rPa, timing })!, months, 1e-6)
  }
  close(monthsToTarget({ target: 1000, pv: 0, pmt: 100, rPa: 0 })!, 10)
  assert.equal(monthsToTarget({ target: 1000, pv: 0, pmt: 0, rPa: 0.05 }), null)
})
test('XIRR: 1000 € → 1100 € nach 365 Tagen = 10 %', () => { close(xirr([{ date: '2025-01-01', amount: -1000 }, { date: '2026-01-01', amount: 1100 }])!, 0.1, 1e-9) })
test('Monte Carlo: Mittelwert = FV-Formel, Median darunter, Perzentile geordnet', () => {
  const p = { pv: 10000, pmt: 300, rPa: 0.07, sigmaPa: 0.15, months: 120 }
  const r = monteCarlo({ ...p, paths: 6000, seed: 7, target: 60000 })
  const fv = futureValue(p)
  assert.ok(Math.abs(r.final.mean / fv - 1) < 0.025, `mean ${r.final.mean} vs ${fv}`)
  assert.ok(r.final.p50 < r.final.mean)
  assert.ok(r.final.p05 < r.final.p25 && r.final.p25 < r.final.p50 && r.final.p50 < r.final.p75 && r.final.p75 < r.final.p95)
  assert.ok(r.probTargetAtEnd! > 0 && r.probTargetAtEnd! < 1)
  close(r.deterministic[120]!, fv, 1e-6)
})
test('Monte Carlo ohne Schwankung = deterministisch', () => {
  const r = monteCarlo({ pv: 1000, pmt: 100, rPa: 0.05, sigmaPa: 0, months: 36, paths: 50, seed: 1 })
  close(r.final.p50, futureValue({ pv: 1000, pmt: 100, rPa: 0.05, months: 36 }), 0.05)
})
