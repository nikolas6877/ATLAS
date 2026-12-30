import * as crypto from 'node:crypto'
import * as zlib from 'node:zlib'
import { AtlasError } from '../shared/errors'

// Dateiformat: "ATLV1\n" | uint32 Headerlänge | Header-JSON | iv(12) tag(16) ciphertext   (ciphertext = AES-256-GCM(gzip(JSON)))
// Hüllverschlüsselung: zufälliger Datenschlüssel (DEK) verschlüsselt die Daten; Passwort und Wiederherstellungsschlüssel verpacken nur den DEK.
const MAGIC = Buffer.from('ATLV1\n')
const KDF = { N: 65536, r: 8, p: 1 }
export interface Wrapped { iv: string; tag: string; ct: string }
export interface VaultHeader { v: 1; kdf: { alg: 'scrypt'; N: number; r: number; p: number; salt: string }; wrapPw: Wrapped; wrapRec: Wrapped & { salt: string } }
const b64 = (b: Buffer) => b.toString('base64'), unb64 = (s: string) => Buffer.from(s, 'base64')

function scryptKey(pw: string, salt: Buffer, N = KDF.N, r = KDF.r, p = KDF.p): Buffer {
  return crypto.scryptSync(pw.normalize('NFKC'), salt, 32, { N, r, p, maxmem: 256 * 1024 * 1024 })
}
function wrap(kek: Buffer, plain: Buffer): Wrapped {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', kek, iv), ct = Buffer.concat([c.update(plain), c.final()])
  return { iv: b64(iv), tag: b64(c.getAuthTag()), ct: b64(ct) }
}
function unwrap(kek: Buffer, w: Wrapped): Buffer {
  const d = crypto.createDecipheriv('aes-256-gcm', kek, unb64(w.iv)); d.setAuthTag(unb64(w.tag))
  return Buffer.concat([d.update(unb64(w.ct)), d.final()])
}
const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
function toBase32(buf: Buffer): string { let bits = 0, v = 0, out = ''; for (const x of buf) { v = (v << 8) | x; bits += 8; while (bits >= 5) { out += B32[(v >>> (bits - 5)) & 31]; bits -= 5 } } if (bits > 0) out += B32[(v << (5 - bits)) & 31]; return out }
function fromBase32(s: string): Buffer { let bits = 0, v = 0; const out: number[] = []; for (const ch of s) { const i = B32.indexOf(ch); if (i < 0) throw new Error('bad'); v = (v << 5) | i; bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8 } } return Buffer.from(out) }
export const formatRecovery = (raw: string) => (raw.match(/.{1,4}/g) ?? []).join('-')
const recKek = (key: string, salt: Buffer) => { const raw = fromBase32(key.replace(/[^A-Za-z2-9]/g, '').toUpperCase().replace(/[IO01]/g, '')); return Buffer.from(crypto.hkdfSync('sha256', raw, salt, 'atlas-recovery-v1', 32)) }
function makeRecovery(dek: Buffer): { key: string; wrap: VaultHeader['wrapRec'] } {
  const raw = toBase32(crypto.randomBytes(20)), salt = crypto.randomBytes(16)
  return { key: formatRecovery(raw), wrap: { ...wrap(recKek(raw, salt), dek), salt: b64(salt) } }
}
export function checkPasswordStrength(pw: string): number { let s = 0; if (pw.length >= 10) s++; if (pw.length >= 14) s++; if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++; if (/\d/.test(pw)) s++; if (/[^A-Za-z0-9]/.test(pw) || pw.split(' ').length >= 4) s++; return Math.min(4, s) }

export function createVault(password: string): { dek: Buffer; header: VaultHeader; recoveryKey: string } {
  if (password.length < 10) throw new AtlasError('ATL-1004')
  const dek = crypto.randomBytes(32), salt = crypto.randomBytes(16), rec = makeRecovery(dek)
  return { dek, recoveryKey: rec.key, header: { v: 1, kdf: { alg: 'scrypt', ...KDF, salt: b64(salt) }, wrapPw: wrap(scryptKey(password, salt), dek), wrapRec: rec.wrap } }
}
export function encryptFile(dek: Buffer, header: VaultHeader, doc: unknown): Buffer {
  const h = Buffer.from(JSON.stringify(header)), len = Buffer.alloc(4); len.writeUInt32BE(h.length)
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', dek, iv); c.setAAD(MAGIC)
  const ct = Buffer.concat([c.update(zlib.gzipSync(Buffer.from(JSON.stringify(doc)), { level: 6 })), c.final()])
  return Buffer.concat([MAGIC, len, h, iv, c.getAuthTag(), ct])
}
export function parseHeader(buf: Buffer): { header: VaultHeader; offset: number } {
  if (buf.length < 40 || !buf.subarray(0, MAGIC.length).equals(MAGIC)) throw new AtlasError('ATL-1003')
  const n = buf.readUInt32BE(MAGIC.length), start = MAGIC.length + 4
  try { return { header: JSON.parse(buf.subarray(start, start + n).toString()), offset: start + n } } catch { throw new AtlasError('ATL-1003') }
}
export function decryptFile(buf: Buffer, dek: Buffer, offset: number): any {
  try {
    const iv = buf.subarray(offset, offset + 12), tag = buf.subarray(offset + 12, offset + 28), ct = buf.subarray(offset + 28)
    const d = crypto.createDecipheriv('aes-256-gcm', dek, iv); d.setAuthTag(tag); d.setAAD(MAGIC)
    return JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(ct), d.final()])).toString())
  } catch { throw new AtlasError('ATL-1003') }
}
export function openWithPassword(buf: Buffer, password: string): { dek: Buffer; header: VaultHeader; doc: any } {
  const { header, offset } = parseHeader(buf)
  let dek: Buffer
  try { dek = unwrap(scryptKey(password, unb64(header.kdf.salt), header.kdf.N, header.kdf.r, header.kdf.p), header.wrapPw) } catch { throw new AtlasError('ATL-1001') }
  return { dek, header, doc: decryptFile(buf, dek, offset) }
}
export function openWithRecovery(buf: Buffer, recoveryKey: string): { dek: Buffer; header: VaultHeader; doc: any } {
  const { header, offset } = parseHeader(buf)
  let dek: Buffer
  try { dek = unwrap(recKek(recoveryKey, unb64(header.wrapRec.salt)), header.wrapRec) } catch { throw new AtlasError('ATL-1002') }
  return { dek, header, doc: decryptFile(buf, dek, offset) }
}
export function rewrapPassword(header: VaultHeader, dek: Buffer, newPassword: string): VaultHeader {
  if (newPassword.length < 10) throw new AtlasError('ATL-1004')
  const salt = crypto.randomBytes(16)
  return { ...header, kdf: { alg: 'scrypt', ...KDF, salt: b64(salt) }, wrapPw: wrap(scryptKey(newPassword, salt), dek) }
}
export function rewrapRecovery(header: VaultHeader, dek: Buffer): { header: VaultHeader; recoveryKey: string } {
  const rec = makeRecovery(dek); return { header: { ...header, wrapRec: rec.wrap }, recoveryKey: rec.key }
}
export function verifyPassword(header: VaultHeader, password: string): boolean {
  try { unwrap(scryptKey(password, unb64(header.kdf.salt), header.kdf.N, header.kdf.r, header.kdf.p), header.wrapPw); return true } catch { return false }
}
