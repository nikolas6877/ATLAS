import { test } from 'node:test'
import assert from 'node:assert/strict'
import jwt from 'jsonwebtoken'
import { runSync, mapError } from '../src/main/yaxi.ts'
import { newDoc } from '../src/core/finance.ts'
const SECRET = Buffer.from('geheimes-testsecret').toString('base64')
const sign = (data: any) => jwt.sign({ data: { data } }, Buffer.from(SECRET, 'base64'))
function fakeClient(log: string[]) {
  let polls = 0
  return {
    accounts: async () => ({ input: { context: 'c1', pollingDelaySecs: 0 } }),
    confirmAccounts: async () => { polls++; return polls < 2 ? { input: { context: 'c1', pollingDelaySecs: 0 } } : { jwt: sign([{ iban: 'DE02100100100000000009', currency: 'EUR', displayName: 'Girokonto Test' }]), session: 's1', connectionData: 'cd1' } },
    balances: async (o: any) => { log.push('balances:' + (o.connectionData ?? 'cred')); return { jwt: sign({ balances: [{ account: { iban: 'DE02100100100000000009' }, balances: [{ balanceType: 'CLOSINGBOOKED', amount: '1234.56', currency: 'EUR' }] }] }) } },
    transactions: async (o: any) => { log.push('tx:' + (o.connectionData ?? 'cred')); return { jwt: sign([{ bookingDate: '2026-10-01', amount: { amount: '-12.50', currency: 'EUR' }, creditor: { name: 'REWE Markt' }, remittanceInformation: ['Einkauf'], status: 'BOOKED' }, { bookingDate: '2026-10-02', amount: { amount: '-1.00' }, status: 'PENDING' }, { bookingDate: '2026-09-30', amount: { amount: '1850.00', currency: 'EUR' }, debtor: { name: 'Arbeitgeber' }, remittanceInformation: ['Gehalt'], status: 'BOOKED' }]) } },
    respondAccounts: async () => ({ jwt: 'x' })
  }
}
test('Bankabruf (simuliert): MFA-Schleife, Konto anlegen, Saldo, Umsätze, Doppelerkennung, nur gebuchte', async () => {
  const doc = newDoc('real'); doc.secrets.yaxiKeyId = 'kid'; doc.secrets.yaxiSecret = SECRET
  doc.connections.push({ id: 'c', name: 'Bank', yaxiId: 'y1', displayName: 'Testbank', saveCredentials: true })
  const log: string[] = [], notes: any[] = [], ui = { prompt: async () => '', notice: (n: any) => notes.push(n), log: (m: string) => log.push(m), cancelled: () => false }
  const s1 = await runSync(doc, 'c', { type: 'since' }, ui, { userId: 'u', password: 'p' }, fakeClient(log))
  assert.equal(s1.newAccounts, 1); assert.equal(s1.accounts[0]!.added, 2); assert.equal(doc.balances[0]!.cents, 123456); assert.ok(notes.some((n) => n && n.message))
  assert.ok(log.includes('balances:cd1') && log.includes('tx:cd1'), 'Sitzung wird wiederverwendet')
  assert.equal(doc.transactions.filter((t) => t.kind === 'expense').length, 1); assert.equal(doc.accounts[0]!.needsSetup, true)
  const s2 = await runSync(doc, 'c', { type: 'since' }, ui, { userId: 'u', password: 'p' }, fakeClient([]))
  assert.equal(s2.accounts[0]!.added, 0); assert.equal(s2.accounts[0]!.skipped, 2); assert.equal(doc.transactions.length, 2)
})
test('Fehlerzuordnung', () => {
  class InvalidCredentialsException extends Error {}
  assert.equal(mapError(new InvalidCredentialsException('Invalid credentials:')).code, 'ATL-3101')
  assert.equal(mapError(new Error('fetch failed')).code, 'ATL-3104'); assert.equal(mapError(new Error('komisch')).code, 'ATL-3106')
})
