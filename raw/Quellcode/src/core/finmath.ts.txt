// Finanzmathematik: exakt nach den vereinbarten Formeln. Alle Funktionen sind rein und deterministisch.
export type Timing = 'end' | 'begin' // nachschüssig (Monatsende) | vorschüssig (Monatsanfang)

/** i = (1 + r_pa)^(1/12) - 1  (äquivalenter Monatszins aus effektiver Jahresrendite) */
export const monthlyRate = (rPa: number) => Math.pow(1 + rPa, 1 / 12) - 1

/** A(n,i) = ((1+i)^n - 1) / i ; Sonderfall i = 0: A = n */
export function annuityFactor(n: number, i: number): number {
  if (Math.abs(i) < 1e-14) return n
  return (Math.pow(1 + i, n) - 1) / i
}

export interface FvInput { pv: number; pmt: number; rPa: number; months: number; timing?: Timing }
/** FV = PV(1+i)^n + PMT·A(n,i)  bzw. vorschüssig  FV = PV(1+i)^n + PMT·(1+i)·A(n,i) ;  i = 0: FV = PV + PMT·n */
export function futureValue({ pv, pmt, rPa, months, timing = 'end' }: FvInput): number {
  const i = monthlyRate(rPa)
  if (Math.abs(i) < 1e-14) return pv + pmt * months
  const k = timing === 'begin' ? 1 + i : 1
  return pv * Math.pow(1 + i, months) + pmt * k * annuityFactor(months, i)
}
export const netReturn = (rPa: number, ter = 0) => rPa - ter
export const realReturn = (rPa: number, infl: number) => (1 + rPa) / (1 + infl) - 1

/** Erforderliche Sparrate, um in `months` Monaten `target` zu erreichen */
export function requiredPmt({ target, pv, rPa, months, timing = 'end' }: { target: number; pv: number; rPa: number; months: number; timing?: Timing }): number {
  const i = monthlyRate(rPa)
  if (months <= 0) return 0
  if (Math.abs(i) < 1e-14) return (target - pv) / months
  const k = timing === 'begin' ? 1 + i : 1
  return (target - pv * Math.pow(1 + i, months)) / (k * annuityFactor(months, i))
}

/** Dauer bis zum Ziel in Monaten (geschlossen gelöst); null wenn nicht erreichbar */
export function monthsToTarget({ target, pv, pmt, rPa, timing = 'end' }: { target: number; pv: number; pmt: number; rPa: number; timing?: Timing }): number | null {
  if (pv >= target) return 0
  const i = monthlyRate(rPa)
  if (Math.abs(i) < 1e-14) return pmt > 0 ? (target - pv) / pmt : null
  const k = timing === 'begin' ? 1 + i : 1
  const c = (pmt * k) / i
  const num = target + c, den = pv + c
  if (den <= 0 || num <= 0 || num / den <= 1) return null
  return Math.log(num / den) / Math.log(1 + i)
}

export interface PathPoint { month: number; value: number; contributed: number }
/** Deterministischer Verlauf Monat für Monat (Kontrolle zur Formel); optional dynamische Sparrate */
export function deterministicPath(p: FvInput & { pmtGrowthPa?: number }): PathPoint[] {
  const i = monthlyRate(p.rPa), out: PathPoint[] = []
  let v = p.pv, contributed = p.pv
  out.push({ month: 0, value: v, contributed })
  for (let m = 1; m <= p.months; m++) {
    const pmt = p.pmt * Math.pow(1 + (p.pmtGrowthPa ?? 0), Math.floor((m - 1) / 12))
    v = p.timing === 'begin' ? (v + pmt) * (1 + i) : v * (1 + i) + pmt
    contributed += pmt
    out.push({ month: m, value: v, contributed })
  }
  return out
}

/** Interner Zinsfuß (XIRR), Tageszählung /365, Bisektion. null, wenn nicht lösbar. */
export function xirr(flows: { date: string; amount: number }[]): number | null {
  const fl = flows.filter((f) => Math.abs(f.amount) > 1e-9).sort((a, b) => (a.date < b.date ? -1 : 1))
  if (fl.length < 2 || !fl.some((f) => f.amount < 0) || !fl.some((f) => f.amount > 0)) return null
  const t0 = Date.parse(fl[0]!.date + 'T00:00:00Z')
  const yrs = fl.map((f) => (Date.parse(f.date + 'T00:00:00Z') - t0) / 86400000 / 365)
  const npv = (r: number) => fl.reduce((s, f, k) => s + f.amount / Math.pow(1 + r, yrs[k]!), 0)
  let lo = -0.9999, hi = 100
  let flo = npv(lo)
  const fhi = npv(hi)
  if (!isFinite(flo) || !isFinite(fhi) || flo * fhi > 0) return null
  for (let it = 0; it < 300; it++) {
    const mid = (lo + hi) / 2, fm = npv(mid)
    if (Math.abs(fm) < 1e-9 || hi - lo < 1e-12) return mid
    if (flo * fm < 0) hi = mid; else { lo = mid; flo = fm }
  }
  return (lo + hi) / 2
}

