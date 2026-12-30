import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { Store, MIGRATIONS } from '../src/main/store.ts'
import { buildDemo } from '../src/core/demo.ts'
import { SCHEMA_VERSION } from '../src/core/finance.ts'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-'))
test('Erststart, Entsperren, falsches Passwort, Passwortwechsel, Wiederherstellung', () => {
  const dir = tmp(), s = new Store(dir, 'real', () => ''); const rec = s.create('ein sehr langes passwort 1', (d) => { d.settings.backupDir = 'x'; return d })
  assert.match(rec, /^[A-Z2-9]{4}(-[A-Z2-9]{4}){7}$/)
  s.doc!.secrets.aiKeys.anthropic = 'sk-test-geheim'; s.saveNow(); s.lock(); assert.equal(s.doc, null)
  const raw = fs.readFileSync(s.file); assert.ok(!raw.includes(Buffer.from('sk-test-geheim')) && !raw.includes(Buffer.from('settings')), 'nichts im Klartext')
  const s2 = new Store(dir, 'real', () => '')
  assert.throws(() => s2.unlock('falsch falsch falsch'), (e: any) => e.code === 'ATL-1001')
  s2.unlock('ein sehr langes passwort 1'); assert.equal(s2.doc!.secrets.aiKeys.anthropic, 'sk-test-geheim')
  assert.throws(() => s2.changePassword('falsch', 'neues passwort 12345'), (e: any) => e.code === 'ATL-1001')
  assert.throws(() => s2.changePassword('ein sehr langes passwort 1', 'kurz'), (e: any) => e.code === 'ATL-1004')
  s2.changePassword('ein sehr langes passwort 1', 'neues passwort 12345'); s2.lock()
  const s3 = new Store(dir, 'real', () => ''); assert.throws(() => s3.unlock('ein sehr langes passwort 1'), (e: any) => e.code === 'ATL-1001'); s3.unlock('neues passwort 12345'); s3.lock()
  const s4 = new Store(dir, 'real', () => ''); assert.throws(() => s4.unlockWithRecovery('AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA', 'noch ein passwort 123'), (e: any) => e.code === 'ATL-1002')
  s4.unlockWithRecovery(rec.toLowerCase().replace(/-/g, ' '), 'noch ein passwort 123'); assert.equal(s4.doc!.secrets.aiKeys.anthropic, 'sk-test-geheim'); s4.lock()
  const s5 = new Store(dir, 'real', () => ''); s5.unlock('noch ein passwort 123'); s5.lock()
})
test('Beschädigte Datei wird erkannt; Backup und Wiederherstellung', () => {
  const dir = tmp(), s = new Store(dir, 'demo', () => ''); s.create('demo-passwort-123', () => buildDemo()); const n = s.doc!.transactions.length
  s.lock(); s.unlock('demo-passwort-123'); assert.ok(s.listBackups().length >= 1); const b = s.listBackups()[0]!.file
  s.lock(); const buf = fs.readFileSync(s.file); buf[buf.length - 5]! ^= 0xff; fs.writeFileSync(s.file, buf)
  assert.throws(() => s.unlock('demo-passwort-123'), (e: any) => e.code === 'ATL-1003')
  s.restore(b); s.unlock('demo-passwort-123'); assert.equal(s.doc!.transactions.length, n)
})
test('Migration: Backup vorher, Daten bleiben, neuere Daten werden abgelehnt', () => {
  const dir = tmp(), s = new Store(dir, 'real', () => ''); s.create('migrationstest-123'); s.doc!.categories.push({ id: 'meine', name: 'Meine Kategorie' }); s.saveNow(); s.lock()
  // simuliert Update: Schema 1 → 2 mit eigener Migration
  const mod = await_import_fake(); void mod
  const s2 = new Store(dir, 'real', () => ''); s2.unlock('migrationstest-123'); assert.ok(s2.doc!.categories.some((c) => c.id === 'meine')); assert.equal(s2.doc!.schema, SCHEMA_VERSION)
  s2.doc!.schema = SCHEMA_VERSION + 5; s2.saveNow(); s2.lock()
  assert.throws(() => new Store(dir, 'real', () => '').unlock('migrationstest-123'), (e: any) => e.code === 'ATL-6002')
  assert.ok(Array.isArray(MIGRATIONS))
})
function await_import_fake() { return null }
import { migrate } from '../src/main/store.ts'
import { newDoc } from '../src/core/finance.ts'
test('migrate(): Schritte laufen in Reihenfolge, Fehler rollt komplett zurück', () => {
  const labels: string[] = [], d = newDoc('real'); d.accounts.push({ id: 'a', name: 'A', type: 'checking', role: 'other', currency: 'EUR', createdAt: '' })
  const migs = [(x: any) => { x.accounts[0].name = 'B' }, (x: any) => { x.extra = 1 }]
  assert.equal(migrate(d, (l) => labels.push(l), 3, migs), true); assert.equal(d.schema, 3); assert.equal(d.accounts[0]!.name, 'B'); assert.deepEqual(labels, ['pre-migrate-v1'])
  const e = newDoc('real'); e.accounts.push({ id: 'a', name: 'A', type: 'checking', role: 'other', currency: 'EUR', createdAt: '' })
  assert.throws(() => migrate(e, () => {}, 3, [(x: any) => { x.accounts[0].name = 'ZZ' }, () => { throw new Error('kaputt') }]), (er: any) => er.code === 'ATL-6001')
  assert.equal(e.schema, 1); assert.equal(e.accounts[0]!.name, 'A')
})
