import * as fs from 'node:fs'
import * as path from 'node:path'
import type { Doc } from '../shared/types'
import { AtlasError } from '../shared/errors'
import { APP_VERSION, SCHEMA_VERSION, defaultTemplates, newDoc } from '../core/finance'
import { DEFAULT_SETTINGS } from '../core/finance'
import { VaultHeader, createVault, encryptFile, openWithPassword, openWithRecovery, parseHeader, rewrapPassword, rewrapRecovery, verifyPassword } from './vault'

/** Migrationen: Eintrag i hebt Schema (i+1) auf (i+2) an. Sie laufen in Reihenfolge, nach automatischem Backup und nur im Speicher; erst bei Erfolg wird gespeichert. */
export const MIGRATIONS: ((doc: Doc) => void)[] = [
  // (doc) => { /* Schema 1 → 2 */ }
]
export function ensureDefaults(doc: Doc) { // vorwärtskompatibel: fehlende Felder ergänzen, nie löschen
  const d = newDoc(doc.meta?.profile ?? 'real')
  for (const k of Object.keys(d) as (keyof Doc)[]) if ((doc as any)[k] === undefined) (doc as any)[k] = (d as any)[k]
  doc.settings = { ...DEFAULT_SETTINGS, ...doc.settings, ai: { ...DEFAULT_SETTINGS.ai, ...doc.settings.ai }, taxes: { ...DEFAULT_SETTINGS.taxes, ...doc.settings.taxes } }
  doc.secrets = { aiKeys: {}, logins: {}, ...doc.secrets }
  if (!doc.reportTemplates?.length) doc.reportTemplates = defaultTemplates()
}
export function migrate(doc: Doc, backup: (label: string) => void, target = SCHEMA_VERSION, migs = MIGRATIONS): boolean {
  if (doc.schema > target) throw new AtlasError('ATL-6002')
  if (doc.schema === target) return false
  backup(`pre-migrate-v${doc.schema}`)
  const snapshot = structuredClone(doc)
  try { while (doc.schema < target) { migs[doc.schema - 1]!(doc); doc.schema++ } } catch (e: any) { Object.assign(doc, snapshot); throw new AtlasError('ATL-6001', e?.message) }
  doc.meta.lastMigration = new Date().toISOString(); doc.meta.appVersion = APP_VERSION
  return true
}

export class Store {
  doc: Doc | null = null
  private dek: Buffer | null = null
  private header: VaultHeader | null = null
  private timer: NodeJS.Timeout | null = null
  dirty = false
  constructor(public dir: string, public profile: 'real' | 'demo', public backupDirFn: () => string) {}
  get file() { return path.join(this.dir, 'profiles', `${this.profile}.atlas`) }
  exists() { return fs.existsSync(this.file) }
  get unlocked() { return !!this.doc }
  private ensureDir(p: string) { fs.mkdirSync(p, { recursive: true }) }

  create(password: string, init?: (d: Doc) => Doc): string {
    const v = createVault(password); this.dek = v.dek; this.header = v.header
    this.doc = init ? init(newDoc(this.profile)) : newDoc(this.profile); this.doc.meta.profile = this.profile
    this.saveNow(); return v.recoveryKey
  }
  private finishOpen(r: { dek: Buffer; header: VaultHeader; doc: Doc }) {
    this.dek = r.dek; this.header = r.header; this.doc = r.doc
    ensureDefaults(this.doc)
    const changed = migrate(this.doc, (label) => this.backup(label))
    if (changed) this.saveNow()
    this.autoBackup()
  }
  unlock(password: string) {
    if (!this.exists()) throw new AtlasError('ATL-1005')
    this.finishOpen(openWithPassword(fs.readFileSync(this.file), password))
  }
  unlockWithRecovery(recoveryKey: string, newPassword: string) {
    if (!this.exists()) throw new AtlasError('ATL-1005')
    const r = openWithRecovery(fs.readFileSync(this.file), recoveryKey)
    r.header = rewrapPassword(r.header, r.dek, newPassword); this.finishOpen(r); this.saveNow()
  }
  changePassword(oldPw: string, newPw: string) {
    if (!this.header || !this.dek) throw new AtlasError('ATL-1006')
    if (!verifyPassword(this.header, oldPw)) throw new AtlasError('ATL-1001')
    this.header = rewrapPassword(this.header, this.dek, newPw); this.saveNow()
  }
  newRecovery(password: string): string {
    if (!this.header || !this.dek) throw new AtlasError('ATL-1006')
    if (!verifyPassword(this.header, password)) throw new AtlasError('ATL-1001')
    const r = rewrapRecovery(this.header, this.dek); this.header = r.header; this.saveNow(); return r.recoveryKey
  }
  touch() { this.dirty = true; if (this.timer) clearTimeout(this.timer); this.timer = setTimeout(() => { try { this.saveNow() } catch { /* wird beim nächsten Speichern erneut versucht */ } }, 1500) }
  saveNow() {
    if (!this.doc || !this.dek || !this.header) return
    if (this.timer) { clearTimeout(this.timer); this.timer = null }
    try {
      this.ensureDir(path.dirname(this.file))
      const tmp = this.file + '.tmp'
      fs.writeFileSync(tmp, encryptFile(this.dek, this.header, this.doc))
      if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.file + '.prev')
      fs.renameSync(tmp, this.file); this.dirty = false
    } catch (e: any) { if (e instanceof AtlasError) throw e; throw new AtlasError('ATL-6003', e?.message) }
  }
  lock() { try { if (this.dirty) this.saveNow() } finally { this.doc = null; this.dek = null; this.header = null } }

  // ---- Sicherungen: Kopien der verschlüsselten Datei (kein Entschlüsseln nötig) ----
  backupDir() { const d = this.backupDirFn() || path.join(this.dir, 'backups'); this.ensureDir(d); return d }
  backup(label: string): string | null {
    if (!this.exists()) return null
    const name = `${this.profile}-${label}.atlas`, dest = path.join(this.backupDir(), name)
    fs.copyFileSync(this.file, dest); return dest
  }
  autoBackup() {
    const day = new Date().toISOString().slice(0, 10), dest = path.join(this.backupDir(), `${this.profile}-${day}.atlas`)
    if (!fs.existsSync(dest) && this.exists()) fs.copyFileSync(this.file, dest)
    const files = fs.readdirSync(this.backupDir()).filter((f) => f.startsWith(this.profile + '-') && /\d{4}-\d{2}-\d{2}\.atlas$/.test(f)).sort()
    for (const f of files.slice(0, Math.max(0, files.length - 14))) fs.rmSync(path.join(this.backupDir(), f), { force: true })
  }
  listBackups() {
    return fs.readdirSync(this.backupDir()).filter((f) => f.startsWith(this.profile + '-') && f.endsWith('.atlas')).map((f) => { const s = fs.statSync(path.join(this.backupDir(), f)); return { file: f, size: s.size, at: s.mtime.toISOString() } }).sort((a, b) => (a.at < b.at ? 1 : -1))
  }
  /** Stellt eine Sicherung wieder her: aktuelle Datei wird vorher als "vor-wiederherstellung" gesichert. Danach muss neu angemeldet werden. */
  restore(file: string) {
    const src = path.join(this.backupDir(), path.basename(file))
    if (!fs.existsSync(src) || fs.statSync(src).size < 50) throw new AtlasError('ATL-6004')
    parseHeader(fs.readFileSync(src))
    this.lock(); this.backup(`vor-wiederherstellung-${Date.now()}`)
    fs.copyFileSync(src, this.file)
  }
}