// ---------- Monte Carlo ----------
export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
export function gaussian(rnd: () => number) { let u = 0; while (u === 0) u = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd()) }

export interface McInput { pv: number; pmt: number; rPa: number; sigmaPa: number; months: number; timing?: Timing; paths?: number; seed?: number; target?: number; pmtGrowthPa?: number }
export interface McResult {
  months: number; paths: number
  p05: number[]; p25: number[]; p50: number[]; p75: number[]; p95: number[]; mean: number[]
  contributed: number[]; deterministic: number[]
  final: { mean: number; p05: number; p25: number; p50: number; p75: number; p95: number }
  probTargetAtEnd: number | null; probTargetEver: number | null
  probLoss: number
}
/**
 * Monte Carlo mit log-normalen Monatsrenditen. Der Drift ist so korrigiert, dass der ERWARTETE Zuwachs je Monat
 * exakt (1+r_pa)^(1/12) entspricht: ln(1+R) ~ N(ln(1+i) - s²/2, s²), s = σ_pa/√12. Der Mittelwert stimmt damit mit der FV-Formel überein.
 */
export function monteCarlo(p: McInput): McResult {
  const n = p.months, N = p.paths ?? 5000
  const i = monthlyRate(p.rPa), s = p.sigmaPa / Math.sqrt(12)
  const mu = Math.log(1 + i) - (s * s) / 2
  const rnd = mulberry32(p.seed ?? 12345)
  const grid = new Float32Array(N * (n + 1))
  const ever = p.target != null ? new Uint8Array(N) : null
  let hitEnd = 0
  const contributed: number[] = [p.pv]
  for (let m = 1; m <= n; m++) contributed.push(contributed[m - 1]! + p.pmt * Math.pow(1 + (p.pmtGrowthPa ?? 0), Math.floor((m - 1) / 12)))
  for (let k = 0; k < N; k++) {
    let v = p.pv; grid[k * (n + 1)] = v
    for (let m = 1; m <= n; m++) {
      const g = Math.exp(mu + s * gaussian(rnd))
      const pmt = p.pmt * Math.pow(1 + (p.pmtGrowthPa ?? 0), Math.floor((m - 1) / 12))
      v = p.timing === 'begin' ? (v + pmt) * g : v * g + pmt
      grid[k * (n + 1) + m] = v
      if (ever && v >= p.target!) ever[k] = 1
    }
    if (p.target != null && v >= p.target) hitEnd++
  }
  const pct = (arr: Float32Array, q: number) => { const idx = (arr.length - 1) * q, lo = Math.floor(idx), hi = Math.ceil(idx); return arr[lo]! * (hi - idx) + arr[hi]! * (idx - lo) }
  const out: McResult = { months: n, paths: N, p05: [], p25: [], p50: [], p75: [], p95: [], mean: [], contributed, deterministic: deterministicPath({ pv: p.pv, pmt: p.pmt, rPa: p.rPa, months: n, timing: p.timing ?? 'end', pmtGrowthPa: p.pmtGrowthPa ?? 0 }).map((x) => x.value), final: { mean: 0, p05: 0, p25: 0, p50: 0, p75: 0, p95: 0 }, probTargetAtEnd: null, probTargetEver: null, probLoss: 0 }
  const col = new Float32Array(N)
  for (let m = 0; m <= n; m++) {
    let sum = 0
    for (let k = 0; k < N; k++) { const x = grid[k * (n + 1) + m]!; col[k] = x; sum += x }
    col.sort()
    out.p05.push(pct(col, 0.05)); out.p25.push(pct(col, 0.25)); out.p50.push(pct(col, 0.5)); out.p75.push(pct(col, 0.75)); out.p95.push(pct(col, 0.95)); out.mean.push(sum / N)
  }
  out.final = { mean: out.mean[n]!, p05: out.p05[n]!, p25: out.p25[n]!, p50: out.p50[n]!, p75: out.p75[n]!, p95: out.p95[n]! }
  if (p.target != null) { out.probTargetAtEnd = hitEnd / N; out.probTargetEver = ever!.reduce((a, b) => a + b, 0) / N }
  let loss = 0; for (let k = 0; k < N; k++) if (grid[k * (n + 1) + n]! < contributed[n]!) loss++
  out.probLoss = loss / N
  return out
}
export const opportunityCost = (amount: number, rPa: number, years: number) => amount * Math.pow(1 + rPa, years)
